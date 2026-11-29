import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "crypto";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { createUploadTarget, removePaths } from "@/lib/creative-studio/storage";
import { loadVideo, requireYoutubeAdmin, videoNotFound } from "@/lib/youtube-studio/access";
import { youtubeVideos } from "@/lib/youtube-studio/tables";
import { chaptersOf, videoView } from "@/lib/youtube-studio/view";

export const maxDuration = 30;

type Ctx = { params: Promise<{ videoId: string }> };

// Kling takes PNG or JPG frames.
const TYPES: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg" };

/**
 * The video's own frame (the presenter in her 16:9 setting), pasted on the
 * home page or the video page; copied into every chapter when they're made.
 * POST { action: "sign", mime } → one-time upload target.
 * POST { action: "register", path, mime, width?, height? } → it's the video's frame.
 */
export async function POST(req: NextRequest, { params }: Ctx) {
  const access = await requireYoutubeAdmin();
  if (!access.ok) return access.response;
  const video = await loadVideo(access.ownerId, (await params).videoId);
  if (!video) return videoNotFound();
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const mime = typeof body?.mime === "string" ? body.mime : "";
  if (!TYPES[mime]) return NextResponse.json({ error: "Use a PNG or JPG frame (Kling takes those)." }, { status: 400 });
  if ((await chaptersOf(video.id)).length > 0) {
    return NextResponse.json({ error: "The chapters are made: change a chapter's frame on its own page." }, { status: 409 });
  }

  if (body?.action === "sign") {
    return NextResponse.json(await createUploadTarget(`youtube/${video.id}/frame-${randomUUID()}.${TYPES[mime]}`));
  }
  if (body?.action === "register") {
    const path = typeof body.path === "string" ? body.path : "";
    if (!path.startsWith(`youtube/${video.id}/frame-`) || path.includes("..")) return NextResponse.json({ error: "Invalid path" }, { status: 400 });
    const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.round(v) : null);
    await db
      .update(youtubeVideos)
      .set({ frame: { path, mime, width: num(body.width), height: num(body.height) }, updatedAt: new Date() })
      .where(eq(youtubeVideos.id, video.id));
    if (video.frame?.path && video.frame.path !== path) await removePaths([video.frame.path]);
    const fresh = await loadVideo(access.ownerId, video.id);
    return NextResponse.json(await videoView(fresh!));
  }
  return NextResponse.json({ error: "Unknown action" }, { status: 400 });
}
