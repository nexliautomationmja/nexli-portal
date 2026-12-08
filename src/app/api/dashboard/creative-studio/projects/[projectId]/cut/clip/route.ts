import { NextRequest, NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { creativeClips } from "@/lib/creative-studio/tables";
import { loadProject, notFound, requireStudioAdmin } from "@/lib/creative-studio/access";
import { loadCut } from "@/lib/creative-studio/autocut-service";
import { cutPiece } from "@/lib/creative-studio/cut-runner";

export const maxDuration = 300;

type Ctx = { params: Promise<{ projectId: string }> };

/**
 * Cut one clip (pages still open from before Dec 8 2026; the server's workers
 * cut clips now, cut-runner.ts). 202 { pending } while another request is
 * rendering the same piece: the page waits and asks again.
 */
export async function POST(req: NextRequest, { params }: Ctx) {
  const access = await requireStudioAdmin();
  if (!access.ok) return access.response;
  const project = await loadProject(access.ownerId, (await params).projectId);
  if (!project) return notFound();
  const body = (await req.json().catch(() => null)) as { cutId?: string; clipId?: string; driver?: string } | null;
  const driver = typeof body?.driver === "string" ? body.driver.slice(0, 64) : "";
  const cut = await loadCut(project.id, body?.cutId ?? "");
  if (!cut) return NextResponse.json({ error: "Cut not found" }, { status: 404 });
  const [clip] = await db
    .select()
    .from(creativeClips)
    .where(and(eq(creativeClips.id, body?.clipId ?? "00000000-0000-0000-0000-000000000000"), eq(creativeClips.projectId, project.id)))
    .limit(1);
  if (!clip) return NextResponse.json({ error: "Clip not found" }, { status: 404 });
  if (clip.status !== "done") return NextResponse.json({ error: `Clip ${clip.idx + 1} isn't rendered yet` }, { status: 409 });
  try {
    const r = await cutPiece(project, cut, clip, driver);
    if ("pending" in r) return NextResponse.json({ ok: true, pending: true, hash: r.hash }, { status: 202 });
    return NextResponse.json({ ok: true, ...r });
  } catch (err) {
    console.error("[creative-studio] cut clip failed:", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: err instanceof Error ? err.message : "Cutting the clip failed" }, { status: 500 });
  }
}
