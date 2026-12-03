import { createWriteStream, promises as fs } from "fs";
import path from "path";
import { Readable } from "stream";
import { pipeline } from "stream/promises";
import { and, desc, eq, ne } from "drizzle-orm";
import { db } from "@/db";
import { creativeAssets, creativeEdits, creativeProjects, isWaiting, type RenderSpecs } from "@/lib/creative-studio/tables";
import { presignOutput, renderState } from "@/lib/creative-studio/remotion";
import { requeueOrFail, startIfFree } from "@/lib/creative-studio/render-queue";
import { probeSpecs, tempDir } from "@/lib/creative-studio/autocut";
import { writeStorage } from "@/lib/creative-studio/frames";
import { claimPoll, releasePoll } from "@/lib/creative-studio/render";
import { hasFeedVersion, queueFeed } from "@/lib/creative-studio/feed-render";

type Project = typeof creativeProjects.$inferSelect;

/** Renders up to this size are copied into storage; bigger ones stay in the Lambda bucket. */
const COPY_LIMIT = 300 * 1024 * 1024;

/**
 * Check a video's Lambda render (the page every few seconds, the background
 * cron every 5 minutes). Starts one that's waiting for a free slot; when it's
 * done, reads the specs off the delivered mp4 (rulebook § 7 gate 5) and copies
 * it into storage — unless it's bigger than COPY_LIMIT: then it stays on S3
 * and is read there, never downloaded (a long render would fill the
 * function's disk and stay "rendering" forever). Throws when saving fails.
 */
export async function pollEditRender(project: Project): Promise<void> {
  const [edit] = await db
    .select()
    .from(creativeEdits)
    .where(and(eq(creativeEdits.projectId, project.id), eq(creativeEdits.status, "rendering")))
    .orderBy(desc(creativeEdits.version))
    .limit(1);
  if (!edit) return;
  // Still in line for a Lambda slot: start it if the account has room now.
  if (isWaiting(edit)) {
    await startIfFree(edit);
    return;
  }
  if (!edit.renderId || !edit.renderBucket) return;

  const state = await renderState(edit.renderId, edit.renderBucket).catch((err) => {
    console.error("[creative-studio] render progress failed:", err instanceof Error ? err.message : err);
    return null;
  });
  if (!state) return;
  if (state.failed) {
    // AWS refused Lambda copies mid-render: back in line with fewer of them.
    await requeueOrFail(edit, state.failed);
    return;
  }
  if (!state.done || !state.outKey || !state.outBucket) {
    const progress = Math.round(state.progress * 100);
    if (progress !== edit.progress) await db.update(creativeEdits).set({ progress, updatedAt: new Date() }).where(eq(creativeEdits.id, edit.id));
    return;
  }

  // Saving it: one request at a time (the page and the cron could both find it done).
  if (!(await claimPoll(project.id))) return;
  const dir = await tempDir("cs-render");
  try {
    // Another request saved it while this one waited for its turn.
    const [now] = await db.select({ status: creativeEdits.status }).from(creativeEdits).where(eq(creativeEdits.id, edit.id)).limit(1);
    if (now?.status !== "rendering") return;

    const url = await presignOutput(state.outBucket, state.outKey, 900);
    let file: string | null = null;
    let size = state.sizeBytes;
    if (size === null || size <= COPY_LIMIT) {
      const res = await fetch(url);
      if (!res.ok || !res.body) throw new Error(`Couldn't download the render (${res.status})`);
      const length = Number(res.headers.get("content-length") ?? "");
      if (Number.isFinite(length) && length > COPY_LIMIT) {
        size = length;
        await res.body.cancel().catch(() => {});
      } else {
        file = path.join(dir, "out.mp4");
        await pipeline(Readable.fromWeb(res.body as import("stream/web").ReadableStream), createWriteStream(file));
        size = (await fs.stat(file)).size;
      }
    }

    // A big render is read where it is (ffmpeg reads the header over the signed link).
    const probed = await probeSpecs(file ?? url).catch(() => null);
    const vertical = edit.props.format !== "vsl_16x9";
    const expectedS = edit.props.durationS;
    const specs: RenderSpecs = {
      width: probed?.width ?? null,
      height: probed?.height ?? null,
      fps: probed?.fps ?? null,
      durationS: probed?.durationS ?? null,
      expectedS,
      hasAudio: probed?.hasAudio ?? false,
      ok: Boolean(
        probed &&
          probed.fps === 60 &&
          probed.width === (vertical ? 1080 : 1920) &&
          probed.height === (vertical ? 1920 : 1080) &&
          probed.durationS !== null &&
          Math.abs(probed.durationS - expectedS) <= 0.1 &&
          probed.hasAudio
      ),
    };

    let outputAssetId: string | null = null;
    if (file) {
      const storagePath = `${project.id}/edits/v${edit.version}-${edit.id}.mp4`;
      try {
        await writeStorage(storagePath, await fs.readFile(file), "video/mp4");
        const [asset] = await db
          .insert(creativeAssets)
          .values({
            projectId: project.id,
            kind: "render",
            storagePath,
            mime: "video/mp4",
            durationMs: probed?.durationS ? Math.round(probed.durationS * 1000) : null,
            width: probed?.width ?? null,
            height: probed?.height ?? null,
            source: "remotion",
            providerTaskId: edit.renderId,
            metadata: { editId: edit.id, version: edit.version, style: edit.style, bytes: size },
          })
          .returning({ id: creativeAssets.id });
        outputAssetId = asset.id;
      } catch (err) {
        // Over the storage upload limit (500 MB): keep it on AWS, downloaded from there.
        console.warn("[creative-studio] render kept on S3:", err instanceof Error ? err.message : err);
      }
    }
    const finished = await db
      .update(creativeEdits)
      .set({ status: "done", progress: 100, outputAssetId, outputKey: state.outKey, specs, updatedAt: new Date() })
      .where(and(eq(creativeEdits.id, edit.id), ne(creativeEdits.status, "done")))
      .returning({ id: creativeEdits.id });
    // A vertical video's 4:5 feed version, made right after (feed-render.ts): both placements ready to download.
    if (finished.length > 0 && !project.youtubeVideoId && hasFeedVersion(edit)) {
      await queueFeed({ ...edit, status: "done" }).catch((err) =>
        console.error("[creative-studio] feed version not queued:", err instanceof Error ? err.message : err)
      );
    }
    // His phone, once per render (a YouTube chapter waits for the whole video's join).
    if (finished.length > 0 && !project.youtubeVideoId) {
      const { sendPush } = await import("@/lib/phone-app/push");
      await sendPush(project.ownerId, "creative_render", {
        title: "✅ Your video is rendered",
        body: `“${project.title}” is finished and ready to download.`,
        url: `/dashboard/creative-studio/${project.id}`,
        tag: `render-${project.id}`,
      });
    }
  } finally {
    await releasePoll(project.id).catch(() => {});
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}
