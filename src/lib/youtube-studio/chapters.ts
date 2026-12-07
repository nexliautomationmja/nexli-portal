import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { creativeAssets, creativeProjects } from "@/lib/creative-studio/tables";
import { EMPTY_BRIEF } from "@/lib/creative-studio/prompts";
import { readStorage, setOpeningFrame } from "@/lib/creative-studio/frames";
import { summarizeProjects, type BatchVideo } from "@/lib/creative-studio/batch-service";
import { chapterDirection } from "@/lib/youtube-studio/focus";
import { youtubeVideos } from "@/lib/youtube-studio/tables";
import type { YoutubeVideo } from "@/lib/youtube-studio/access";
import { chaptersOf } from "@/lib/youtube-studio/view";
import { signPaths } from "@/lib/creative-studio/storage";

/**
 * Make the chapters: one Creative Studio video per outline chapter (16:9,
 * Nexli's studio, the video's presenter), each with its brief. A frame pasted
 * for the video becomes every chapter's opening frame. Returns the new ids.
 */
export async function makeChapters(video: YoutubeVideo, actorId: string): Promise<string[]> {
  const outline = video.outline;
  if (!outline || outline.chapters.length < 3) throw new Error("Write the outline first (at least 3 chapters).");
  const rows = await db
    .insert(creativeProjects)
    .values(
      outline.chapters.map((c, i) => ({
        ownerId: video.ownerId,
        createdBy: actorId,
        studioId: null,
        // A free training's parts read as parts (their page shows the training around them).
        title: (video.kind === "training" ? `Part ${i + 1} · ${c.title}` : `${i + 1}. ${c.title}`).slice(0, 200),
        format: "vsl_16x9" as const,
        rig: "solo_locked" as const,
        brief: { ...EMPTY_BRIEF, direction: chapterDirection(video, i) },
        presenter: video.presenter,
        youtubeVideoId: video.id,
        youtubeIndex: i,
      }))
    )
    .returning({ id: creativeProjects.id });
  if (video.frame?.path) {
    const bytes = await readStorage(video.frame.path);
    await copyFrameInto(await chaptersOf(video.id), bytes);
  }
  return rows.map((r) => r.id);
}

/** Make `bytes` the opening frame of each of these chapters (one at a time; each is a small PNG). */
async function copyFrameInto(chapters: (typeof creativeProjects.$inferSelect)[], bytes: Buffer): Promise<void> {
  for (const ch of chapters) await setOpeningFrame(ch, bytes, "youtube");
}

/** First frame (storage path) of each of these projects. */
export async function firstFrames(projectIds: string[]): Promise<Map<string, string>> {
  if (projectIds.length === 0) return new Map();
  const frames = await db
    .select({ projectId: creativeAssets.projectId, storagePath: creativeAssets.storagePath })
    .from(creativeAssets)
    .where(and(inArray(creativeAssets.projectId, projectIds), eq(creativeAssets.kind, "frame")))
    .orderBy(asc(creativeAssets.sort));
  const out = new Map<string, string>();
  for (const f of frames) if (f.projectId && f.storagePath && !out.has(f.projectId)) out.set(f.projectId, f.storagePath);
  return out;
}

/**
 * Chapter 1's frame becomes every other chapter's opening frame (the ones
 * without one), and the video's own frame. Returns how many it set.
 */
export async function spreadFirstFrame(video: YoutubeVideo): Promise<number> {
  const chapters = await chaptersOf(video.id);
  const first = chapters.find((c) => (c.youtubeIndex ?? 0) === 0);
  if (!first) throw new Error("Make the chapters first.");
  const frames = await firstFrames(chapters.map((c) => c.id));
  const path = frames.get(first.id);
  if (!path) throw new Error("Chapter 1 doesn't have a frame yet.");
  const bytes = await readStorage(path);
  const missing = chapters.filter((c) => c.id !== first.id && !frames.has(c.id));
  await copyFrameInto(missing, bytes);
  await db
    .update(youtubeVideos)
    .set({ frame: { path, mime: "image/png", width: null, height: null }, updatedAt: new Date() })
    .where(eq(youtubeVideos.id, video.id));
  return missing.length;
}

/** A chapter's stock B-roll on its current cut. */
export interface ChapterBroll {
  /** Planned (or skipped) for the chapter's latest final cut. */
  planned: boolean;
  skipped: boolean;
  pending: number;
  ready: number;
  failed: number;
  shots: { id: string; status: string; start: number; end: number; query: string; credit: string; options: number; url: string | null; error: string | null }[];
}

export type ChapterVideo = BatchVideo & { broll: ChapterBroll | null };

/** The chapters' progress, as the board polls it (the batch board's summary, plus words and B-roll). */
export async function chapterSummary(video: YoutubeVideo): Promise<ChapterVideo[]> {
  const chapters = await chaptersOf(video.id);
  const shot = video.outline?.shot ?? "";
  const base = await summarizeProjects(chapters, (p) => ((p.youtubeIndex ?? 0) === 0 ? { shot } : undefined), (p) => p.youtubeIndex ?? 0);
  if (!video.broll || chapters.length === 0) return base.map((v) => ({ ...v, broll: null }));
  const ids = chapters.map((c) => c.id);
  const rows = await db
    .select()
    .from(creativeAssets)
    .where(and(inArray(creativeAssets.projectId, ids), inArray(creativeAssets.kind, ["final_cut", "broll", "broll_plan"])))
    .orderBy(desc(creativeAssets.createdAt));
  const ready = rows.filter((r) => r.kind === "broll" && r.status === "ready" && r.storagePath);
  const urls = await signPaths(ready.map((r) => r.storagePath), 6 * 3600);
  return base.map((v) => {
    const mine = rows.filter((r) => r.projectId === v.id);
    const cut = mine.find((r) => r.kind === "final_cut");
    const plan = mine.find((r) => r.kind === "broll_plan");
    const planMeta = (plan?.metadata ?? {}) as { finalCutId?: string; skipped?: boolean };
    const shots = mine
      .filter((r) => r.kind === "broll")
      .map((r) => {
        const m = (r.metadata ?? {}) as { start?: number; end?: number; query?: string; credit?: string; candidates?: unknown[] };
        return {
          id: r.id,
          status: r.status,
          start: m.start ?? 0,
          end: m.end ?? 0,
          query: m.query ?? "",
          credit: m.credit ?? "",
          options: Array.isArray(m.candidates) ? m.candidates.length : 0,
          url: r.storagePath ? urls.get(r.storagePath) ?? null : null,
          error: r.error,
        };
      })
      .sort((a, b) => a.start - b.start);
    return {
      ...v,
      broll: {
        planned: Boolean(cut && planMeta.finalCutId === cut.id),
        skipped: Boolean(planMeta.skipped),
        pending: shots.filter((x) => x.status === "pending").length,
        ready: shots.filter((x) => x.status === "ready").length,
        failed: shots.filter((x) => x.status === "failed").length,
        shots,
      },
    };
  });
}
