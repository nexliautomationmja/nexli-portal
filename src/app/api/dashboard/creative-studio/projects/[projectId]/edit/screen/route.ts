import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { creativeAssets, creativeEdits, type StoredScreen } from "@/lib/creative-studio/tables";
import { eq } from "drizzle-orm";
import { loadProject, notFound, requireStudioAdmin } from "@/lib/creative-studio/access";
import { projectDetail } from "@/lib/creative-studio/service";
import { latestEdit } from "@/lib/creative-studio/edit-service";
import { mergeScreenMeta, screenChoiceOf, screenOf, screenTrackFor } from "@/lib/creative-studio/screen-service";
import { settleScreen } from "@/lib/creative-studio/screen-edit";
import { sourceLengthOf } from "@/lib/creative-studio/own-cut";
import { SCREEN_CORNERS, SCREEN_LAYOUTS, type ScreenCorner, type ScreenLayout } from "@/remotion/screen";
import type { TranscriptWord } from "@/lib/creative-studio/tables";

type Ctx = { params: Promise<{ projectId: string }> };

/**
 * Change how your screen recording shows in the edit (no Claude; a new
 * version, so Undo brings the old one back):
 * POST { layout, when } → the screen in that layout for the whole video, or only while you write;
 * POST { index, layout } → one stretch in another layout;
 * POST { index, remove: true } → that stretch off (you full screen there);
 * POST { corner } → your bubble's corner;
 * POST { off: true } → no screen recording in this edit.
 * In a new-way edit, cards and slides that would sit under the screen come off.
 */
export async function POST(req: NextRequest, { params }: Ctx) {
  const access = await requireStudioAdmin();
  if (!access.ok) return access.response;
  const project = await loadProject(access.ownerId, (await params).projectId);
  if (!project) return notFound();
  const edit = await latestEdit(project.id);
  if (!edit) return NextResponse.json({ error: "Make the edit first" }, { status: 400 });
  if (edit.status === "rendering") return NextResponse.json({ error: "Wait for the render to finish." }, { status: 409 });
  const body = (await req.json().catch(() => null)) as { layout?: unknown; when?: unknown; index?: unknown; remove?: unknown; corner?: unknown; off?: unknown } | null;
  const current = edit.props.screen;

  let next: StoredScreen | undefined = current;
  let what = "";
  try {
    if (body?.off === true) {
      next = undefined;
      what = "No screen recording in this edit now: you're full screen the whole time.";
    } else if (typeof body?.index === "number" && current) {
      const i = body.index;
      const span = current.spans[i];
      if (!span) return NextResponse.json({ error: "That stretch isn't in the edit any more." }, { status: 400 });
      if (body.remove === true) {
        next = { ...current, spans: current.spans.filter((_, k) => k !== i) };
        what = "That stretch shows you full screen now.";
      } else if (SCREEN_LAYOUTS.includes(body.layout as ScreenLayout)) {
        next = { ...current, spans: current.spans.map((s, k) => (k === i ? { ...s, layout: body.layout as ScreenLayout } : s)) };
        what = `That stretch shows ${LAYOUT_WORDS[body.layout as ScreenLayout]} now.`;
      } else return NextResponse.json({ error: "Pick how that stretch shows." }, { status: 400 });
    } else if (SCREEN_CORNERS.includes(body?.corner as ScreenCorner) && current) {
      next = { ...current, corner: body!.corner as ScreenCorner };
      what = "Your window moved.";
      // New edits keep it there too.
      const screen = await screenOf(project.id);
      if (screen && screen.id === current.screenId) await mergeScreenMeta(screen, { corner: body!.corner as ScreenCorner });
    } else {
      const choice = screenChoiceOf(body);
      if (!choice) return NextResponse.json({ error: "Pick how your screen recording shows." }, { status: 400 });
      const screen = await screenOf(project.id);
      if (!screen) return NextResponse.json({ error: "Upload your screen recording first." }, { status: 400 });
      const [cut] = await db.select().from(creativeAssets).where(eq(creativeAssets.id, edit.finalCutAssetId)).limit(1);
      if (!cut) return NextResponse.json({ error: "Your video for this edit is missing." }, { status: 400 });
      const words = ((cut.metadata ?? {}) as { words?: TranscriptWord[] }).words ?? [];
      const built = screenTrackFor(screen, sourceLengthOf(cut, words), choice);
      next = built.track;
      what = `${choice.when === "writing" && built.track.when === "writing" ? `Your screen shows ${LAYOUT_WORDS[choice.layout]} while you write (${built.track.spans.length} stretch${built.track.spans.length === 1 ? "" : "es"}).` : `Your screen shows ${LAYOUT_WORDS[choice.layout]} for the whole video.`}${built.note}`;
    }
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "Changing the screen failed" }, { status: 400 });
  }

  // The new way: the closing call to action wins, and nothing sits under the screen.
  const settled = settleScreen(edit.props, next);
  const { screen: _was, ...rest } = edit.props;
  void _was;
  await db.insert(creativeEdits).values({
    projectId: project.id,
    version: edit.version + 1,
    style: edit.style,
    finalCutAssetId: edit.finalCutAssetId,
    props: { ...rest, ...(settled.creator ? { creator: settled.creator } : {}), ...(settled.screen ? { screen: settled.screen } : {}) },
    notes: `${what}${settled.removed ? ` ${settled.removed} graphic${settled.removed === 1 ? "" : "s"} under the screen came off.` : ""}${edit.status === "done" ? " Render again to get the new video." : ""}`,
    note: null,
  });
  return NextResponse.json(await projectDetail(project));
}

const LAYOUT_WORDS: Record<ScreenLayout, string> = {
  corner: "with you in the corner",
  side: "side by side with you",
  screen: "on its own",
};

