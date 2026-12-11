import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { creativeEdits } from "@/lib/creative-studio/tables";
import { loadProject, notFound, requireStudioAdmin } from "@/lib/creative-studio/access";
import { projectDetail } from "@/lib/creative-studio/service";
import { latestEdit } from "@/lib/creative-studio/edit-service";
import { settleScreen } from "@/lib/creative-studio/screen-edit";
import { applyGraphicEdits, type GraphicEdit, type GraphicList } from "@/remotion/creator/graphic-edit";

type Ctx = { params: Promise<{ projectId: string }> };

const LISTS: GraphicList[] = ["cards", "slides", "pill"];

/**
 * A new-way edit's cards and slides changed by hand (✎ Edit cards, Dec 11
 * 2026): what each one says, when it shows and for how long, or taking it
 * off. POST { items: [{ list, from, g, start?, end? }] } — `from` = its index
 * in the current plan's list, `g` = it with the words edited; one left out
 * comes off. Saved as a new version (no Claude call), so "Undo last change"
 * puts it back.
 */
export async function POST(req: NextRequest, { params }: Ctx) {
  const access = await requireStudioAdmin();
  if (!access.ok) return access.response;
  const project = await loadProject(access.ownerId, (await params).projectId);
  if (!project) return notFound();
  const body = (await req.json().catch(() => null)) as { items?: unknown } | null;
  const edit = await latestEdit(project.id);
  if (!edit) return NextResponse.json({ error: "Pick a style first" }, { status: 400 });
  if (edit.status === "rendering") return NextResponse.json({ error: "Wait for the render to finish." }, { status: 409 });
  const creator = edit.props.creator;
  if (!creator) return NextResponse.json({ error: "Editing cards by hand is for the new way's edits." }, { status: 400 });
  if (!Array.isArray(body?.items) || body.items.length > 120) return NextResponse.json({ error: "Send the cards." }, { status: 400 });

  const items: GraphicEdit[] = body.items.flatMap((x: unknown) => {
    const o = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
    const list = LISTS.find((l) => l === o.list);
    if (!list || typeof o.from !== "number" || !Number.isInteger(o.from)) return [];
    return [
      {
        list,
        from: o.from,
        g: o.g,
        ...(typeof o.start === "number" ? { start: o.start } : {}),
        ...(typeof o.end === "number" ? { end: o.end } : {}),
      },
    ];
  });
  const r = applyGraphicEdits(creator, items, edit.props.words, edit.props.durationS);
  if ("error" in r) return NextResponse.json({ error: r.error }, { status: 400 });
  // Nothing said, timed or taken off differently: no new version.
  if (!r.changes.length) return NextResponse.json(await projectDetail(project));

  // A card moved under your own video's screen recording would be taken off there: say so instead.
  const under = (plan: typeof creator) => settleScreen({ creator: plan, cut: edit.props.cut, durationS: edit.props.durationS }, edit.props.screen).removed;
  if (under(r.plan) > under(creator)) {
    return NextResponse.json({ error: "A card would sit under the screen recording there. Pick a time when you're full screen." }, { status: 400 });
  }

  const notes = `Changed by hand: ${r.changes.join("; ") || "the cards"}.${edit.status === "done" ? " Render again to get the new video." : ""}`;
  await db.insert(creativeEdits).values({
    projectId: project.id,
    version: edit.version + 1,
    style: edit.style,
    finalCutAssetId: edit.finalCutAssetId,
    props: { ...edit.props, creator: r.plan },
    notes: notes.slice(0, 2000),
    note: null,
  });
  return NextResponse.json(await projectDetail(project));
}
