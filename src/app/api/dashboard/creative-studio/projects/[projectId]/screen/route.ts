import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "crypto";
import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { creativeAssets } from "@/lib/creative-studio/tables";
import { loadProject, notFound, requireStudioAdmin } from "@/lib/creative-studio/access";
import { projectDetail } from "@/lib/creative-studio/service";
import { createUploadTarget, removePaths } from "@/lib/creative-studio/storage";
import { mergeScreenMeta, SCREEN_KIND, screenOf, type ScreenMeta } from "@/lib/creative-studio/screen-service";
import { SCREEN_CORNERS, type ScreenCorner } from "@/remotion/screen";

type Ctx = { params: Promise<{ projectId: string }> };

const VIDEO_TYPES: Record<string, string> = { "video/mp4": "mp4", "video/quicktime": "mov" };

/**
 * Your own video's screen recording (the Remotion tab, Dec 7 2026): the
 * tablet or computer screen you recorded while you talked.
 * POST { action: "sign", mime } → one-time upload target (browser → storage).
 * POST { action: "register", path, mime, filename, width, height, durationS, sizeBytes } → saved (replacing any before it).
 * PATCH { offsetS } → lined up by hand · { me: { x, y } } → where your face is · { corner } → your bubble's corner.
 * DELETE → removed (with its file).
 */
export async function POST(req: NextRequest, { params }: Ctx) {
  const access = await requireStudioAdmin();
  if (!access.ok) return access.response;
  const project = await loadProject(access.ownerId, (await params).projectId);
  if (!project) return notFound();
  if (!project.ownVideo) return NextResponse.json({ error: "A screen recording goes with your own video (the Remotion tab)." }, { status: 400 });
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const mime = typeof body?.mime === "string" ? body.mime : "";
  if (!VIDEO_TYPES[mime]) return NextResponse.json({ error: "Upload an MP4 or MOV file" }, { status: 400 });

  if (body?.action === "sign") {
    return NextResponse.json(await createUploadTarget(`${project.id}/screen/${randomUUID()}.${VIDEO_TYPES[mime]}`));
  }
  if (body?.action === "register") {
    const path = typeof body.path === "string" ? body.path : "";
    if (!path.startsWith(`${project.id}/screen/`)) return NextResponse.json({ error: "Invalid path" }, { status: 400 });
    const px = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 16 && v <= 16_384 ? Math.round(v) : null);
    const width = px(body.width);
    const height = px(body.height);
    const durationS = typeof body.durationS === "number" && Number.isFinite(body.durationS) && body.durationS > 0.5 && body.durationS < 4 * 3600 ? body.durationS : null;
    if (!width || !height || !durationS) {
      await removePaths([path]);
      return NextResponse.json({ error: "Your browser couldn't read that video's size and length. Export it as an MP4 and try again." }, { status: 400 });
    }
    const sizeBytes = typeof body.sizeBytes === "number" && Number.isFinite(body.sizeBytes) && body.sizeBytes > 0 ? Math.round(body.sizeBytes) : undefined;
    // One screen recording per video: a new one replaces the old (its file too).
    const old = await db
      .select({ id: creativeAssets.id, storagePath: creativeAssets.storagePath })
      .from(creativeAssets)
      .where(and(eq(creativeAssets.projectId, project.id), eq(creativeAssets.kind, SCREEN_KIND)));
    const meta: ScreenMeta = { filename: typeof body.filename === "string" ? body.filename.slice(0, 200) : "screen recording", ...(sizeBytes ? { sizeBytes } : {}) };
    await db.insert(creativeAssets).values({
      projectId: project.id,
      kind: SCREEN_KIND,
      storagePath: path,
      mime,
      source: "upload",
      width,
      height,
      durationMs: Math.round(durationS * 1000),
      metadata: meta as Record<string, unknown>,
    });
    if (old.length) {
      await db.delete(creativeAssets).where(inArray(creativeAssets.id, old.map((o) => o.id)));
      await removePaths(old.map((o) => o.storagePath));
    }
    return NextResponse.json(await projectDetail(project));
  }
  return NextResponse.json({ error: "Unknown action" }, { status: 400 });
}

export async function PATCH(req: NextRequest, { params }: Ctx) {
  const access = await requireStudioAdmin();
  if (!access.ok) return access.response;
  const project = await loadProject(access.ownerId, (await params).projectId);
  if (!project) return notFound();
  const screen = await screenOf(project.id);
  if (!screen) return NextResponse.json({ error: "Upload your screen recording first." }, { status: 400 });
  const body = (await req.json().catch(() => null)) as { offsetS?: unknown; me?: unknown; corner?: unknown } | null;
  const patch: Partial<ScreenMeta> = {};
  if (typeof body?.offsetS === "number" && Number.isFinite(body.offsetS) && Math.abs(body.offsetS) < 4 * 3600) {
    patch.sync = { offsetS: Math.round(body.offsetS * 1000) / 1000, by: "hand", at: new Date().toISOString() };
    patch.syncNote = null;
  }
  if (body?.me && typeof body.me === "object") {
    const m = body.me as { x?: unknown; y?: unknown };
    const frac = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.round(Math.min(1, Math.max(0, v)) * 1000) / 1000 : null);
    const x = frac(m.x);
    const y = frac(m.y);
    if (x !== null && y !== null) patch.me = { x, y };
  }
  if (SCREEN_CORNERS.includes(body?.corner as ScreenCorner)) patch.corner = body!.corner as ScreenCorner;
  if (!Object.keys(patch).length) return NextResponse.json({ error: "Nothing to change" }, { status: 400 });
  await mergeScreenMeta(screen, patch);
  return NextResponse.json(await projectDetail(project));
}

export async function DELETE(_req: NextRequest, { params }: Ctx) {
  const access = await requireStudioAdmin();
  if (!access.ok) return access.response;
  const project = await loadProject(access.ownerId, (await params).projectId);
  if (!project) return notFound();
  const rows = await db
    .select({ id: creativeAssets.id, storagePath: creativeAssets.storagePath })
    .from(creativeAssets)
    .where(and(eq(creativeAssets.projectId, project.id), eq(creativeAssets.kind, SCREEN_KIND)));
  if (rows.length) {
    await db.delete(creativeAssets).where(and(eq(creativeAssets.projectId, project.id), eq(creativeAssets.kind, SCREEN_KIND)));
    await removePaths(rows.map((r) => r.storagePath));
  }
  return NextResponse.json(await projectDetail(project));
}
