import { and, asc, desc, eq, inArray, isNotNull } from "drizzle-orm";
import { db } from "@/db";
import { creativeEdits, creativeProjects } from "@/lib/creative-studio/tables";
import { mp4Name, presignDownload, presignOutput } from "@/lib/creative-studio/remotion";
import { checkJoinedFile } from "@/lib/youtube-studio/stitch-check";
import type { StitchState } from "@/lib/youtube-studio/stitch";
import type { YoutubePackage } from "@/lib/youtube-studio/package";
import { signPaths } from "@/lib/creative-studio/storage";
import { youtubeVideos } from "@/lib/youtube-studio/tables";
import { isTrainingEditStyle, outlineMinutes, type TrainingEditStyle, type YoutubeOutline } from "@/lib/youtube-studio/shared";
import type { YoutubeVideo } from "@/lib/youtube-studio/access";

/** A chapter as the video page lists it (the board fills in its progress from the batch-style summary). */
export interface ChapterLite {
  id: string;
  index: number;
  title: string;
  status: string;
}

/** What the YouTube video page gets. */
export interface YoutubeVideoView {
  id: string;
  /** "training" = a Nexli free training (a VSL made the YouTube way): no YouTube package or thumbnail. */
  kind: "youtube" | "training";
  vslAudience: string | null;
  /** A training's edit for every part (null = not picked yet). */
  editStyle: TrainingEditStyle | null;
  title: string;
  topic: string;
  targetMinutes: number;
  presenter: { id: string; name: string } | null;
  broll: boolean;
  frameUrl: string | null;
  outline: YoutubeOutline | null;
  outlineMinutes: number;
  /** The outline is being written right now (another tab, or this one). */
  planning: boolean;
  chapters: ChapterLite[];
  /** The joined MP4: its link (6 h), size and chapter starts; `current` = made from every chapter's latest render. */
  stitch: (StitchState & { url: string | null; /** Saves the file (attachment) instead of opening it. */ downloadUrl: string | null; /** S3 wouldn't hand the file out (stitch-check.ts). */ problem: string | null; current: boolean }) | null;
  /** The YouTube upload details (title, description, tags), once written. */
  package: YoutubePackage | null;
  error: string | null;
  createdAt: string;
}

/** A video in the home page's list. */
export interface YoutubeVideoCard {
  id: string;
  kind: "youtube" | "training";
  /** Its first chapter (a training opens there, in Creative Studio). Null until the chapters are made. */
  firstChapterId: string | null;
  title: string;
  targetMinutes: number;
  broll: boolean;
  frameUrl: string | null;
  chapters: number;
  stage: string;
  createdAt: string;
}

const PLANNING_MS = 320_000;

export async function chaptersOf(videoId: string): Promise<(typeof creativeProjects.$inferSelect)[]> {
  return db
    .select()
    .from(creativeProjects)
    .where(eq(creativeProjects.youtubeVideoId, videoId))
    .orderBy(asc(creativeProjects.youtubeIndex));
}

export async function videoView(video: YoutubeVideo): Promise<YoutubeVideoView> {
  const chapters = await chaptersOf(video.id);
  const urls = await signPaths([video.frame?.path]);
  return {
    id: video.id,
    kind: video.kind === "training" ? "training" : "youtube",
    vslAudience: video.vslAudience ?? null,
    editStyle: isTrainingEditStyle(video.editStyle) ? video.editStyle : null,
    title: video.title,
    topic: video.topic,
    targetMinutes: video.targetMinutes,
    presenter: video.presenter?.id ? { id: video.presenter.id, name: video.presenter.name } : null,
    broll: video.broll,
    frameUrl: video.frame ? urls.get(video.frame.path) ?? null : null,
    outline: video.outline,
    outlineMinutes: outlineMinutes(video.outline),
    planning: Boolean(video.claimedAt && Date.now() - video.claimedAt.getTime() < PLANNING_MS),
    chapters: chapters.map((c) => ({ id: c.id, index: c.youtubeIndex ?? 0, title: c.title, status: c.status })),
    stitch: await stitchView(video.stitch as StitchState | null, chapters.map((c) => c.id), video.title),
    package: (video.package as unknown as YoutubePackage | null) ?? null,
    error: video.error,
    createdAt: video.createdAt.toISOString(),
  };
}

/** The join as the page shows it: a fresh link, and whether every chapter's latest render is in it. */
async function stitchView(stitch: StitchState | null, chapterIds: string[], title: string): Promise<YoutubeVideoView["stitch"]> {
  if (!stitch) return null;
  const onS3 = stitch.status === "done" && stitch.bucket && stitch.key;
  const [url, downloadUrl] = onS3
    ? await Promise.all([
        presignOutput(stitch.bucket!, stitch.key!, 6 * 3600).catch(() => null),
        presignDownload(stitch.bucket!, stitch.key!, mp4Name(title), 6 * 3600).catch((err) => {
          console.error("[youtube-studio] download link failed:", err instanceof Error ? err.message : err);
          return null;
        }),
      ])
    : [null, null];
  // Whether S3 actually hands the file out (logged; shown on the card when it doesn't).
  const problem = onS3 ? await checkJoinedFile(stitch.bucket!, stitch.key!, title).catch((err) => (err instanceof Error ? err.message : String(err))) : null;
  let current = false;
  if (stitch.chapters?.length && chapterIds.length) {
    const edits = await db
      .select({ id: creativeEdits.id, projectId: creativeEdits.projectId })
      .from(creativeEdits)
      .where(and(inArray(creativeEdits.projectId, chapterIds), eq(creativeEdits.status, "done")))
      .orderBy(desc(creativeEdits.version));
    const latest = new Map<string, string>();
    for (const e of edits) if (!latest.has(e.projectId)) latest.set(e.projectId, e.id);
    current = stitch.chapters.length === chapterIds.length && stitch.chapters.every((c) => latest.get(c.projectId) === c.editId);
  }
  return { ...stitch, url, downloadUrl, problem, current };
}

/** The owner's videos, newest first, for the home page: YouTube videos, or (Dec 7 2026) only the free trainings. */
export async function videoCards(ownerId: string, kind: "youtube" | "training" = "youtube"): Promise<YoutubeVideoCard[]> {
  const rows = await db
    .select()
    .from(youtubeVideos)
    .where(and(eq(youtubeVideos.ownerId, ownerId), eq(youtubeVideos.kind, kind)))
    .orderBy(asc(youtubeVideos.createdAt));
  const live = rows.filter((r) => !r.archivedAt).reverse().slice(0, 60);
  const ids = live.map((r) => r.id);
  const chapters = ids.length
    ? await db
        .select({ id: creativeProjects.id, index: creativeProjects.youtubeIndex, videoId: creativeProjects.youtubeVideoId, status: creativeProjects.status })
        .from(creativeProjects)
        .where(and(isNotNull(creativeProjects.youtubeVideoId), inArray(creativeProjects.youtubeVideoId, ids)))
    : [];
  const urls = await signPaths(live.map((r) => r.frame?.path));
  return live.map((r) => {
    const mine = chapters.filter((c) => c.videoId === r.id);
    const stage = mine.length ? `${mine.length} ${r.kind === "training" ? "parts" : "chapters"}` : r.outline ? "Outline ready" : "Planning";
    return {
      id: r.id,
      kind: r.kind === "training" ? ("training" as const) : ("youtube" as const),
      firstChapterId: mine.find((c) => (c.index ?? 0) === 0)?.id ?? null,
      title: r.title,
      targetMinutes: r.targetMinutes,
      broll: r.broll,
      frameUrl: r.frame ? urls.get(r.frame.path) ?? null : null,
      chapters: mine.length,
      stage,
      createdAt: r.createdAt.toISOString(),
    };
  });
}
