import { NextRequest, NextResponse } from "next/server";
import { loadVideo, requireYoutubeAdmin, videoNotFound } from "@/lib/youtube-studio/access";
import { spreadFirstFrame } from "@/lib/youtube-studio/chapters";
import { videoView } from "@/lib/youtube-studio/view";

export const maxDuration = 120;

type Ctx = { params: Promise<{ videoId: string }> };

/** Chapter 1's frame becomes every other chapter's opening frame: one look for the whole video. */
export async function POST(_req: NextRequest, { params }: Ctx) {
  const access = await requireYoutubeAdmin();
  if (!access.ok) return access.response;
  const video = await loadVideo(access.ownerId, (await params).videoId);
  if (!video) return videoNotFound();
  try {
    await spreadFirstFrame(video);
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "Couldn't copy the frame" }, { status: 400 });
  }
  const fresh = await loadVideo(access.ownerId, video.id);
  return NextResponse.json(await videoView(fresh!));
}
