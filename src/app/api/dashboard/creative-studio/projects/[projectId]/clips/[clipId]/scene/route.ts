import { NextRequest, NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { creativeClips } from "@/lib/creative-studio/tables";
import { loadProject, notFound, requireStudioAdmin } from "@/lib/creative-studio/access";
import { projectDetail } from "@/lib/creative-studio/service";
import { claudeError } from "@/lib/creative-studio/script";
import { SceneMoveError, moveClipToScene } from "@/lib/creative-studio/scene-move";

// Describing a new scene for Kling takes Claude up to about a minute.
export const maxDuration = 120;

type Ctx = { params: Promise<{ projectId: string; clipId: string }> };

/**
 * POST { frameId }: make this clip in another scene, before it goes to Kling.
 * A scene the script doesn't describe yet is described by Claude first. No
 * Kling call, no credits; an approved video stays approved.
 */
export async function POST(req: NextRequest, { params }: Ctx) {
  const access = await requireStudioAdmin();
  if (!access.ok) return access.response;
  const { projectId, clipId } = await params;
  const project = await loadProject(access.ownerId, projectId);
  if (!project) return notFound();
  if (!/^[0-9a-f-]{36}$/i.test(clipId)) return NextResponse.json({ error: "Clip not found" }, { status: 404 });
  const [clip] = await db
    .select()
    .from(creativeClips)
    .where(and(eq(creativeClips.id, clipId), eq(creativeClips.projectId, project.id)))
    .limit(1);
  if (!clip) return NextResponse.json({ error: "Clip not found" }, { status: 404 });
  const body = (await req.json().catch(() => null)) as { frameId?: unknown } | null;
  if (typeof body?.frameId !== "string") return NextResponse.json({ error: "Pick a scene." }, { status: 400 });
  try {
    const { project: updated, notes } = await moveClipToScene(project, clip, body.frameId);
    return NextResponse.json({ ...(await projectDetail(updated)), sceneNotes: notes });
  } catch (err) {
    if (err instanceof SceneMoveError) return NextResponse.json({ error: err.message }, { status: 409 });
    console.error("[creative-studio] scene move failed:", err);
    return NextResponse.json({ error: claudeError(err, "Describing the scene failed. Please try again.") }, { status: 502 });
  }
}
