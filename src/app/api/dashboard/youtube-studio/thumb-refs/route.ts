import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "crypto";
import { and, eq, isNull } from "drizzle-orm";
import { db } from "@/db";
import { creativeAssets } from "@/lib/creative-studio/tables";
import { createUploadTarget, removePaths } from "@/lib/creative-studio/storage";
import { requireYoutubeAdmin } from "@/lib/youtube-studio/access";
import { thumbRefs } from "@/lib/youtube-studio/thumbnails";

export const maxDuration = 30;

const TYPES: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" };

/** His reference thumbnails (kept once, used for every video's thumbnails). */
export async function GET() {
  const access = await requireYoutubeAdmin();
  if (!access.ok) return access.response;
  return NextResponse.json({ refs: await thumbRefs(access.ownerId) });
}

/** POST { action: "sign", mime } → upload target; POST { action: "register", path, mime } → kept. */
export async function POST(req: NextRequest) {
  const access = await requireYoutubeAdmin();
  if (!access.ok) return access.response;
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const mime = typeof body?.mime === "string" ? body.mime : "";
  if (!TYPES[mime]) return NextResponse.json({ error: "Use a PNG, JPG or WebP image." }, { status: 400 });
  if (body?.action === "sign") return NextResponse.json(await createUploadTarget(`youtube/refs/${access.ownerId}/${randomUUID()}.${TYPES[mime]}`));
  if (body?.action === "register") {
    const path = typeof body.path === "string" ? body.path : "";
    if (!path.startsWith(`youtube/refs/${access.ownerId}/`) || path.includes("..")) return NextResponse.json({ error: "Invalid path" }, { status: 400 });
    await db.insert(creativeAssets).values({ ownerId: access.ownerId, kind: "yt_thumb_ref", storagePath: path, mime, source: "upload" });
    return NextResponse.json({ refs: await thumbRefs(access.ownerId) });
  }
  return NextResponse.json({ error: "Unknown action" }, { status: 400 });
}

/** DELETE ?id= → drop a reference thumbnail. */
export async function DELETE(req: NextRequest) {
  const access = await requireYoutubeAdmin();
  if (!access.ok) return access.response;
  const id = req.nextUrl.searchParams.get("id") ?? "";
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const [row] = await db
    .delete(creativeAssets)
    .where(and(eq(creativeAssets.id, id), eq(creativeAssets.ownerId, access.ownerId), eq(creativeAssets.kind, "yt_thumb_ref"), isNull(creativeAssets.projectId)))
    .returning({ storagePath: creativeAssets.storagePath });
  if (row) await removePaths([row.storagePath]);
  return NextResponse.json({ refs: await thumbRefs(access.ownerId) });
}
