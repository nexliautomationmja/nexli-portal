import { count, eq } from "drizzle-orm";
import { db } from "@/db";
import { creativeProjects } from "@/lib/creative-studio/tables";
import { youtubeVideos } from "@/lib/youtube-studio/tables";

/**
 * Where a free training's part sits (its index, how many parts, its module's
 * title), for a new-way edit of it (Dec 7 2026). Null when the video isn't a
 * training's part.
 */
export async function trainingPartOf(project: { youtubeVideoId: string | null; youtubeIndex: number | null }): Promise<{ index: number; count: number; title: string } | null> {
  if (!project.youtubeVideoId) return null;
  const [video] = await db
    .select({ kind: youtubeVideos.kind, outline: youtubeVideos.outline })
    .from(youtubeVideos)
    .where(eq(youtubeVideos.id, project.youtubeVideoId))
    .limit(1);
  if (!video || video.kind !== "training") return null;
  const [parts] = await db.select({ n: count() }).from(creativeProjects).where(eq(creativeProjects.youtubeVideoId, project.youtubeVideoId));
  const index = project.youtubeIndex ?? 0;
  return { index, count: Math.max(index + 1, Number(parts?.n ?? 0)), title: video.outline?.chapters[index]?.title ?? "" };
}
