import { NextRequest, NextResponse } from "next/server";
import { and, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { lambdaLimits } from "@/lib/creative-studio/remotion";
import { claudeError } from "@/lib/creative-studio/script";
import { loadVideo, requireYoutubeAdmin, videoNotFound } from "@/lib/youtube-studio/access";
import { youtubeVideos } from "@/lib/youtube-studio/tables";
import { writeOutline } from "@/lib/youtube-studio/outline";
import { chaptersOf, videoView } from "@/lib/youtube-studio/view";

// One Claude call (an hour's outline can take a minute or two).
export const maxDuration = 300;

type Ctx = { params: Promise<{ videoId: string }> };

/**
 * Write the outline (POST {}), or revise it (POST { note }). Claimed, so two
 * tabs never write it twice; 409 while another request is writing it.
 */
export async function POST(req: NextRequest, { params }: Ctx) {
  const access = await requireYoutubeAdmin();
  if (!access.ok) return access.response;
  const video = await loadVideo(access.ownerId, (await params).videoId);
  if (!video) return videoNotFound();
  if ((await chaptersOf(video.id)).length > 0) return NextResponse.json({ error: "The chapters are made from this outline already." }, { status: 409 });
  const body = (await req.json().catch(() => null)) as { note?: unknown } | null;
  const note = typeof body?.note === "string" ? body.note.trim().slice(0, 3000) : "";
  if (!note && video.outline) return NextResponse.json(await videoView(video));

  const claimed = await db
    .update(youtubeVideos)
    .set({ claimedAt: sql`now()`, error: null })
    .where(and(eq(youtubeVideos.id, video.id), sql`(${youtubeVideos.claimedAt} IS NULL OR ${youtubeVideos.claimedAt} < now() - interval '320 seconds')`))
    .returning({ id: youtubeVideos.id });
  if (claimed.length === 0) return NextResponse.json({ ...(await videoView(video)), error: "The outline is already being written." }, { status: 409 });

  try {
    const limits = await lambdaLimits();
    const outline = await writeOutline(video, limits.renderers, note || undefined);
    const untitled = video.title === "Untitled YouTube video" || video.title === "Untitled free training";
    await db
      .update(youtubeVideos)
      .set({ outline, claimedAt: null, error: null, updatedAt: new Date(), ...(untitled && outline.titleOptions[0] ? { title: outline.titleOptions[0] } : {}) })
      .where(eq(youtubeVideos.id, video.id));
  } catch (err) {
    console.error("[youtube-studio] outline failed:", err instanceof Error ? err.message : err);
    const message = claudeError(err, "Writing the outline failed. Try again.");
    await db.update(youtubeVideos).set({ claimedAt: null, error: message }).where(eq(youtubeVideos.id, video.id));
    return NextResponse.json({ error: message }, { status: 502 });
  }
  const fresh = await loadVideo(access.ownerId, video.id);
  return NextResponse.json(await videoView(fresh!));
}
