import { and, asc, eq, inArray, isNotNull } from "drizzle-orm";
import { db } from "@/db";
import { creativeProjects } from "@/lib/creative-studio/tables";
import { signPaths } from "@/lib/creative-studio/storage";
import { youtubeVideos } from "@/lib/youtube-studio/tables";
import { outlineMinutes, type YoutubeOutline } from "@/lib/youtube-studio/shared";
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
  error: string | null;
  createdAt: string;
}

/** A video in the home page's list. */
export interface YoutubeVideoCard {
  id: string;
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
    error: video.error,
    createdAt: video.createdAt.toISOString(),
  };
}

/** The owner's videos, newest first, for the home page. */
export async function videoCards(ownerId: string): Promise<YoutubeVideoCard[]> {
  const rows = await db
    .select()
    .from(youtubeVideos)
    .where(and(eq(youtubeVideos.ownerId, ownerId)))
    .orderBy(asc(youtubeVideos.createdAt));
  const live = rows.filter((r) => !r.archivedAt).reverse().slice(0, 60);
  const ids = live.map((r) => r.id);
  const chapters = ids.length
    ? await db
        .select({ videoId: creativeProjects.youtubeVideoId, status: creativeProjects.status })
        .from(creativeProjects)
        .where(and(isNotNull(creativeProjects.youtubeVideoId), inArray(creativeProjects.youtubeVideoId, ids)))
    : [];
  const urls = await signPaths(live.map((r) => r.frame?.path));
  return live.map((r) => {
    const mine = chapters.filter((c) => c.videoId === r.id);
    const stage = mine.length ? `${mine.length} chapters` : r.outline ? "Outline ready" : "Planning";
    return {
      id: r.id,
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
