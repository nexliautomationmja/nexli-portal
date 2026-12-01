import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { creativeEdits } from "@/lib/creative-studio/tables";
import { loadProject, notFound, requireStudioAdmin } from "@/lib/creative-studio/access";
import { projectDetail } from "@/lib/creative-studio/service";
import { latestEdit } from "@/lib/creative-studio/edit-service";

type Ctx = { params: Promise<{ projectId: string }> };

/**
 * Your own video (the Remotion tab): show all of it with bars ("contain") or
 * crop it to fill the frame ("cover"). POST { fit }. A new version (no
 * Claude), so "Undo last change" brings the old one back.
 */
export async function POST(req: NextRequest, { params }: Ctx) {
  const access = await requireStudioAdmin();
  if (!access.ok) return access.response;
  const project = await loadProject(access.ownerId, (await params).projectId);
  if (!project) return notFound();
  if (!project.ownVideo) return NextResponse.json({ error: "Only your own videos can change how they fit." }, { status: 400 });
  const body = (await req.json().catch(() => null)) as { fit?: unknown } | null;
  if (body?.fit !== "contain" && body?.fit !== "cover") return NextResponse.json({ error: "Pick “Whole video” or “Fill the frame”." }, { status: 400 });
  const edit = await latestEdit(project.id);
  if (!edit) return NextResponse.json({ error: "Make the edit first" }, { status: 400 });
  if (edit.status === "rendering") return NextResponse.json({ error: "Wait for the render to finish." }, { status: 409 });
  const whole = body.fit === "contain";
  if (whole === (edit.props.fit === "contain")) return NextResponse.json(await projectDetail(project));

  const { fit: _was, ...rest } = edit.props;
  void _was;
  await db.insert(creativeEdits).values({
    projectId: project.id,
    version: edit.version + 1,
    style: edit.style,
    finalCutAssetId: edit.finalCutAssetId,
    props: whole ? { ...rest, fit: "contain" } : rest,
    notes: whole ? "All of your video shows now, with black bars where its shape differs from the frame." : "Your video fills the frame now, so its edges are cropped.",
    note: null,
  });
  return NextResponse.json(await projectDetail(project));
}
