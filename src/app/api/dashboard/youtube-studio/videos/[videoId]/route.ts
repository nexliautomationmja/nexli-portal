import { NextRequest, NextResponse } from "next/server";
import { eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { creativeAssets, creativeProjects } from "@/lib/creative-studio/tables";
import { presenterForStudio } from "@/lib/creative-studio/presenters";
import { lambdaLimits } from "@/lib/creative-studio/remotion";
import { removePaths } from "@/lib/creative-studio/storage";
import { assetFiles } from "@/lib/creative-studio/source";
import { loadVideo, requireYoutubeAdmin, videoNotFound } from "@/lib/youtube-studio/access";
import { youtubeVideos } from "@/lib/youtube-studio/tables";
import { LENGTHS, chapterMaxSeconds, cleanOutline, isTrainingEditStyle } from "@/lib/youtube-studio/shared";
import { chaptersOf, videoView } from "@/lib/youtube-studio/view";

export const maxDuration = 60;

type Ctx = { params: Promise<{ videoId: string }> };

export async function GET(_req: NextRequest, { params }: Ctx) {
  const access = await requireYoutubeAdmin();
  if (!access.ok) return access.response;
  const video = await loadVideo(access.ownerId, (await params).videoId);
  if (!video) return videoNotFound();
  return NextResponse.json(await videoView(video));
}

/**
 * Change the video: { title?, topic?, outline? } any time before it's made;
 * { targetMinutes?, broll?, presenterId? } only before its chapters exist.
 * An edited outline is cleaned (minutes add up to the length).
 */
export async function PATCH(req: NextRequest, { params }: Ctx) {
  const access = await requireYoutubeAdmin();
  if (!access.ok) return access.response;
  const video = await loadVideo(access.ownerId, (await params).videoId);
  if (!video) return videoNotFound();
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return NextResponse.json({ error: "Nothing to change" }, { status: 400 });
  const made = (await chaptersOf(video.id)).length > 0;
  const set: Partial<typeof youtubeVideos.$inferInsert> = { updatedAt: new Date() };

  if (typeof body.title === "string" && body.title.trim()) set.title = body.title.trim().slice(0, 200);
  if (typeof body.topic === "string") set.topic = body.topic.trim().slice(0, 6000);
  // A training's edit for every part (any time: parts already edited are re-edited from the page).
  if ("editStyle" in body) {
    if (video.kind !== "training" || !isTrainingEditStyle(body.editStyle)) return NextResponse.json({ error: "Pick how the parts are edited." }, { status: 400 });
    set.editStyle = body.editStyle;
  }
  if ("targetMinutes" in body || "broll" in body || "presenterId" in body) {
    if (made) return NextResponse.json({ error: "The chapters are made, so the length, look and presenter are set." }, { status: 409 });
    if ("targetMinutes" in body) {
      const m = Number(body.targetMinutes);
      if (!(LENGTHS as readonly number[]).includes(m)) return NextResponse.json({ error: "Pick a length." }, { status: 400 });
      set.targetMinutes = m;
    }
    if ("broll" in body) set.broll = body.broll === true;
    if ("presenterId" in body) {
      const presenter = await presenterForStudio(access.ownerId, null, body.presenterId ?? null);
      if (presenter === undefined) return NextResponse.json({ error: "That presenter isn't in Nexli's studio." }, { status: 400 });
      set.presenter = presenter;
    }
  }
  if ("outline" in body) {
    if (made) return NextResponse.json({ error: "The chapters are made from this outline already." }, { status: 409 });
    const limits = await lambdaLimits();
    const outline = cleanOutline(body.outline, set.targetMinutes ?? video.targetMinutes, chapterMaxSeconds(limits.renderers));
    if (!outline || outline.chapters.length < 3) return NextResponse.json({ error: "Keep at least 3 chapters, each with a title." }, { status: 400 });
    set.outline = outline;
  } else if (set.targetMinutes && video.outline) {
    // A new length: the outline's minutes follow it.
    const limits = await lambdaLimits();
    set.outline = cleanOutline(video.outline, set.targetMinutes, chapterMaxSeconds(limits.renderers));
  }

  await db.update(youtubeVideos).set(set).where(eq(youtubeVideos.id, video.id));
  const fresh = await loadVideo(access.ownerId, video.id);
  return NextResponse.json(await videoView(fresh!));
}

/** Delete the video, its chapters (Creative Studio videos) and every file they made. */
export async function DELETE(_req: NextRequest, { params }: Ctx) {
  const access = await requireYoutubeAdmin();
  if (!access.ok) return access.response;
  const video = await loadVideo(access.ownerId, (await params).videoId);
  if (!video) return videoNotFound();
  const chapters = await chaptersOf(video.id);
  const ids = chapters.map((c) => c.id);
  if (ids.length) {
    const assets = await db
      .select({ kind: creativeAssets.kind, storagePath: creativeAssets.storagePath, metadata: creativeAssets.metadata })
      .from(creativeAssets)
      .where(inArray(creativeAssets.projectId, ids));
    await removePaths(assets.flatMap(assetFiles));
    await db.delete(creativeProjects).where(inArray(creativeProjects.id, ids));
  }
  await removePaths([video.frame?.path]);
  await db.delete(youtubeVideos).where(eq(youtubeVideos.id, video.id));
  return NextResponse.json({ ok: true });
}
