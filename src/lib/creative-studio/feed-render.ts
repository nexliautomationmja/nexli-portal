import { createWriteStream, promises as fs } from "fs";
import path from "path";
import { Readable } from "stream";
import { pipeline } from "stream/promises";
import { and, asc, eq, gt, isNull, ne, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  RENDER_STARTING as STARTING,
  creativeAssets,
  creativeEdits,
  creativeFeedRenders,
  creativeProjects,
  isWaiting,
  type RenderSpecs,
} from "@/lib/creative-studio/tables";
import { renderProps } from "@/lib/creative-studio/edit-service";
import { framesFor, isCrash, isRateLimit, lambdaLimits, presignOutput, renderState, renderersFor, startRender } from "@/lib/creative-studio/remotion";
import { COOLDOWN_MS, LIVE_MS, MAX_RENDER_ATTEMPTS, STARTING_STALE_MS, liveRenders, plainError, withStartGate } from "@/lib/creative-studio/render-queue";
import { probeSpecs, tempDir } from "@/lib/creative-studio/autocut";
import { writeStorage } from "@/lib/creative-studio/frames";
import { claimPoll, releasePoll } from "@/lib/creative-studio/render";
import { FEED_HEIGHT, FEED_WIDTH } from "@/remotion/types";

/**
 * The 4:5 feed version of a vertical video (Dec 3 2026, Marcel: "when I
 * download them, it should allow me to download them in feed format for ads
 * and, of course, the normal reels format"). The same edit, rendered again at
 * 1080×1350 by the same Remotion compositions with `feed: true`
 * (src/remotion/stage.tsx): the title, captions and anything moved by hand
 * stay inside the 4:5 frame. Nothing to edit by hand, no Kling credits.
 *
 * Made automatically right after a vertical video's own render finishes;
 * older videos get theirs on request (the edit card). It waits its turn like
 * any render (render-queue.ts), behind videos whose own render is waiting.
 */

type Edit = typeof creativeEdits.$inferSelect;
type Feed = typeof creativeFeedRenders.$inferSelect;
type Project = typeof creativeProjects.$inferSelect;

/** Renders up to this size are copied into storage; bigger ones stay in the Lambda bucket. */
const COPY_LIMIT = 300 * 1024 * 1024;
/** Crashed copies before giving up: the first crash retries once with lighter settings. */
const MAX_FEED_CRASHES = 2;

/** A vertical edit has a feed version; a VSL (16:9) doesn't. */
export const hasFeedVersion = (edit: { props: { format: string } }) => edit.props.format !== "vsl_16x9";

/** The feed version's file name next to the video's own: "…-v4-feed-4x5.mp4". */
export const feedStoragePath = (projectId: string, edit: Pick<Edit, "id" | "version">) => `${projectId}/edits/v${edit.version}-${edit.id}-feed-4x5.mp4`;

/**
 * Put the edit's feed version in line (and start it if AWS has room). A feed
 * version that's already made or on its way is left alone; a failed one starts over.
 */
export async function queueFeed(edit: Edit): Promise<Feed | null> {
  if (!hasFeedVersion(edit) || edit.status !== "done") return null;
  const [existing] = await db.select().from(creativeFeedRenders).where(eq(creativeFeedRenders.editId, edit.id)).limit(1);
  if (existing && existing.status !== "failed") return existing;
  const fresh = {
    status: "rendering" as const,
    renderId: null,
    renderBucket: null,
    renderAttempts: 0,
    renderCrashes: 0,
    progress: 0,
    outputAssetId: null,
    outputKey: null,
    specs: null,
    error: null,
    updatedAt: new Date(),
  };
  const [row] = existing
    ? await db
        .update(creativeFeedRenders)
        .set(fresh)
        .where(and(eq(creativeFeedRenders.id, existing.id), eq(creativeFeedRenders.status, "failed")))
        .returning()
    : await db.insert(creativeFeedRenders).values({ editId: edit.id, projectId: edit.projectId, ...fresh }).onConflictDoNothing().returning();
  if (!row) {
    // Another request queued it first.
    const [now] = await db.select().from(creativeFeedRenders).where(eq(creativeFeedRenders.editId, edit.id)).limit(1);
    return now ?? null;
  }
  await startFeedIfFree(row).catch((err) => console.error("[creative-studio] feed start failed:", err instanceof Error ? err.message : err));
  return row;
}

/**
 * Start a feed version that's waiting, if the AWS account has room and no
 * video's own render is waiting for a slot (those go first: they're what
 * someone is watching for).
 */
export async function startFeedIfFree(feed: Feed): Promise<"started" | "waiting" | "failed"> {
  if (!isWaiting(feed)) return "started";
  if (feed.renderId === STARTING) {
    if (Date.now() - feed.updatedAt.getTime() < STARTING_STALE_MS) return "waiting";
    await db
      .update(creativeFeedRenders)
      .set({ renderId: null })
      .where(and(eq(creativeFeedRenders.id, feed.id), eq(creativeFeedRenders.renderId, STARTING)));
  }
  if ((feed.renderAttempts > 0 || feed.renderCrashes > 0) && Date.now() - feed.updatedAt.getTime() < COOLDOWN_MS) return "waiting";

  const limits = await lambdaLimits();
  const live = new Date(Date.now() - LIVE_MS);
  // One start at a time across the account (withStartGate in render-queue.ts).
  const claimed = await withStartGate(async () => {
    const [row] = await db
      .update(creativeFeedRenders)
      .set({ renderId: STARTING, updatedAt: new Date() })
      .where(
        and(
          eq(creativeFeedRenders.id, feed.id),
          eq(creativeFeedRenders.status, "rendering"),
          isNull(creativeFeedRenders.renderId),
          sql`${liveRenders(live)} < ${limits.parallel}`,
          sql`NOT EXISTS (SELECT 1 FROM ${creativeEdits} WHERE ${and(
            eq(creativeEdits.status, "rendering"),
            isNull(creativeEdits.renderId),
            gt(creativeEdits.updatedAt, live)
          )})`
        )
      )
      .returning({ id: creativeFeedRenders.id });
    return row ?? null;
  });
  if (!claimed) return "waiting";

  try {
    const [edit] = await db.select().from(creativeEdits).where(eq(creativeEdits.id, feed.editId)).limit(1);
    if (!edit) throw new Error("The edit for this feed version is gone");
    // Every Lambda chunk downloads the cut, so the link has to outlive the render.
    const props = { ...(await renderProps(edit, 12 * 3600)), feed: true };
    const copies = renderersFor(limits.limit, feed.renderAttempts, framesFor(props.durationS));
    const { renderId, bucketName } = await startRender(props, copies, feed.renderCrashes > 0);
    await db
      .update(creativeFeedRenders)
      .set({ renderId, renderBucket: bucketName, progress: 0, updatedAt: new Date() })
      .where(eq(creativeFeedRenders.id, feed.id));
    return "started";
  } catch (err) {
    const message = err instanceof Error ? err.message : "Starting the feed version failed";
    console.error("[creative-studio] feed render start failed:", message);
    return (await requeueOrFailFeed(feed, message, limits.limit)) ? "waiting" : "failed";
  }
}

/** As render-queue.ts requeueOrFail: AWS refused = back in line with fewer copies; a crash = once more, lighter. */
async function requeueOrFailFeed(feed: Feed, message: string, limit?: number): Promise<boolean> {
  const attempts = feed.renderAttempts + 1;
  if (isRateLimit(message) && attempts < MAX_RENDER_ATTEMPTS) {
    await db
      .update(creativeFeedRenders)
      .set({ renderId: null, renderBucket: null, renderAttempts: attempts, progress: 0, error: null, updatedAt: new Date() })
      .where(eq(creativeFeedRenders.id, feed.id));
    return true;
  }
  const crashes = feed.renderCrashes + 1;
  if (isCrash(message) && crashes < MAX_FEED_CRASHES) {
    await db
      .update(creativeFeedRenders)
      .set({ renderId: null, renderBucket: null, renderCrashes: crashes, progress: 0, error: null, updatedAt: new Date() })
      .where(eq(creativeFeedRenders.id, feed.id));
    return true;
  }
  const [edit] = await db.select({ props: creativeEdits.props }).from(creativeEdits).where(eq(creativeEdits.id, feed.editId)).limit(1);
  await db
    .update(creativeFeedRenders)
    .set({
      status: "failed",
      renderId: null,
      renderBucket: null,
      error: plainError(message, limit ?? (await lambdaLimits()).limit, edit?.props.durationS ?? 60),
      updatedAt: new Date(),
    })
    .where(eq(creativeFeedRenders.id, feed.id));
  return false;
}

/**
 * Check this video's feed versions on their way (the video page every few
 * seconds, the background cron every 5 minutes): start one that's waiting,
 * save one that's done. Throws when saving fails.
 */
export async function pollFeedRenders(project: Project): Promise<void> {
  const feeds = await db
    .select()
    .from(creativeFeedRenders)
    .where(and(eq(creativeFeedRenders.projectId, project.id), eq(creativeFeedRenders.status, "rendering")))
    .orderBy(asc(creativeFeedRenders.createdAt));
  for (const feed of feeds) await pollFeed(project, feed);
}

async function pollFeed(project: Project, feed: Feed): Promise<void> {
  if (isWaiting(feed)) {
    await startFeedIfFree(feed);
    return;
  }
  if (!feed.renderId || !feed.renderBucket) return;
  const state = await renderState(feed.renderId, feed.renderBucket).catch((err) => {
    console.error("[creative-studio] feed render progress failed:", err instanceof Error ? err.message : err);
    return null;
  });
  if (!state) return;
  if (state.failed) {
    await requeueOrFailFeed(feed, state.failed);
    return;
  }
  if (!state.done || !state.outKey || !state.outBucket) {
    const progress = Math.round(state.progress * 100);
    if (progress !== feed.progress) await db.update(creativeFeedRenders).set({ progress, updatedAt: new Date() }).where(eq(creativeFeedRenders.id, feed.id));
    return;
  }

  // Saving it: one request at a time (the page and the cron could both find it done).
  if (!(await claimPoll(project.id))) return;
  const dir = await tempDir("cs-feed");
  try {
    const [now] = await db.select({ status: creativeFeedRenders.status }).from(creativeFeedRenders).where(eq(creativeFeedRenders.id, feed.id)).limit(1);
    if (now?.status !== "rendering") return;
    const [edit] = await db.select().from(creativeEdits).where(eq(creativeEdits.id, feed.editId)).limit(1);
    if (!edit) return;

    const url = await presignOutput(state.outBucket, state.outKey, 900);
    let file: string | null = null;
    let size = state.sizeBytes;
    if (size === null || size <= COPY_LIMIT) {
      const res = await fetch(url);
      if (!res.ok || !res.body) throw new Error(`Couldn't download the feed version (${res.status})`);
      const length = Number(res.headers.get("content-length") ?? "");
      if (Number.isFinite(length) && length > COPY_LIMIT) {
        size = length;
        await res.body.cancel().catch(() => {});
      } else {
        file = path.join(dir, "feed.mp4");
        await pipeline(Readable.fromWeb(res.body as import("stream/web").ReadableStream), createWriteStream(file));
        size = (await fs.stat(file)).size;
      }
    }

    const probed = await probeSpecs(file ?? url).catch(() => null);
    // Right after a deploy the render site can still be the old one, which makes a 9:16: not a feed version.
    if (probed?.width && probed.height && (probed.width !== FEED_WIDTH || probed.height !== FEED_HEIGHT)) {
      await db
        .update(creativeFeedRenders)
        .set({
          status: "failed",
          renderId: null,
          error: `It came out ${probed.width}×${probed.height} instead of ${FEED_WIDTH}×${FEED_HEIGHT} (the render site was probably still updating). Try again in a few minutes.`,
          updatedAt: new Date(),
        })
        .where(and(eq(creativeFeedRenders.id, feed.id), eq(creativeFeedRenders.status, "rendering")));
      return;
    }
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
          probed.width === FEED_WIDTH &&
          probed.height === FEED_HEIGHT &&
          probed.durationS !== null &&
          Math.abs(probed.durationS - expectedS) <= 0.1 &&
          probed.hasAudio
      ),
    };

    let outputAssetId: string | null = null;
    if (file) {
      const storagePath = feedStoragePath(project.id, edit);
      try {
        await writeStorage(storagePath, await fs.readFile(file), "video/mp4");
        const [asset] = await db
          .insert(creativeAssets)
          .values({
            projectId: project.id,
            kind: "feed_render",
            storagePath,
            mime: "video/mp4",
            durationMs: probed?.durationS ? Math.round(probed.durationS * 1000) : null,
            width: probed?.width ?? null,
            height: probed?.height ?? null,
            source: "remotion",
            providerTaskId: feed.renderId,
            metadata: { editId: edit.id, version: edit.version, style: edit.style, bytes: size, feed: true },
          })
          .returning({ id: creativeAssets.id });
        outputAssetId = asset.id;
      } catch (err) {
        console.warn("[creative-studio] feed version kept on S3:", err instanceof Error ? err.message : err);
      }
    }
    await db
      .update(creativeFeedRenders)
      .set({ status: "done", progress: 100, outputAssetId, outputKey: state.outKey, renderBucket: state.outBucket, specs, updatedAt: new Date() })
      .where(and(eq(creativeFeedRenders.id, feed.id), ne(creativeFeedRenders.status, "done")));
  } finally {
    await releasePoll(project.id).catch(() => {});
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

/** Feed versions still on their way anywhere (for the cron): their videos. */
export async function projectsWithFeedsRendering(): Promise<string[]> {
  const rows = await db
    .selectDistinct({ projectId: creativeFeedRenders.projectId })
    .from(creativeFeedRenders)
    .where(and(eq(creativeFeedRenders.status, "rendering"), sql`${creativeFeedRenders.updatedAt} > now() - interval '2 days'`));
  return rows.map((r) => r.projectId);
}
