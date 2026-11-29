import { NextRequest, NextResponse } from "next/server";
import { loadVideo, requireYoutubeAdmin, videoNotFound } from "@/lib/youtube-studio/access";
import { chapterSummary } from "@/lib/youtube-studio/chapters";

export const maxDuration = 30;

type Ctx = { params: Promise<{ videoId: string }> };

/** Where each chapter is (the board polls this every few seconds). */
export async function GET(_req: NextRequest, { params }: Ctx) {
  const access = await requireYoutubeAdmin();
  if (!access.ok) return access.response;
  const video = await loadVideo(access.ownerId, (await params).videoId);
  if (!video) return videoNotFound();
  return NextResponse.json({ chapters: await chapterSummary(video) });
}
