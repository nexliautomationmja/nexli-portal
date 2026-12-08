import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { creativeEdits } from "@/lib/creative-studio/tables";
import { loadProject, notFound, requireStudioAdmin } from "@/lib/creative-studio/access";
import { projectDetail } from "@/lib/creative-studio/service";
import { latestEdit } from "@/lib/creative-studio/edit-service";
import type { Anchor, EditLayout, LadderRung, MediaLayout, MovableSlot, PipSize } from "@/remotion/types";
import { cleanBox } from "@/remotion/media-box";
import { cardSizeOf, type CinematicCard } from "@/remotion/creator/plan";

type Ctx = { params: Promise<{ projectId: string }> };

/** A new-way card in a few words, for the version's note. */
function cardName(k: CinematicCard): string {
  if (k.kind === "big" || k.kind === "check") return k.text;
  if (k.kind === "counter") {
    const last = k.steps[k.steps.length - 1];
    return last ? `${k.prefix ?? ""}${last.value.toLocaleString("en-US")}` : "counter";
  }
  if (k.kind === "people") return k.title;
  return k.button;
}

const SLOTS: MovableSlot[] = ["title", "qualifier", "cta", "captions", "stickers", "cards", "pip"];
const PIP_SIZES: PipSize[] = ["s", "m", "l"];
const MEDIA_LAYOUTS: MediaLayout[] = ["window", "full", "split", "corner"];
const LAYOUT_NAME: Record<MediaLayout, string> = { window: "in a 9:16 window", full: "full screen", split: "split screen", corner: "you in the corner" };
const r4 = (n: number) => Math.round(n * 10_000) / 10_000;

/**
 * Save where things sit on screen, placed by tapping on the preview.
 * POST { layout: { title: { x, y }, captions: … } } — fractions of the frame,
 * a missing slot = the style's default spot. A reaction video's corner
 * video also takes { pip: { size, captions } }; clips on screen take
 * { media: [{ index, layout, box?, fit? }] } (how that cue shows; a 9:16
 * window also takes where it sits and how big, and fill or fit). Ladder pills and tags take
 * { rungs: [{ pillAt, tagAt }] } in rung order (null = back over the person). The captions'
 * size can come along: { captionScale } (1 = the style's size), and the cards'
 * too: { cardScale } (overlays.sizes.cards, what ✎ sizes in the old way). A new-way
 * (Cinematic, Mix) edit's cards each take { cards: [{ spot, size }] } in card order
 * (null = back where the style puts it, and its usual size). Saved as a new
 * version (no Claude call), so "Undo last change" puts the old spots back.
 */
export async function POST(req: NextRequest, { params }: Ctx) {
  const access = await requireStudioAdmin();
  if (!access.ok) return access.response;
  const project = await loadProject(access.ownerId, (await params).projectId);
  if (!project) return notFound();
  const body = (await req.json().catch(() => null)) as {
    layout?: Record<string, unknown>;
    pip?: { size?: unknown; captions?: unknown };
    media?: { index?: unknown; layout?: unknown; box?: unknown; fit?: unknown }[];
    rungs?: { pillAt?: unknown; tagAt?: unknown }[];
    captionScale?: unknown;
    cardScale?: unknown;
    cards?: { spot?: unknown; size?: unknown }[];
  } | null;
  const edit = await latestEdit(project.id);
  if (!edit) return NextResponse.json({ error: "Pick a style first" }, { status: 400 });
  if (edit.status === "rendering") return NextResponse.json({ error: "Wait for the render to finish." }, { status: 409 });

  const layout: EditLayout = {};
  for (const slot of SLOTS) {
    const v = body?.layout?.[slot] as { x?: unknown; y?: unknown } | undefined;
    if (!v || typeof v.x !== "number" || typeof v.y !== "number" || !Number.isFinite(v.x) || !Number.isFinite(v.y)) continue;
    layout[slot] = { x: r4(Math.min(1, Math.max(0, v.x))), y: r4(Math.min(1, Math.max(0, v.y))) };
  }
  const moved: string[] = SLOTS.filter((s) => JSON.stringify(layout[s]) !== JSON.stringify(edit.props.overlays.layout?.[s]));
  // Ladder pills and tags, each placed on its own.
  const anchor = (v: unknown): Anchor | undefined => {
    const a = v as { x?: unknown; y?: unknown } | null;
    if (!a || typeof a.x !== "number" || typeof a.y !== "number" || !Number.isFinite(a.x) || !Number.isFinite(a.y)) return undefined;
    return { x: r4(Math.min(1, Math.max(0, a.x))), y: r4(Math.min(1, Math.max(0, a.y))) };
  };
  let rungs = edit.props.overlays.rungs;
  if (Array.isArray(body?.rungs) && body.rungs.length === rungs.length) {
    rungs = rungs.map((r, i) => {
      const next: LadderRung = { ...r };
      delete next.pillAt;
      delete next.tagAt;
      const pillAt = anchor(body.rungs![i]?.pillAt);
      const tagAt = anchor(body.rungs![i]?.tagAt);
      if (pillAt) next.pillAt = pillAt;
      if (tagAt) next.tagAt = tagAt;
      const where = r.position.toLowerCase();
      if (JSON.stringify(pillAt) !== JSON.stringify(r.pillAt)) moved.push(`${where} pill`);
      if (JSON.stringify(tagAt) !== JSON.stringify(r.tagAt)) moved.push(`${where} tag`);
      return next;
    });
  }
  // The corner video's size and captions (a reaction video only).
  let pip = edit.props.pip;
  const pipChanges: string[] = [];
  if (pip && body?.pip) {
    const size = PIP_SIZES.includes(body.pip.size as PipSize) ? (body.pip.size as PipSize) : pip.size ?? "m";
    const captions = typeof body.pip.captions === "boolean" ? body.pip.captions : pip.captions !== false;
    if (size !== (pip.size ?? "m")) pipChanges.push(`size ${size.toUpperCase()}`);
    if (captions !== (pip.captions !== false)) pipChanges.push(captions ? "its captions on" : "its captions off");
    pip = { ...pip, size, captions };
  }
  // Clips on screen: how each cue shows.
  let media = edit.props.media;
  const mediaChanges: string[] = [];
  if (media && Array.isArray(body?.media)) {
    const vertical = edit.props.format !== "vsl_16x9";
    const cues = [...media.cues];
    for (const m of body.media) {
      const i = typeof m?.index === "number" ? Math.round(m.index) : -1;
      if (!cues[i]) continue;
      const layout = MEDIA_LAYOUTS.includes(m?.layout as MediaLayout) ? (m.layout as MediaLayout) : cues[i].layout;
      const before = JSON.stringify(cues[i]);
      const next = { ...cues[i], layout };
      if (layout === "window") {
        if (m?.box && typeof m.box === "object") next.box = cleanBox(m.box as Record<string, number>, vertical);
        if (m?.fit === "fill" || m?.fit === "fit") next.fit = m.fit;
      }
      if (JSON.stringify(next) === before) continue;
      cues[i] = next;
      const resized = layout === "window" && layout === JSON.parse(before).layout;
      mediaChanges.push(`clip ${next.clip + 1} at ${next.start.toFixed(1)}s ${resized ? "window moved or resized" : LAYOUT_NAME[layout]}`);
    }
    media = { ...media, cues };
  }
  // The captions' size, set beside their spot (the same look the 🎨 panel saves).
  let captionStyle = edit.props.overlays.captionStyle;
  let sized = "";
  if (typeof body?.captionScale === "number" && Number.isFinite(body.captionScale)) {
    const scale = Math.round(Math.min(1.8, Math.max(0.6, body.captionScale)) * 100) / 100;
    if (scale !== (captionStyle?.scale ?? 1)) {
      const { scale: _was, ...look } = captionStyle ?? {};
      void _was;
      captionStyle = scale === 1 ? look : { ...look, scale };
      if (!Object.keys(captionStyle).length) captionStyle = undefined;
      sized = scale === 1 ? "Captions back to their usual size." : `Captions at ${Math.round(scale * 100)}% size.`;
    }
  }
  // The cards' size, set beside their spot.
  let sizes = edit.props.overlays.sizes;
  if (typeof body?.cardScale === "number" && Number.isFinite(body.cardScale)) {
    const scale = Math.round(Math.min(1.8, Math.max(0.5, body.cardScale)) * 100) / 100;
    if (scale !== (sizes?.cards ?? 1)) {
      const { cards: _was, ...rest } = sizes ?? {};
      void _was;
      sizes = scale === 1 ? rest : { ...rest, cards: scale };
      if (!Object.keys(sizes).length) sizes = undefined;
      sized = `${sized} ${scale === 1 ? "Cards back to their usual size." : `Cards at ${Math.round(scale * 100)}% size.`}`.trim();
    }
  }
  // New-way cards (Cinematic, Mix), each placed and sized on its own (Dec 8 2026).
  let creator = edit.props.creator;
  const plan = creator?.style === "cinematic" ? creator.cinematic : creator?.style === "mix" ? creator.mix : null;
  if (creator && plan && Array.isArray(body?.cards) && body.cards.length === plan.cards.length) {
    let changed = false;
    const cards = plan.cards.map((k, i) => {
      const spot = anchor(body.cards![i]?.spot);
      const raw = body.cards![i]?.size;
      const size = typeof raw === "number" && Number.isFinite(raw) ? Math.round(Math.min(1.8, Math.max(0.4, raw)) * 100) / 100 : undefined;
      const next = { ...k };
      delete next.spot;
      delete next.size;
      if (spot) next.spot = spot;
      // Its usual size (1 on her chest, smaller above her head) needs no number.
      if (size !== undefined && size !== cardSizeOf({ place: k.place })) next.size = size;
      const name = `card ${i + 1} (${cardName(k)})`;
      if (JSON.stringify(next.spot) !== JSON.stringify(k.spot)) {
        moved.push(name);
        changed = true;
      }
      if (cardSizeOf(next) !== cardSizeOf(k)) {
        sized = `${sized} ${name[0].toUpperCase()}${name.slice(1)} at ${Math.round(cardSizeOf(next) * 100)}% size.`.trim();
        changed = true;
      }
      return next;
    });
    if (changed) creator = creator.style === "cinematic" ? { ...creator, cinematic: { ...creator.cinematic, cards } } : creator.style === "mix" ? { ...creator, mix: { ...creator.mix, cards } } : creator;
  }
  if (moved.length === 0 && pipChanges.length === 0 && mediaChanges.length === 0 && !sized) return NextResponse.json(await projectDetail(project));
  const notes = [
    moved.length ? `Moved by hand: ${moved.map((m) => (m === "pip" ? "corner video" : m)).join(", ")}.` : "",
    pipChanges.length ? `Corner video: ${pipChanges.join(", ")}.` : "",
    mediaChanges.length ? `On screen: ${mediaChanges.join(", ")}.` : "",
    sized,
  ]
    .filter(Boolean)
    .join(" ");

  const { layout: _old, captionStyle: _look, sizes: _sizes, ...rest } = edit.props.overlays;
  void _old;
  void _look;
  void _sizes;
  await db.insert(creativeEdits).values({
    projectId: project.id,
    version: edit.version + 1,
    style: edit.style,
    finalCutAssetId: edit.finalCutAssetId,
    props: {
      ...edit.props,
      overlays: { ...(Object.keys(layout).length ? { ...rest, layout } : rest), rungs, ...(captionStyle ? { captionStyle } : {}), ...(sizes ? { sizes } : {}) },
      ...(pip ? { pip } : {}),
      ...(media ? { media } : {}),
      ...(creator ? { creator } : {}),
    },
    notes,
    note: null,
  });
  return NextResponse.json(await projectDetail(project));
}
