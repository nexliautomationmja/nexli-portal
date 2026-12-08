import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { creativeCuts } from "@/lib/creative-studio/tables";
import { loadProject, notFound, requireStudioAdmin } from "@/lib/creative-studio/access";
import { projectDetail } from "@/lib/creative-studio/service";
import { loadCut } from "@/lib/creative-studio/autocut-service";
import { assembleCut } from "@/lib/creative-studio/cut-runner";

export const maxDuration = 300;

type Ctx = { params: Promise<{ projectId: string }> };

/** Join every clip's piece into the rough cut (pages still open from before Dec 8 2026; the server's workers join cuts now). */
export async function POST(req: NextRequest, { params }: Ctx) {
  const access = await requireStudioAdmin();
  if (!access.ok) return access.response;
  const project = await loadProject(access.ownerId, (await params).projectId);
  if (!project) return notFound();
  const body = (await req.json().catch(() => null)) as { cutId?: string } | null;
  const cut = await loadCut(project.id, body?.cutId ?? "");
  if (!cut) return NextResponse.json({ error: "Cut not found" }, { status: 404 });
  try {
    const r = await assembleCut(project, cut);
    if (r) return NextResponse.json({ error: "Some clips aren't cut yet", missing: r.missing }, { status: 409 });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Joining the cut failed";
    console.error("[creative-studio] assemble failed:", message);
    await db.update(creativeCuts).set({ status: "failed", error: message.slice(0, 500) }).where(eq(creativeCuts.id, cut.id));
    return NextResponse.json({ error: message }, { status: 500 });
  }
  return NextResponse.json(await projectDetail(project));
}
