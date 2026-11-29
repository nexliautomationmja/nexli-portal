import { NextRequest, NextResponse } from "next/server";
import { accessToken, KlingNotConnectedError, KlingToolError } from "@/lib/creative-studio/kling-mcp";
import { loadVideo, requireYoutubeAdmin, videoNotFound } from "@/lib/youtube-studio/access";
import { feedVideo, pollVideo } from "@/lib/youtube-studio/kling-feed";
import { chapterSummary } from "@/lib/youtube-studio/chapters";

// Sending and checking Kling, within one request's time.
export const maxDuration = 300;

type Ctx = { params: Promise<{ videoId: string }> };

/**
 * The page calls this every ~25 s while chapters are on Kling: check what's
 * rendering (saving finished clips), then send the next drafts while there's
 * room. The background cron does the same every 5 minutes.
 */
export async function POST(_req: NextRequest, { params }: Ctx) {
  const access = await requireYoutubeAdmin();
  if (!access.ok) return access.response;
  const video = await loadVideo(access.ownerId, (await params).videoId);
  if (!video) return videoNotFound();
  const started = Date.now();
  let feed = { sent: 0, inflight: 0, note: null as string | null };
  try {
    const token = await accessToken(access.ownerId);
    await pollVideo(token, video.id, 150_000);
    feed = await feedVideo(token, video, Math.max(20_000, 270_000 - (Date.now() - started)));
  } catch (err) {
    if (err instanceof KlingNotConnectedError || (err instanceof KlingToolError && err.kind === "auth")) {
      return NextResponse.json({ error: err.message, needsKling: true }, { status: 400 });
    }
    console.error("[youtube-studio] Kling feed failed:", err instanceof Error ? err.message : err);
  }
  return NextResponse.json({ chapters: await chapterSummary(video), feed });
}
