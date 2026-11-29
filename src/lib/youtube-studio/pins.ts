import { and, eq, isNull } from "drizzle-orm";
import { db } from "@/db";
import type { FrameSpec } from "@/lib/creative-studio/tables";
import { youtubeVideos } from "@/lib/youtube-studio/tables";

/**
 * Every chapter of a YouTube video starts from the same frame, so its Kling
 * prompts use one description of it: the first chapter written pins its
 * description on the video, and every chapter written after uses that one.
 */
export async function pinnedFrameSpec(videoId: string): Promise<FrameSpec | null> {
  const [row] = await db.select({ frameSpec: youtubeVideos.frameSpec }).from(youtubeVideos).where(eq(youtubeVideos.id, videoId)).limit(1);
  return row?.frameSpec ?? null;
}

/** Pin `spec` unless another chapter already did. */
export async function pinFrameSpec(videoId: string, spec: FrameSpec): Promise<void> {
  await db
    .update(youtubeVideos)
    .set({ frameSpec: spec, updatedAt: new Date() })
    .where(and(eq(youtubeVideos.id, videoId), isNull(youtubeVideos.frameSpec)));
}
