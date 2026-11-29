import { NextResponse } from "next/server";
import { and, eq, isNull } from "drizzle-orm";
import { db } from "@/db";
import { requireStudioAdmin } from "@/lib/creative-studio/access";
import { ensureYoutubeTables, youtubeVideos } from "@/lib/youtube-studio/tables";

/** YouTube Studio is admin-only, like Creative Studio (its chapters are Creative Studio videos). */
export async function requireYoutubeAdmin() {
  const access = await requireStudioAdmin();
  if (!access.ok) return access;
  await ensureYoutubeTables();
  return access;
}

export type YoutubeVideo = typeof youtubeVideos.$inferSelect;

export async function loadVideo(ownerId: string, id: string): Promise<YoutubeVideo | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const [row] = await db
    .select()
    .from(youtubeVideos)
    .where(and(eq(youtubeVideos.id, id), eq(youtubeVideos.ownerId, ownerId), isNull(youtubeVideos.archivedAt)))
    .limit(1);
  return row ?? null;
}

export const videoNotFound = () => NextResponse.json({ error: "YouTube video not found" }, { status: 404 });
