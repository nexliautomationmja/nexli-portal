import { NextRequest, NextResponse } from "next/server";
import { carryDecor } from "@/lib/creative-studio/edit-text";
import { db } from "@/db";
import { creativeEdits } from "@/lib/creative-studio/tables";
import { loadProject, notFound, requireStudioAdmin } from "@/lib/creative-studio/access";
import { projectDetail } from "@/lib/creative-studio/service";
import { claudeError } from "@/lib/creative-studio/script";
import { captionsAsked, reviseLayout } from "@/lib/creative-studio/edit";
import { reviseCreatorPlan, withDisplay } from "@/lib/creative-studio/creator-edit";
import { isCreatorStyle } from "@/lib/creative-studio/edit-styles";
import { applySwaps } from "@/lib/creative-studio/words";
import { captionWords, editContext, finalCutFor, latestEdit } from "@/lib/creative-studio/edit-service";
import { firmBrief, studioById } from "@/lib/creative-studio/studios";
import { clearOfCta, ctaStartOf, onscreenOf } from "@/lib/creative-studio/avatar-broll-plan";
import { boardOnCut, settleScreen } from "@/lib/creative-studio/screen-edit";
import { trainingPartOf } from "@/lib/youtube-studio/training-part";
import { trainingCreatorNote } from "@/lib/youtube-studio/shared";

// A long VSL is planned in ad-sized parts, eight at a time (a cut-off part is asked once more).
export const maxDuration = 800;

type Ctx = { params: Promise<{ projectId: string }> };

/**
 * Change the edit in plain words ("shorter title", "qualifier at 0:03", "zoom in
 * when she says $15,000", "the caption should say CALENDAR"). A change the
 * style has no slot for moves the edit to the custom ("your way") composition.
 * A new-way edit (cinematic / keynote) gets its plan changed instead, and
 * stays in its style.
 */
export async function POST(req: NextRequest, { params }: Ctx) {
  const access = await requireStudioAdmin();
  if (!access.ok) return access.response;
  const project = await loadProject(access.ownerId, (await params).projectId);
  if (!project) return notFound();
  const body = (await req.json().catch(() => null)) as { note?: unknown } | null;
  const note = typeof body?.note === "string" ? body.note.trim().slice(0, 2000) : "";
  if (!note) return NextResponse.json({ error: "Say what to change" }, { status: 400 });
  const edit = await latestEdit(project.id);
  if (!edit) return NextResponse.json({ error: "Pick a style first" }, { status: 400 });
  if (edit.status === "rendering") return NextResponse.json({ error: "Wait for the render to finish." }, { status: 409 });
  const finalCut = await finalCutFor(project.id, edit.finalCutAssetId);
  if (!finalCut) return NextResponse.json({ error: "The final cut for this edit is missing" }, { status: 400 });

  try {
    // Your own video has no script lines (and may have no talking), so there's nothing to hear again.
    const { lines } = project.ownVideo ? { lines: [] } : await captionWords(project, finalCut);
    const firm = firmBrief(await studioById(access.ownerId, project.studioId));
    // Your screen recording beside you: the planners keep graphics clear of it.
    const board = boardOnCut(edit.props.screen, edit.props.cut, edit.props.durationS);

    // The new way: the plan changes, the style stays.
    if (isCreatorStyle(edit.style) && edit.props.creator) {
      const scriptLines = lines.map((l) => ({ line: l.line, start: l.start, end: l.end }));
      // A free training's part: where it sits (what you ask for in your words still wins).
      const part = await trainingPartOf(project);
      const result = await reviseCreatorPlan(
        {
          style: edit.style,
          durationS: edit.props.durationS,
          words: edit.props.words,
          lines: scriptLines,
          direction: [project.brief?.direction ?? "", part ? trainingCreatorNote(part.index, part.count, part.title) : ""].filter(Boolean).join("\n\n"),
          firm,
          format: edit.props.format,
          ...(edit.props.media?.cues.length ? { onscreen: onscreenOf(edit.props.media) } : {}),
          ...(board.length ? { board } : {}),
          ...(edit.props.instruction ? { instruction: edit.props.instruction } : {}),
        },
        edit.props.creator,
        edit.props.overlays.title?.text ?? null,
        note
      );
      let words = edit.props.words;
      let fixed = "";
      if (result.swaps.length) {
        const swapped = applySwaps(words, result.swaps);
        // A fixed word reads the way the script writes it when the script has it.
        words = withDisplay(swapped.words, scriptLines.map((l) => l.line));
        fixed = swapped.applied
          ? ` Caption fix: ${result.swaps.map((s) => `${s.find} → ${s.replace}`).join(", ")}.`
          : ` I couldn't find "${result.swaps[0].find}" in the captions.`;
      }
      const before = edit.props.overlays.title;
      const asked = captionsAsked(note);
      // The screen recording gives way to a moved call to action; nothing sits under it.
      const settled = settleScreen({ creator: result.plan, cut: edit.props.cut, durationS: edit.props.durationS }, edit.props.screen);
      await db.insert(creativeEdits).values({
        projectId: project.id,
        version: edit.version + 1,
        style: edit.style,
        finalCutAssetId: edit.finalCutAssetId,
        props: {
          ...edit.props,
          words,
          overlays: {
            ...edit.props.overlays,
            title: result.title
              ? before && before.text === result.title
                ? before
                : { text: result.title, start: 0, end: Math.round(edit.props.durationS * 100) / 100, ...(before?.colors ? { colors: before.colors } : {}) }
              : null,
            ...(asked === null ? {} : { captions: asked }),
          },
          creator: settled.creator ?? result.plan,
          ...(settled.screen ? { screen: settled.screen } : {}),
          // An AI avatar popping up under the (moved) call to action comes off.
          ...(edit.props.media ? { media: clearOfCta(edit.props.media, ctaStartOf(result.plan)) } : {}),
        },
        notes: `${result.notes}${fixed}`.trim() || null,
        note,
      });
      return NextResponse.json(await projectDetail(project));
    }

    const ctx = {
      ...editContext(project, edit.style, edit.props.durationS, edit.props.words, lines, edit.props.pip, edit.props.media),
      instruction: edit.props.instruction,
      firm,
      ...(board.length ? { board } : {}),
    };
    const result = await reviseLayout(ctx, edit.props.overlays, note);
    let words = edit.props.words;
    let fixed = "";
    if (result.swaps.length) {
      const swapped = applySwaps(words, result.swaps);
      words = swapped.words;
      fixed = swapped.applied
        ? ` Caption fix: ${result.swaps.map((s) => `${s.find} → ${s.replace}`).join(", ")}.`
        : ` I couldn't find "${result.swaps[0].find}" in the captions.`;
    }
    await db.insert(creativeEdits).values({
      projectId: project.id,
      version: edit.version + 1,
      style: result.style,
      finalCutAssetId: edit.finalCutAssetId,
      // Hand-placed spots, sizes, colours and icons stay put through a written change.
      props: {
        ...edit.props,
        words,
        overlays: {
          // Hand-picked colours and icons stay on their elements (Claude never returns them).
          ...carryDecor(edit.props.overlays, result.overlays, true),
          ...(edit.props.overlays.layout ? { layout: edit.props.overlays.layout } : {}),
          ...(edit.props.overlays.captionStyle ? { captionStyle: edit.props.overlays.captionStyle } : {}),
          ...(edit.props.overlays.sizes ? { sizes: edit.props.overlays.sizes } : {}),
        },
      },
      notes: `${result.notes}${fixed}`.trim() || null,
      note,
    });
    return NextResponse.json(await projectDetail(project));
  } catch (err) {
    console.error("[creative-studio] edit revise failed:", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: claudeError(err, "Changing the edit failed") }, { status: 500 });
  }
}
