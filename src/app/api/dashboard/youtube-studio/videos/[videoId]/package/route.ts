import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { claudeError } from "@/lib/creative-studio/script";
import { loadVideo, requireYoutubeAdmin, videoNotFound } from "@/lib/youtube-studio/access";
import { youtubeVideos } from "@/lib/youtube-studio/tables";
import { chapterMaterials, chapterStarts } from "@/lib/youtube-studio/package-data";
import { assembleDescription, fitTags, writePackage, type YoutubePackage } from "@/lib/youtube-studio/package";
import type { StitchState } from "@/lib/youtube-studio/stitch";
import { videoView } from "@/lib/youtube-studio/view";

export const maxDuration = 120;

type Ctx = { params: Promise<{ videoId: string }> };

/**
 * The YouTube upload details.
 * POST { action: "write", bookingUrl? } → Claude writes titles, intro, chapter labels, tags; code builds the description.
 * POST { action: "save", title?, description?, tags?, bookingUrl?, rebuild? } → keep his edits
 *   (rebuild = the description made again from the parts, e.g. after a new booking link or a new join).
 */
export async function POST(req: NextRequest, { params }: Ctx) {
  const access = await requireYoutubeAdmin();
  if (!access.ok) return access.response;
  const video = await loadVideo(access.ownerId, (await params).videoId);
  if (!video) return videoNotFound();
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const prev = video.package as unknown as YoutubePackage | null;
  const booking = typeof body?.bookingUrl === "string" ? body.bookingUrl.trim().slice(0, 300) : prev?.bookingUrl ?? "";
  const mats = await chapterMaterials(video);
  if (mats.length === 0) return NextResponse.json({ error: "Make the chapters first." }, { status: 400 });
  if (mats.some((m) => !m.plate)) return NextResponse.json({ error: "Approve every chapter's cut first: the chapter timestamps come from them." }, { status: 409 });
  const { starts, final } = chapterStarts(mats, video.stitch as StitchState | null);

  let next: YoutubePackage;
  if (body?.action === "write") {
    try {
      next = await writePackage(video, mats, starts, final, booking);
    } catch (err) {
      console.error("[youtube-studio] package failed:", err instanceof Error ? err.message : err);
      return NextResponse.json({ error: claudeError(err, "Writing the YouTube details failed. Try again.") }, { status: 502 });
    }
  } else if (body?.action === "save" && prev) {
    next = {
      ...prev,
      title: typeof body.title === "string" && body.title.trim() ? body.title.trim().slice(0, 100) : prev.title,
      tags: Array.isArray(body.tags) ? fitTags(body.tags.map(String)) : prev.tags,
      bookingUrl: booking,
      at: new Date().toISOString(),
    };
    next.description =
      body.rebuild === true
        ? assembleDescription({ ...next, final }, mats, starts)
        : typeof body.description === "string"
          ? body.description.slice(0, 5000)
          : prev.description;
    if (body.rebuild === true) next.final = final;
  } else {
    return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  }
  await db.update(youtubeVideos).set({ package: next as unknown as Record<string, unknown>, updatedAt: new Date() }).where(eq(youtubeVideos.id, video.id));
  const fresh = await loadVideo(access.ownerId, video.id);
  return NextResponse.json(await videoView(fresh!));
}
