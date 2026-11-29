import { NextRequest, NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { creativeAssets } from "@/lib/creative-studio/tables";
import { claudeError } from "@/lib/creative-studio/script";
import { loadVideo, requireYoutubeAdmin, videoNotFound } from "@/lib/youtube-studio/access";
import { youtubeVideos } from "@/lib/youtube-studio/tables";
import { actOnThumb, advanceThumbs, cleanConcept, queueThumbs, thumbViews, writeConcepts, type ThumbConcept } from "@/lib/youtube-studio/thumbnails";

export const maxDuration = 120;

type Ctx = { params: Promise<{ videoId: string }> };

const conceptsOf = (thumbs: unknown): ThumbConcept[] => (((thumbs ?? {}) as { concepts?: ThumbConcept[] }).concepts ?? []).map(cleanConcept);

async function view(ownerId: string, videoId: string, concepts: ThumbConcept[]) {
  return { concepts, thumbs: await thumbViews(ownerId, videoId) };
}

export async function GET(_req: NextRequest, { params }: Ctx) {
  const access = await requireYoutubeAdmin();
  if (!access.ok) return access.response;
  const video = await loadVideo(access.ownerId, (await params).videoId);
  if (!video) return videoNotFound();
  return NextResponse.json(await view(access.ownerId, video.id, conceptsOf(video.thumbs)));
}

/**
 * POST { action: "concepts" } → Claude's three concepts · { action: "save", concepts } → his edits ·
 * { action: "make", concepts? } → one Manus thumbnail per concept · { action: "advance" } → check Manus ·
 * { action: "reply" | "allow" | "stop" | "redo", id, text?, note? } → one thumbnail.
 */
export async function POST(req: NextRequest, { params }: Ctx) {
  const access = await requireYoutubeAdmin();
  if (!access.ok) return access.response;
  const video = await loadVideo(access.ownerId, (await params).videoId);
  if (!video) return videoNotFound();
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const action = body?.action;
  let concepts = conceptsOf(video.thumbs);
  const saveConcepts = async (list: ThumbConcept[]) => {
    concepts = list.map(cleanConcept).filter((c) => c.text).slice(0, 6);
    await db.update(youtubeVideos).set({ thumbs: { concepts } as unknown as Record<string, unknown>, updatedAt: new Date() }).where(eq(youtubeVideos.id, video.id));
  };
  try {
    if (action === "concepts") await saveConcepts(await writeConcepts(video));
    else if (action === "save" && Array.isArray(body?.concepts)) await saveConcepts(body.concepts as ThumbConcept[]);
    else if (action === "make") {
      if (Array.isArray(body?.concepts)) await saveConcepts(body.concepts as ThumbConcept[]);
      if (!concepts.length) return NextResponse.json({ error: "Write the concepts first." }, { status: 400 });
      await queueThumbs(access.ownerId, video, concepts);
      await advanceThumbs(access.ownerId, video);
    } else if (action === "advance") await advanceThumbs(access.ownerId, video);
    else if (action === "reply" || action === "allow" || action === "stop" || action === "redo") {
      const id = typeof body?.id === "string" && /^[0-9a-f-]{36}$/i.test(body.id) ? body.id : "";
      const [t] = id
        ? await db.select().from(creativeAssets).where(and(eq(creativeAssets.id, id), eq(creativeAssets.ownerId, access.ownerId), eq(creativeAssets.kind, "yt_thumb"))).limit(1)
        : [];
      if (!t) return NextResponse.json({ error: "Thumbnail not found" }, { status: 404 });
      const problem = await actOnThumb(
        t,
        action === "reply" ? { type: "reply", text: String(body?.text ?? "") } : action === "redo" ? { type: "redo", note: String(body?.note ?? "") } : { type: action }
      );
      if (problem) return NextResponse.json({ error: problem }, { status: 409 });
      if (action === "redo") await advanceThumbs(access.ownerId, video);
    } else return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  } catch (err) {
    console.error(`[youtube-studio] thumbnails ${String(action)} failed:`, err instanceof Error ? err.message : err);
    return NextResponse.json({ error: claudeError(err, "The thumbnail step failed") }, { status: 502 });
  }
  return NextResponse.json(await view(access.ownerId, video.id, concepts));
}
