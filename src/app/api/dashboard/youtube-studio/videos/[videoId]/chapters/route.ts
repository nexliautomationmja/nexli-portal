import { NextRequest, NextResponse } from "next/server";
import { loadVideo, requireYoutubeAdmin, videoNotFound } from "@/lib/youtube-studio/access";
import { makeChapters } from "@/lib/youtube-studio/chapters";
import { chaptersOf, videoView } from "@/lib/youtube-studio/view";

// One insert, then the pasted frame copied into each chapter.
export const maxDuration = 120;

type Ctx = { params: Promise<{ videoId: string }> };

/** Make the chapters from the outline (once): one Creative Studio video each. */
export async function POST(_req: NextRequest, { params }: Ctx) {
  const access = await requireYoutubeAdmin();
  if (!access.ok) return access.response;
  const video = await loadVideo(access.ownerId, (await params).videoId);
  if (!video) return videoNotFound();
  if ((await chaptersOf(video.id)).length > 0) return NextResponse.json({ ...(await videoView(video)), error: "The chapters are made already." }, { status: 409 });
  try {
    await makeChapters(video, access.actorId);
  } catch (err) {
    console.error("[youtube-studio] making chapters failed:", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: err instanceof Error ? err.message : "Making the chapters failed" }, { status: 400 });
  }
  const fresh = await loadVideo(access.ownerId, video.id);
  return NextResponse.json(await videoView(fresh!));
}
