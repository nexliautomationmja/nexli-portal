import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { creativeEdits } from "@/lib/creative-studio/tables";
import { loadProject, notFound, requireStudioAdmin } from "@/lib/creative-studio/access";
import { projectDetail } from "@/lib/creative-studio/service";
import { latestEdit } from "@/lib/creative-studio/edit-service";
import { cardWords, clockOf, retimeComparison, type CardShowing } from "@/remotion/creator/comparison-timing";
import { captionsUnderCard } from "@/remotion/creator/plan";

type Ctx = { params: Promise<{ projectId: string }> };

/**
 * A Comparison edit's cards: when each one shows and for how long, and
 * showing one again (up to 5 copies), Dec 8 2026. POST { cards: [{ from,
 * start, end, captions? }] } (captions = "Still show captions") — `from` = the index of the card it shows in the current
 * plan; a card left out comes off. The closing button isn't timed here.
 * Saved as a new version (no Claude call), so "Undo last change" puts the old
 * times back.
 */
export async function POST(req: NextRequest, { params }: Ctx) {
  const access = await requireStudioAdmin();
  if (!access.ok) return access.response;
  const project = await loadProject(access.ownerId, (await params).projectId);
  if (!project) return notFound();
  const body = (await req.json().catch(() => null)) as { cards?: { from?: unknown; start?: unknown; end?: unknown; captions?: unknown }[] } | null;
  const edit = await latestEdit(project.id);
  if (!edit) return NextResponse.json({ error: "Pick a style first" }, { status: 400 });
  if (edit.status === "rendering") return NextResponse.json({ error: "Wait for the render to finish." }, { status: 409 });
  const creator = edit.props.creator;
  if (creator?.style !== "comparison") return NextResponse.json({ error: "Card timing is for Comparison edits." }, { status: 400 });
  if (!Array.isArray(body?.cards) || body.cards.length > 60) return NextResponse.json({ error: "Send the cards' times." }, { status: 400 });

  const showings: CardShowing[] = body.cards.map((c) => ({
    from: typeof c?.from === "number" ? Math.round(c.from) : -1,
    start: typeof c?.start === "number" ? c.start : NaN,
    end: typeof c?.end === "number" ? c.end : NaN,
    ...(typeof c?.captions === "boolean" ? { captions: c.captions } : {}),
  }));
  const r = retimeComparison(creator.comparison, showings, edit.props.durationS);
  if ("error" in r) return NextResponse.json({ error: r.error }, { status: 400 });
  const before = creator.comparison.cards.filter((k) => k.kind !== "calendar");
  const after = r.plan.cards.filter((k) => k.kind !== "calendar");
  const look = (list: typeof before) => JSON.stringify(list.map((k) => [k.start, k.end, cardWords(k), captionsUnderCard(k)]));
  if (look(before) === look(after)) {
    return NextResponse.json(await projectDetail(project));
  }
  const notes = `Card timing: ${after.map((k) => `${cardWords(k)} ${clockOf(k.start)}–${clockOf(k.end)}${captionsUnderCard(k) ? "" : " (no captions under it)"}`).join(", ") || "no cards"}.`;
  await db.insert(creativeEdits).values({
    projectId: project.id,
    version: edit.version + 1,
    style: edit.style,
    finalCutAssetId: edit.finalCutAssetId,
    props: { ...edit.props, creator: { style: "comparison", comparison: r.plan } },
    notes: notes.slice(0, 2000),
    note: null,
  });
  return NextResponse.json(await projectDetail(project));
}
