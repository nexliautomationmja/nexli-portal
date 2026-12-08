import { NextRequest, NextResponse } from "next/server";
import { and, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { loadVideo, requireYoutubeAdmin, videoNotFound } from "@/lib/youtube-studio/access";
import { youtubeVideos } from "@/lib/youtube-studio/tables";
import { convertJoined, stitchVideo, type StitchState } from "@/lib/youtube-studio/stitch";
import { videoView } from "@/lib/youtube-studio/view";

// Reading every chapter render from S3 and writing the joined file back: as long as one request allows (800 s with Fluid compute).
export const maxDuration = 800;

type Ctx = { params: Promise<{ videoId: string }> };

/**
 * Join the rendered chapters into one MP4 (claimed: one join at a time per video).
 * { action: "faststart" }: turn a join made before Dec 7 2026 (fragmented, slow to
 * start playing) into an ordinary fast-start MP4 (stitch.ts convertJoined).
 */
export async function POST(req: NextRequest, { params }: Ctx) {
  const started = Date.now();
  const access = await requireYoutubeAdmin();
  if (!access.ok) return access.response;
  const video = await loadVideo(access.ownerId, (await params).videoId);
  if (!video) return videoNotFound();
  const body = (await req.json().catch(() => null)) as { action?: unknown } | null;
  if (body?.action === "faststart") {
    try {
      const r = await convertJoined(video.id);
      const fresh = await loadVideo(access.ownerId, video.id);
      return NextResponse.json({ ...(await videoView(fresh!)), result: r });
    } catch (err) {
      const fresh = await loadVideo(access.ownerId, video.id);
      return NextResponse.json({ ...(await videoView(fresh!)), error: err instanceof Error ? err.message.slice(0, 300) : "Making the faster copy failed." }, { status: 502 });
    }
  }
  const joining: StitchState = { status: "joining", at: new Date().toISOString() };
  const claimed = await db
    .update(youtubeVideos)
    .set({ stitch: joining as unknown as Record<string, unknown> })
    .where(
      and(
        eq(youtubeVideos.id, video.id),
        sql`(${youtubeVideos.stitch} IS NULL OR ${youtubeVideos.stitch}->>'status' <> 'joining' OR (${youtubeVideos.stitch}->>'at')::timestamptz < now() - interval '6 minutes')`
      )
    )
    .returning({ id: youtubeVideos.id });
  if (claimed.length === 0) return NextResponse.json({ ...(await videoView(video)), error: "The chapters are already being joined." }, { status: 409 });

  let state: StitchState;
  try {
    state = await stitchVideo(video, started + maxDuration * 1000);
  } catch (err) {
    const message = err instanceof Error ? err.message.slice(0, 400) : "Joining the chapters failed.";
    console.error("[youtube-studio] join failed:", message);
    state = { status: "failed", at: new Date().toISOString(), error: message };
  }
  // A failed join keeps the last good file (if there was one) and says why.
  const prev = video.stitch as StitchState | null;
  const keep = state.status === "failed" && prev?.status === "done" ? { ...prev, error: state.error } : state;
  await db.update(youtubeVideos).set({ stitch: keep as unknown as Record<string, unknown>, updatedAt: new Date() }).where(eq(youtubeVideos.id, video.id));
  if (state.status === "done") {
    const { sendPush } = await import("@/lib/phone-app/push");
    await sendPush(video.ownerId, "youtube_joined", {
      title: "▶️ Your YouTube video is joined",
      body: `“${video.title}” is one MP4 now, ready to download.`,
      url: `/dashboard/youtube-studio/${video.id}`,
      tag: `yt-${video.id}`,
    });
  }
  const fresh = await loadVideo(access.ownerId, video.id);
  const view = await videoView(fresh!);
  return state.status === "failed" ? NextResponse.json({ ...view, error: state.error }, { status: 502 }) : NextResponse.json(view);
}
