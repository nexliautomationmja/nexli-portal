import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "crypto";
import { requireStudioAdmin } from "@/lib/creative-studio/access";
import { avatarPhotos, avatarView, loadAvatar } from "@/lib/creative-studio/avatar";
import { saveSeatUpload, startSeatPhoto } from "@/lib/creative-studio/avatar-seat";
import { AVATAR_MAX_PHOTOS } from "@/lib/creative-studio/avatar-shared";
import { manusConfigured } from "@/lib/creative-studio/manus";
import { createUploadTarget, FRAME_MIME_TYPES } from "@/lib/creative-studio/storage";

export const maxDuration = 120;

type Ctx = { params: Promise<{ avatarId: string }> };

const EXT: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" };

/**
 * The avatar's seated photo (avatar-seat.ts), before or after lock-in:
 * POST { action: "generate" } → Manus makes it (checked by GET …/photos, like its angles);
 * POST { action: "sign", mime } → an upload target; POST { action: "register", path } → that upload is the seated photo.
 */
export async function POST(req: NextRequest, { params }: Ctx) {
  const access = await requireStudioAdmin();
  if (!access.ok) return access.response;
  const row = await loadAvatar(access.ownerId, (await params).avatarId);
  if (!row) return NextResponse.json({ error: "Avatar not found" }, { status: 404 });
  const body = (await req.json().catch(() => null)) as { action?: unknown; mime?: unknown; path?: unknown } | null;
  const view = async () => NextResponse.json({ avatar: await avatarView(access.ownerId, (await loadAvatar(access.ownerId, row.id))!) });
  const full = async () => (await avatarPhotos(access.ownerId, row.id)).length >= AVATAR_MAX_PHOTOS;

  if (body?.action === "generate") {
    if (!manusConfigured()) return NextResponse.json({ error: "Manus isn't set up (MANUS_API_KEY is missing in Vercel)." }, { status: 400 });
    // Manus is already on it (a seated photo or more angles): show where it's at.
    if (row.photoTask && row.photoTask.status !== "failed") return view();
    if (await full()) return NextResponse.json({ error: `${row.name || "The avatar"} already has ${AVATAR_MAX_PHOTOS} photos.` }, { status: 409 });
    try {
      await startSeatPhoto(row);
    } catch (err) {
      console.error("[creative-studio] seated photo task failed:", err);
      return NextResponse.json({ error: err instanceof Error ? err.message.slice(0, 300) : "Manus couldn't start." }, { status: 502 });
    }
    return view();
  }

  if (body?.action === "sign") {
    const mime = typeof body.mime === "string" ? body.mime : "";
    if (!FRAME_MIME_TYPES.includes(mime)) return NextResponse.json({ error: "Upload a PNG, JPEG or WebP photo." }, { status: 400 });
    return NextResponse.json(await createUploadTarget(`references/${access.ownerId}/${randomUUID()}.${EXT[mime]}`));
  }

  if (body?.action === "register") {
    const path = typeof body.path === "string" ? body.path : "";
    if (!path.startsWith(`references/${access.ownerId}/`) || path.includes("..")) return NextResponse.json({ error: "Upload not found" }, { status: 400 });
    if (await full()) return NextResponse.json({ error: `${row.name || "The avatar"} already has ${AVATAR_MAX_PHOTOS} photos.` }, { status: 409 });
    try {
      await saveSeatUpload(row, path);
    } catch (err) {
      console.error("[creative-studio] seated photo upload failed:", err);
      return NextResponse.json({ error: err instanceof Error ? err.message.slice(0, 300) : "That photo couldn't be read." }, { status: 400 });
    }
    return view();
  }

  return NextResponse.json({ error: "Unknown action" }, { status: 400 });
}
