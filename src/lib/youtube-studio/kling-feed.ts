import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import { db } from "@/db";
import { creativeClips, creativeProjects } from "@/lib/creative-studio/tables";
import { pollClips, releaseStranded, submitClips } from "@/lib/creative-studio/render";
import { youtubeVideos } from "@/lib/youtube-studio/tables";
import type { YoutubeVideo } from "@/lib/youtube-studio/access";

/**
 * Kling for a YouTube video (Nov 29 2026). An hour is ~600 clips: instead of
 * sending a chapter's clips all at once per press, the feeder keeps up to
 * YT_KLING_INFLIGHT (20) clips on Kling across the video's approved chapters,
 * sending the next drafts in chapter order as others finish. submitClips
 * claims each clip, so the page and the cron feeding together never send one
 * twice. A rate limit pauses feeding for 5 minutes.
 */

const INFLIGHT = Math.max(2, Number(process.env.YT_KLING_INFLIGHT) || 20);
const PAUSE_MS = 5 * 60_000;

export interface KlingFeedState {
  note?: string | null;
  pausedUntil?: string | null;
  at?: string;
}

export async function approvedChapters(videoId: string) {
  return db
    .select()
    .from(creativeProjects)
    .where(and(eq(creativeProjects.youtubeVideoId, videoId), inArray(creativeProjects.status, ["approved", "rendering"])))
    .orderBy(asc(creativeProjects.youtubeIndex));
}

/** Send the next drafts while there's room on Kling. Returns how many went. */
export async function feedVideo(token: string, video: YoutubeVideo, budgetMs: number): Promise<{ sent: number; inflight: number; note: string | null }> {
  const started = Date.now();
  const state = (video.kling ?? {}) as KlingFeedState;
  if (state.pausedUntil && new Date(state.pausedUntil).getTime() > Date.now()) return { sent: 0, inflight: 0, note: state.note ?? null };
  const chapters = await approvedChapters(video.id);
  if (chapters.length === 0) return { sent: 0, inflight: 0, note: null };
  const ids = chapters.map((c) => c.id);
  // Clips a killed request claimed but never sent count as "on Kling" forever otherwise.
  await releaseStranded(ids);
  const clips = await db
    .select()
    .from(creativeClips)
    .where(and(inArray(creativeClips.projectId, ids), inArray(creativeClips.status, ["draft", "queued", "rendering"])));
  const inflight = clips.filter((c) => c.status === "queued" || c.status === "rendering").length;
  let room = INFLIGHT - inflight;
  let sent = 0;
  let note: string | null = null;
  let paused = false;
  for (const ch of chapters) {
    if (room <= 0 || Date.now() - started > budgetMs) break;
    const drafts = clips
      .filter((c) => c.projectId === ch.id && c.status === "draft" && !c.klingTaskId)
      .sort((a, b) => a.idx - b.idx)
      .slice(0, room);
    if (drafts.length === 0) continue;
    const report = await submitClips(token, ch, drafts);
    sent += report.submitted;
    room -= report.submitted;
    if (report.message) note = report.message;
    // Rate-limited, out of credits or signed out: stop for now (the next drafts wait).
    if (report.message && /rate|press render again|balance covers|credits|sign/i.test(report.message)) {
      paused = /rate|press render again/i.test(report.message);
      break;
    }
  }
  const next: KlingFeedState = {
    note,
    pausedUntil: paused ? new Date(Date.now() + PAUSE_MS).toISOString() : null,
    at: new Date().toISOString(),
  };
  if (JSON.stringify(next.note) !== JSON.stringify(state.note ?? null) || paused || sent > 0) {
    await db.update(youtubeVideos).set({ kling: next as Record<string, unknown> }).where(eq(youtubeVideos.id, video.id));
  }
  return { sent, inflight: inflight + sent, note };
}

/** Check Kling for the video's chapters with clips rendering (each takes its turn), and save finished clips. */
export async function pollVideo(token: string, videoId: string, budgetMs: number): Promise<number> {
  const started = Date.now();
  const rendering = await db
    .selectDistinct({ projectId: creativeClips.projectId })
    .from(creativeClips)
    .innerJoin(creativeProjects, eq(creativeProjects.id, creativeClips.projectId))
    .where(and(eq(creativeProjects.youtubeVideoId, videoId), eq(creativeClips.status, "rendering"), isNull(creativeProjects.studioId)));
  if (rendering.length === 0) return 0;
  const chapters = await db.select().from(creativeProjects).where(inArray(creativeProjects.id, rendering.map((r) => r.projectId)));
  let finished = 0;
  for (const ch of chapters.sort((a, b) => (a.youtubeIndex ?? 0) - (b.youtubeIndex ?? 0))) {
    const left = budgetMs - (Date.now() - started);
    if (left < 10_000) break;
    const r = await pollClips(token, ch, Math.min(60_000, left - 5_000));
    finished += r.finished;
  }
  return finished;
}
