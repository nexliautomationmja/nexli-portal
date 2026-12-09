import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { getSupabase } from "@/lib/supabase";
import { currentPartner } from "@/lib/partners/auth";
import { W9_BUCKET } from "@/lib/partners/service";
import { partners } from "@/lib/partners/tables";

const TYPES: Record<string, string> = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png", "image/heic": "heic", "image/heif": "heif" };
const MAX_BYTES = 20 * 1024 * 1024;

/**
 * The partner's W-9, straight to private storage (the "documents" bucket):
 * POST { action: "target", type, size } → a one-time upload path + token;
 * POST { action: "register", path } → saved on the partner once the file is there.
 */
export async function POST(req: NextRequest) {
  const partner = await currentPartner();
  if (!partner) return NextResponse.json({ error: "Your session ended. Sign in again." }, { status: 401 });
  const body = (await req.json().catch(() => null)) as { action?: unknown; type?: unknown; size?: unknown; path?: unknown } | null;
  const dir = `partners/${partner.id}`;

  if (body?.action === "target") {
    const ext = typeof body.type === "string" ? TYPES[body.type] : undefined;
    if (!ext) return NextResponse.json({ error: "Upload your W-9 as a PDF or a photo (JPG, PNG or HEIC)." }, { status: 400 });
    if (typeof body.size !== "number" || body.size <= 0 || body.size > MAX_BYTES) return NextResponse.json({ error: "That file is over 20 MB. Try a PDF or a smaller photo." }, { status: 400 });
    const { data, error } = await getSupabase().storage.from(W9_BUCKET).createSignedUploadUrl(`${dir}/w9-${Date.now()}.${ext}`);
    if (error || !data) {
      console.error("[partners] W-9 upload target failed:", error);
      return NextResponse.json({ error: "Couldn't start the upload. Try again." }, { status: 500 });
    }
    return NextResponse.json({ path: data.path, token: data.token });
  }

  if (body?.action === "register") {
    const path = typeof body.path === "string" ? body.path : "";
    const file = path.startsWith(`${dir}/`) ? path.slice(dir.length + 1) : "";
    if (!/^w9-\d+\.(pdf|jpg|png|heic|heif)$/.test(file)) return NextResponse.json({ error: "That upload isn't yours." }, { status: 400 });
    const { data } = await getSupabase().storage.from(W9_BUCKET).list(dir, { search: file, limit: 5 });
    if (!data?.some((f) => f.name === file)) return NextResponse.json({ error: "The file didn't arrive. Try the upload again." }, { status: 400 });
    await db.update(partners).set({ w9Path: path, w9UploadedAt: new Date(), updatedAt: new Date() }).where(eq(partners.id, partner.id));
    return NextResponse.json({ ok: true });
  }

  return NextResponse.json({ error: "Unknown action" }, { status: 400 });
}
