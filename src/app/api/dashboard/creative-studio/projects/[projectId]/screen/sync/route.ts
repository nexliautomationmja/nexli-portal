import { NextResponse } from "next/server";
import { loadProject, notFound, requireStudioAdmin } from "@/lib/creative-studio/access";
import { projectDetail } from "@/lib/creative-studio/service";
import { finalCutFor } from "@/lib/creative-studio/edit-service";
import { screenOf, syncByVoice } from "@/lib/creative-studio/screen-service";

export const maxDuration = 300;

type Ctx = { params: Promise<{ projectId: string }> };

/**
 * Line your screen recording up with your camera video by what you said in
 * both (Scribe hears each; the words vote). POST → the page; when it can't
 * tell (no sound in the screen recording), the page asks you to line it up
 * by hand (PATCH screen { offsetS }).
 */
export async function POST(_req: Request, { params }: Ctx) {
  const access = await requireStudioAdmin();
  if (!access.ok) return access.response;
  const project = await loadProject(access.ownerId, (await params).projectId);
  if (!project) return notFound();
  const [screen, finalCut] = await Promise.all([screenOf(project.id), finalCutFor(project.id)]);
  if (!screen) return NextResponse.json({ error: "Upload your screen recording first." }, { status: 400 });
  if (!finalCut) return NextResponse.json({ error: "Upload your video first." }, { status: 400 });
  try {
    await syncByVoice(screen, finalCut);
  } catch (err) {
    console.error("[creative-studio] lining up the screen recording failed:", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: err instanceof Error ? `Lining it up failed: ${err.message}` : "Lining it up failed" }, { status: 500 });
  }
  return NextResponse.json(await projectDetail(project));
}
