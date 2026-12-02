import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { creativeEdits } from "@/lib/creative-studio/tables";
import { loadProject, notFound, requireStudioAdmin } from "@/lib/creative-studio/access";
import { projectDetail } from "@/lib/creative-studio/service";
import { latestEdit } from "@/lib/creative-studio/edit-service";
import { parseRemoveTarget, removedLabel, removeElement } from "@/lib/creative-studio/edit-text";

type Ctx = { params: Promise<{ projectId: string }> };

/**
 * Take one element off the edit (🗑 in the "On screen" list): the title,
 * qualifier, CTA, a sticker, a card or its second line, a ladder pill or tag,
 * or a zoom. POST { target }. Saved as a new version (no Claude call), so
 * "Undo last change" brings it back.
 */
export async function POST(req: NextRequest, { params }: Ctx) {
  const access = await requireStudioAdmin();
  if (!access.ok) return access.response;
  const project = await loadProject(access.ownerId, (await params).projectId);
  if (!project) return notFound();
  const body = (await req.json().catch(() => null)) as { target?: unknown } | null;
  const target = parseRemoveTarget(body?.target);
  if (!target) return NextResponse.json({ error: "Unknown element to take off" }, { status: 400 });
  const edit = await latestEdit(project.id);
  if (!edit) return NextResponse.json({ error: "Pick a style first" }, { status: 400 });
  if (edit.status === "rendering") return NextResponse.json({ error: "Wait for the render to finish." }, { status: 409 });
  const overlays = removeElement(edit.props.overlays, target);
  if (!overlays) return NextResponse.json({ error: "That isn't in this edit anymore" }, { status: 409 });

  await db.insert(creativeEdits).values({
    projectId: project.id,
    version: edit.version + 1,
    style: edit.style,
    finalCutAssetId: edit.finalCutAssetId,
    props: { ...edit.props, overlays },
    notes: `Took ${removedLabel(edit.props.overlays, target)} off.${edit.status === "done" ? " Render again to get the new video." : ""}`,
    note: null,
  });
  return NextResponse.json(await projectDetail(project));
}
