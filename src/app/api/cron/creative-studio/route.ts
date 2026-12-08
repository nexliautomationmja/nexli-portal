import { NextRequest, NextResponse } from "next/server";
import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { creativeClips, creativeEdits, creativeProjects, ensureCreativeStudioTables } from "@/lib/creative-studio/tables";
import { pollClips, releaseStranded } from "@/lib/creative-studio/render";
import { pollEditRender } from "@/lib/creative-studio/edit-poll";
import { pollFeedRenders, projectsWithFeedsRendering } from "@/lib/creative-studio/feed-render";
import { accessToken, KlingNotConnectedError, KlingToolError } from "@/lib/creative-studio/kling-mcp";
import { ensureYoutubeTables, youtubeVideos } from "@/lib/youtube-studio/tables";
import { feedVideo } from "@/lib/youtube-studio/kling-feed";
import { checkJoinedFile } from "@/lib/youtube-studio/stitch-check";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** Leave time to answer before the 300 s limit. */
const BUDGET_MS = 240_000;
/** Of which Kling may use this much (its links expire in ~24 h, so it goes first). */
const KLING_BUDGET_MS = 160_000;

/**
 * Every 5 minutes (Nov 29 2026): what the video pages do while they're open,
 * done with them closed. Checks Kling for every video with clips rendering
 * and saves the finished ones before Kling's links expire (~24 h), then checks
 * Lambda renders and their 4:5 feed versions (starts ones waiting for a
 * slot, saves finished ones). Each
 * video is claimed for its turn, so a page open at the same time never
 * checks or saves alongside it.
 */
export async function GET(req: NextRequest) {
  if (req.headers.get("authorization") !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const started = Date.now();
  await ensureCreativeStudioTables();
  await ensureYoutubeTables();
  const out = {
    kling: { videos: 0, finished: 0, busy: 0, skipped: 0 },
    youtube: { videos: 0, sent: 0 },
    renders: { videos: 0, failed: 0 },
    feeds: { videos: 0, failed: 0 },
  };

  // Clips a killed request claimed but never sent: back to draft (a training's feed below sends them again).
  await releaseStranded().catch((err) => console.error("[cron/creative-studio] releasing stranded clips failed:", err instanceof Error ? err.message : err));

  // Kling: videos with clips rendering, touched in the last 3 days, oldest-checked first.
  const rendering = await db
    .selectDistinct({ projectId: creativeClips.projectId })
    .from(creativeClips)
    .where(and(eq(creativeClips.status, "rendering"), sql`${creativeClips.updatedAt} > now() - interval '3 days'`));
  const projects = rendering.length
    ? await db.select().from(creativeProjects).where(inArray(creativeProjects.id, rendering.map((r) => r.projectId)))
    : [];
  const tokens = new Map<string, string | null>();
  for (const project of projects) {
    const left = KLING_BUDGET_MS - (Date.now() - started);
    if (left < 15_000) break;
    if (!tokens.has(project.ownerId)) {
      tokens.set(
        project.ownerId,
        await accessToken(project.ownerId).catch((err) => {
          if (!(err instanceof KlingNotConnectedError)) console.error("[cron/creative-studio] Kling token failed:", err instanceof Error ? err.message : err);
          return null;
        })
      );
    }
    const token = tokens.get(project.ownerId);
    if (!token) {
      out.kling.skipped++;
      continue;
    }
    try {
      const r = await pollClips(token, project, Math.min(60_000, left - 10_000));
      out.kling.videos++;
      out.kling.finished += r.finished;
      if (r.busy) out.kling.busy++;
    } catch (err) {
      if (err instanceof KlingToolError && err.kind === "auth") tokens.set(project.ownerId, null);
      console.error("[cron/creative-studio] Kling check failed:", err instanceof Error ? err.message : err);
    }
  }

  // YouTube Studio: keep each video's approved chapters fed to Kling (the next drafts as others finish).
  const feeding = await db
    .selectDistinct({ videoId: creativeProjects.youtubeVideoId })
    .from(creativeProjects)
    .where(and(inArray(creativeProjects.status, ["approved", "rendering"]), sql`${creativeProjects.youtubeVideoId} IS NOT NULL`));
  const ytIds = feeding.map((f) => f.videoId).filter((v): v is string => Boolean(v));
  const ytVideos = ytIds.length ? await db.select().from(youtubeVideos).where(inArray(youtubeVideos.id, ytIds)) : [];
  for (const video of ytVideos) {
    const left = KLING_BUDGET_MS + 40_000 - (Date.now() - started);
    if (left < 20_000) break;
    if (!tokens.has(video.ownerId)) tokens.set(video.ownerId, await accessToken(video.ownerId).catch(() => null));
    const token = tokens.get(video.ownerId);
    if (!token) continue;
    try {
      const r = await feedVideo(token, video, Math.min(60_000, left - 10_000));
      out.youtube.videos++;
      out.youtube.sent += r.sent;
    } catch (err) {
      console.error("[cron/creative-studio] YouTube feed failed:", err instanceof Error ? err.message : err);
    }
  }

  // Joined videos from the last 2 days: can S3 hand the file out? (logged; stitch-check.ts)
  const joined = await db
    .select({ title: youtubeVideos.title, stitch: youtubeVideos.stitch })
    .from(youtubeVideos)
    .where(and(sql`${youtubeVideos.stitch}->>'status' = 'done'`, sql`${youtubeVideos.updatedAt} > now() - interval '2 days'`));
  for (const j of joined) {
    const st = j.stitch as { bucket?: string; key?: string } | null;
    if (st?.bucket && st.key) await checkJoinedFile(st.bucket, st.key, j.title, { deep: true }).catch(() => null);
  }

  // Lambda renders: rendering (or waiting for a slot) in the last 2 days.
  const edits = await db
    .selectDistinct({ projectId: creativeEdits.projectId })
    .from(creativeEdits)
    .where(and(eq(creativeEdits.status, "rendering"), sql`${creativeEdits.updatedAt} > now() - interval '2 days'`));
  const editProjects = edits.length ? await db.select().from(creativeProjects).where(inArray(creativeProjects.id, edits.map((e) => e.projectId))) : [];
  for (const project of editProjects) {
    if (BUDGET_MS - (Date.now() - started) < 30_000) break;
    try {
      await pollEditRender(project);
      out.renders.videos++;
    } catch (err) {
      out.renders.failed++;
      console.error("[cron/creative-studio] render check failed:", err instanceof Error ? err.message : err);
    }
  }

  // 4:5 feed versions on their way (feed-render.ts): start waiting ones, save finished ones.
  const feedIds = await projectsWithFeedsRendering();
  const feedProjects = feedIds.length ? await db.select().from(creativeProjects).where(inArray(creativeProjects.id, feedIds)) : [];
  for (const project of feedProjects) {
    if (BUDGET_MS - (Date.now() - started) < 30_000) break;
    try {
      await pollFeedRenders(project);
      out.feeds.videos++;
    } catch (err) {
      out.feeds.failed++;
      console.error("[cron/creative-studio] feed check failed:", err instanceof Error ? err.message : err);
    }
  }
  return NextResponse.json({ ...out, ms: Date.now() - started });
}
