"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ProjectDetail } from "@/lib/creative-studio/service";
import {
  ICON_KINDS,
  SIZE_MAX,
  SIZE_MIN,
  type Anchor,
  type BoxColors,
  type IconFx,
  type CaptionStyle,
  type EditLayout,
  type EditOverlays,
  type EditProps,
  type EditStyle,
  type LadderRung,
  type MediaBox,
  type MediaLayout,
  type MovableSlot,
  type PipSize,
  type SizeSlot,
} from "@/remotion/types";
import { cleanBox, windowRect, WINDOW_MAX_H, WINDOW_MIN_H } from "@/remotion/media-box";
import { captionsUnderCard, CHEST_SPOT, comparisonSizeOf, HEAD_CARD_SIZE, HEAD_SPOT, type ComparisonCard, type CreatorPlan } from "@/remotion/creator/plan";
import { cardKey, clockOf, MAX_COPIES, retimeComparison, showingsOf, type CardShowing } from "@/remotion/creator/comparison-timing";
import { applyGraphicEdits, graphicsOf } from "@/remotion/creator/graphic-edit";
import { editsOf, GraphicsPanel, graphicsDraftOf, graphicsNoun, type GraphicsDraft } from "@/components/creative-studio/graphics-panel";
import { EDIT_STYLES, isCreatorStyle, NEW_STYLES, STYLE_LABEL, suggestedStyle, type NewStyle } from "@/lib/creative-studio/edit-styles";
import {
  canHaveFx,
  defaultColors,
  getColors,
  getFx,
  sameTarget,
  setColors,
  setFx,
  setText,
  setWindow,
  slotClashes,
  textLimit,
  windowOf,
  type RemoveTarget,
  type TextTarget,
} from "@/lib/creative-studio/edit-text";
import { BoxColorPicker } from "@/components/creative-studio/box-colors";
import { FxIcon, ICON_INFO } from "@/remotion/components/fx-icons";
import { CTA_CLASSES, ProgressRing } from "@/components/launch-pad";
import { OwnEditQuestions, type OwnStart } from "@/components/creative-studio/own-edit-questions";
import { ScreenEditPanel } from "@/components/creative-studio/screen-edit-panel";
import { LogosRow } from "@/components/creative-studio/logos-row";
import { screenSpansOnCut } from "@/remotion/screen";
import { NUM_FONT } from "@/components/engagement-launch-pad/styles";
import { api, send, videoFileName } from "@/components/creative-studio/client";
import { TITLE_MAX } from "@/lib/creative-studio/edit-text";
import { SaveVideoLink } from "@/components/creative-studio/save-video";
import { AwsLimitNote } from "@/components/creative-studio/aws-limit-note";
import { AssistantCard, Chip, SP, SvgIcon, ThinkingCard, UserBubble } from "@/components/creative-studio/canvas";

const EditPreview = dynamic(() => import("@/components/creative-studio/edit-preview"), {
  ssr: false,
  loading: () => <div className="h-full w-full animate-pulse bg-white/5" />,
});

type Edit = ProjectDetail["edits"][number];

const clock = (t: number) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, "0")}`;

/** A caption look without its rulebook-default values, so "Nexli" is the same as no look at all. */
function plainLook(l: CaptionStyle): CaptionStyle {
  const out: CaptionStyle = { ...l };
  if (out.perLine === 3) delete out.perLine;
  if (out.scale === 1) delete out.scale;
  if (out.case === "caps") delete out.case;
  if (out.highlight === "gradient") delete out.highlight;
  if (!out.box) delete out.box;
  if (out.font === "outfit") delete out.font;
  return out;
}

function withLook(o: EditOverlays, look: CaptionStyle): EditOverlays {
  const { captionStyle: _old, ...rest } = o;
  void _old;
  const clean = plainLook(look);
  return Object.keys(clean).length ? { ...rest, captionStyle: clean } : rest;
}

/** The captions at a size set while moving things (1 = the style's size). */
function withCaptionScale(o: EditOverlays, scale: number): EditOverlays {
  if (scale === (o.captionStyle?.scale ?? 1)) return o;
  return withLook(o, { ...(o.captionStyle ?? {}), scale });
}

/** The cards at a size set while moving things (1 = the style's size). */
function withCardScale(o: EditOverlays, scale: number): EditOverlays {
  if (scale === (o.sizes?.cards ?? 1)) return o;
  const { cards: _was, ...rest } = o.sizes ?? {};
  void _was;
  const sizes = scale === 1 ? rest : { ...rest, cards: scale };
  const { sizes: _old, ...without } = o;
  void _old;
  return Object.keys(sizes).length ? { ...without, sizes } : without;
}

const LOOK_PRESETS: { label: string; look: CaptionStyle }[] = [
  { label: "Nexli", look: {} },
  { label: "Bold box", look: { box: true, scale: 1.1 } },
  { label: "One word at a time", look: { perLine: 1, scale: 1.35 } },
  { label: "Minimal", look: { case: "title", highlight: "none", scale: 0.9 } },
];

const LOOK_OPTIONS: { label: string; key: keyof CaptionStyle; values: { v: CaptionStyle[keyof CaptionStyle]; label: string }[] }[] = [
  { label: "Words per line", key: "perLine", values: [1, 2, 3, 4].map((n) => ({ v: n as CaptionStyle["perLine"], label: String(n) })) },
  { label: "Size", key: "scale", values: [{ v: 0.85, label: "S" }, { v: 1, label: "M" }, { v: 1.2, label: "L" }, { v: 1.4, label: "XL" }] },
  { label: "Case", key: "case", values: [{ v: "caps", label: "ABC" }, { v: "title", label: "Abc" }, { v: "lower", label: "abc" }] },
  {
    label: "Highlight",
    key: "highlight",
    values: [{ v: "gradient", label: "Nexli" }, { v: "green", label: "Green" }, { v: "yellow", label: "Yellow" }, { v: "none", label: "Off" }],
  },
  { label: "Background", key: "box", values: [{ v: false, label: "Shade" }, { v: true, label: "Box" }] },
  { label: "Font", key: "font", values: [{ v: "outfit", label: "Outfit" }, { v: "jakarta", label: "Jakarta" }] },
];
const LOOK_DEFAULT: Required<CaptionStyle> = { perLine: 3, scale: 1, case: "caps", highlight: "gradient", box: false, font: "outfit" };

/** What ✥ Move things places: a slot, one ladder pill or tag (by its rung's index), or one Comparison card (by its index). */
type MoveKey = MovableSlot | `pill:${number}` | `tag:${number}` | `card:${number}`;
/** Each rung's hand-placed pill and tag, in rung order. */
type RungSpots = { pillAt?: Anchor; tagAt?: Anchor }[];
/** Each Comparison card's hand-placed spot and size, in card order (Dec 8 2026). */
type CardSpots = { spot?: Anchor; size?: number }[];
type Spots = { layout: EditLayout; rungs: RungSpots; cards: CardSpots };

/** A Comparison edit's cards (the only style whose cards move and size one by one). */
const comparisonCards = (plan: CreatorPlan | undefined | null): ComparisonCard[] => (plan?.style === "comparison" ? plan.comparison.cards : []);
const cardIndexOf = (k: MoveKey) => {
  const m = /^card:(\d+)$/.exec(k);
  return m ? Number(m[1]) : null;
};
/** A card in a few words, for its chip. */
function cardChip(k: ComparisonCard): string {
  const t =
    k.kind === "big" || k.kind === "check"
      ? k.text
      : k.kind === "counter"
        ? (() => {
            const last = k.steps[k.steps.length - 1];
            return last ? `${k.prefix ?? ""}${last.value.toLocaleString("en-US")}` : "Counter";
          })()
        : k.kind === "people"
          ? k.title
          : k.look === "training"
            ? "Training player"
            : "Calendar";
  return t.length > 18 ? `${t.slice(0, 17)}…` : t;
}
/** The Comparison plan with the cards' spots and sizes being placed (live on the preview). */
function withCardSpots(plan: CreatorPlan | undefined, spots: CardSpots): CreatorPlan | undefined {
  if (plan?.style !== "comparison") return plan;
  const cards = plan.comparison.cards.map((k, i) => {
    const { spot: _s, size: _z, ...rest } = k;
    void _s;
    void _z;
    const x = spots[i];
    return { ...rest, ...(x?.spot ? { spot: x.spot } : {}), ...(x?.size !== undefined ? { size: x.size } : {}) } as ComparisonCard;
  });
  return { ...plan, comparison: { ...plan.comparison, cards } };
}

const rungOf = (k: MoveKey) => {
  const m = /^(pill|tag):(\d+)$/.exec(k);
  return m ? { at: (m[1] === "pill" ? "pillAt" : "tagAt") as "pillAt" | "tagAt", index: Number(m[2]) } : null;
};
/** Where that element was placed by hand (undefined = its default spot). */
function spotOf(m: Spots, k: MoveKey): Anchor | undefined {
  const ci = cardIndexOf(k);
  if (ci !== null) return m.cards[ci]?.spot;
  const r = rungOf(k);
  return r ? m.rungs[r.index]?.[r.at] : m.layout[k as MovableSlot];
}
/** Place that element (or, with no spot, put it back). */
function withSpot<T extends Spots>(m: T, k: MoveKey, at: Anchor | undefined): T {
  const ci = cardIndexOf(k);
  if (ci !== null) {
    const cards = m.cards.map((x, i) => {
      if (i !== ci) return x;
      const next = { ...x };
      if (at) next.spot = at;
      else delete next.spot;
      return next;
    });
    return { ...m, cards };
  }
  const r = rungOf(k);
  if (r) {
    const rungs = m.rungs.map((x, i) => {
      if (i !== r.index) return x;
      const next = { ...x };
      if (at) next[r.at] = at;
      else delete next[r.at];
      return next;
    });
    return { ...m, rungs };
  }
  const layout = { ...m.layout };
  if (at) layout[k as MovableSlot] = at;
  else delete layout[k as MovableSlot];
  return { ...m, layout };
}
/** A rung with the spots being placed (live on the preview). */
function placeRung(r: LadderRung, s: RungSpots[number] | undefined): LadderRung {
  const { pillAt: _p, tagAt: _t, ...rest } = r;
  void _p;
  void _t;
  return { ...rest, ...(s?.pillAt ? { pillAt: s.pillAt } : {}), ...(s?.tagAt ? { tagAt: s.tagAt } : {}) };
}

/** The size a text element shares (every sticker one size, every card one size); pills and tags have none. */
function sizeSlotOf(t: TextTarget): SizeSlot | null {
  if (t.slot === "title" || t.slot === "qualifier" || t.slot === "cta") return t.slot;
  if (t.slot === "sticker") return "stickers";
  if (t.slot === "card") return "cards";
  return null;
}

/** "2.4", "0:02.4" or "1:05" → seconds (NaN if unreadable). */
function parseClock(v: string): number {
  const m = v.trim().match(/^(?:(\d+):)?(\d+(?:\.\d+)?)$/);
  return m ? Number(m[1] ?? 0) * 60 + Number(m[2]) : NaN;
}

// Signed URLs are re-issued on every refresh; keep the first one per file so
// the preview doesn't reload its video each time the project refetches.
const stableUrls = new Map<string, { url: string; at: number }>();
function stable(key: string, url: string | null): string | null {
  if (!url) return null;
  const hit = stableUrls.get(key);
  if (hit && Date.now() - hit.at < 4 * 3600_000) return hit.url;
  stableUrls.set(key, { url, at: Date.now() });
  return url;
}

/** The cut's length as the browser reads it (uploaded cuts have no stored duration). */
export function measureDuration(url: string): Promise<number | null> {
  return new Promise((resolve) => {
    const v = document.createElement("video");
    let settled = false;
    const done = (d: number | null) => {
      if (settled) return;
      settled = true;
      v.removeAttribute("src");
      v.load();
      resolve(d);
    };
    v.preload = "metadata";
    v.muted = true;
    v.onloadedmetadata = () => done(Number.isFinite(v.duration) ? v.duration : null);
    v.onerror = () => done(null);
    setTimeout(() => done(null), 15_000);
    v.src = url;
  });
}

/**
 * Step 6 · Edit: pick one of the four rulebook styles, Claude lays out the
 * graphics, the live preview plays the real cut with them (the same Remotion
 * composition Lambda renders), change it in plain words, then render.
 */
export function EditCard({
  detail,
  onChange,
  onError,
}: {
  detail: ProjectDetail;
  onChange: (d: ProjectDetail) => void;
  onError: (msg: string) => void;
}) {
  const p = detail.project;
  const edits = detail.edits;
  const latest: Edit | undefined = edits[edits.length - 1];
  const lastDone = [...edits].reverse().find((e) => e.status === "done" && e.outputUrl);
  const finalCuts = detail.finalCuts;
  const suggested = suggestedStyle(p.format, p.rig);
  // The frame the edit renders in (your own video can switch it between versions; every other video's is the project's).
  const vertical = (latest?.props?.format ?? p.format) !== "vsl_16x9";
  // Your own video (the Remotion tab): no presenter or styles — captions and a title, or described your way.
  const own = p.ownVideo;
  const aspect = vertical ? "9 / 16" : "16 / 9";

  const [picking, setPicking] = useState(false);
  // Old way or new way (Dec 4 2026, Marcel: "before rendering the video it should ask"): asked every time the styles show.
  const [way, setWay] = useState<"new" | "old" | null>(null);
  // The new way's Instagram-style title: on or off, and its words (empty = Claude writes it).
  const [newTitle, setNewTitle] = useState<{ on: boolean; text: string }>(() => ({
    // On by default for an ad; off on a 16:9 VSL (it would sit on top for the whole video), one tick away.
    on: latest?.props ? Boolean(latest.props.overlays.title) : vertical,
    text: latest?.props?.overlays.title?.text ?? "",
  }));
  const [busy, setBusy] = useState<{ label: string; detail?: string } | null>(null);
  const [seek, setSeek] = useState<{ t: number; n: number; still?: boolean } | null>(null);
  // Move mode: tap or drag on the preview to place the picked element (a reaction video's corner video also has a size and captions).
  const [moving, setMoving] = useState<{
    slot: MoveKey;
    layout: EditLayout;
    rungs: RungSpots;
    cards: CardSpots;
    pip?: { size: PipSize; captions: boolean };
    captionScale: number;
    cardScale: number;
  } | null>(null);
  const dragging = useRef(false);
  // Sizing a clip's 9:16 window: drag it on the preview, resize from its corner or the slider.
  const [cueDraft, setCueDraft] = useState<{ index: number; box: MediaBox; fit: "fill" | "fit" } | null>(null);
  // A Comparison edit's card timing being set (Dec 8 2026): each showing's card, when (typed) and for how long.
  const [cardTiming, setCardTiming] = useState<{ rows: { from: number; at: string; len: string; captions: boolean }[] } | null>(null);
  // ✎ Edit cards (Dec 11 2026): a new-way edit's cards and slides being changed by hand.
  const [graphics, setGraphics] = useState<GraphicsDraft | null>(null);
  const cueDrag = useRef<{ mode: "move" | "size"; dx: number; dy: number } | null>(null);
  const [showWords, setShowWords] = useState(false);
  const [view, setView] = useState<"auto" | "preview" | "render">("auto");
  // A vertical video's frame on the preview: the 9:16 (Reels, Stories) or its 4:5 feed version.
  const [frame, setFrame] = useState<"reels" | "feed">("reels");
  const [cutChoice, setCutChoice] = useState<string | null>(null);
  const [describe, setDescribe] = useState("");
  const polling = useRef(false);

  const chosenCut = finalCuts.find((f) => f.id === cutChoice) ?? finalCuts[finalCuts.length - 1];
  const rendering = latest?.status === "rendering";
  const showPicker = !latest || picking;

  const cutShape = latest ? finalCuts.find((f) => f.id === latest.finalCutId) : chosenCut;
  const cutAspect = cutShape?.width && cutShape?.height ? cutShape.width / cutShape.height : null;
  // Its shape isn't the frame's (a 4:5 phone video, a 16:10 screen recording): whole video with bars, or cropped to fill.
  const shapeOff = Boolean(own && cutAspect && Math.abs(cutAspect / (vertical ? 9 / 16 : 16 / 9) - 1) > 0.03);
  /** Your own video: the answers to the questions (own-edit-questions.tsx) as one edit. */
  async function startOwn(s: OwnStart) {
    if (!chosenCut) return;
    setPicking(false);
    setView("auto");
    setBusy(s.busy);
    if (s.format !== p.format) {
      const f = await send(api(p.id), "PATCH", { format: s.format });
      if (!f.ok) {
        setBusy(null);
        return onError(f.error);
      }
    }
    const durationS = chosenCut.url ? await measureDuration(chosenCut.url) : null;
    const r = await send(api(`${p.id}/edit/start`), "POST", {
      style: s.style,
      finalCutId: chosenCut.id,
      durationS,
      screen: s.screen,
      ...(s.quick ? { quick: s.quick } : {}),
      ...(s.instruction ? { instruction: s.instruction } : {}),
      ...(s.title ? { title: s.title } : {}),
      ...(s.captions === false ? { captions: false } : {}),
      ...(s.graphics ? { graphics: s.graphics } : {}),
      ...(s.cta === false ? { cta: false } : {}),
    });
    setBusy(null);
    if (r.ok) onChange(r.data);
    else onError(r.error);
  }
  async function setFit(fit: "contain" | "cover") {
    setBusy({ label: fit === "contain" ? "Showing the whole video…" : "Filling the frame…" });
    const r = await send(api(`${p.id}/edit/fit`), "POST", { fit });
    setBusy(null);
    setView("preview");
    if (r.ok) onChange(r.data);
    else onError(r.error);
  }

  // A video rendered before feed versions were made automatically: start its 4:5 feed version once, when it's opened.
  const feedTried = useRef(new Set<string>());
  useEffect(() => {
    if (!latest || latest.status !== "done" || !vertical || latest.feed || feedTried.current.has(latest.id)) return;
    feedTried.current.add(latest.id);
    void send(api(`${p.id}/edit/feed`), "POST", { editId: latest.id }).then((r) => {
      // Quietly: if it can't start, the Make Feed 4:5 button is still there.
      if (r.ok) onChange(r.data);
    });
  }, [latest, vertical, p.id, onChange]);

  // Drive a running render (and then its 4:5 feed version): Lambda progress every few seconds until it's saved.
  const feedBusy = latest?.feed?.status === "rendering";
  const checking = rendering || feedBusy;
  useEffect(() => {
    if (!checking) return;
    const t = setInterval(async () => {
      if (polling.current) return;
      polling.current = true;
      const r = await send(api(`${p.id}/edit/poll`), "POST");
      polling.current = false;
      if (r.ok) onChange(r.data);
      else onError(r.error);
    }, 5000);
    return () => clearInterval(t);
  }, [checking, p.id, onChange, onError]);

  // A reaction video: the corner video plays the light copy of the video she reacts to.
  const sourceUrl = detail.reaction?.source?.proxyUrl ?? null;
  // Clips on screen: each plays its light copy (a YouTube chapter's stock B-roll the same way).
  // …and the AI avatars that pop up where Daniela mentions them.
  const mediaItems = useMemo(
    () => [...(detail.media?.items ?? []), ...(detail.broll ?? []), ...(detail.avatarBroll ?? [])],
    [detail.media?.items, detail.broll, detail.avatarBroll]
  );
  const props: EditProps | null = useMemo(() => {
    if (!latest?.props) return null;
    const cut = finalCuts.find((f) => f.id === latest.finalCutId);
    const videoUrl = cut ? stable(`cut:${cut.id}`, cut.url) : null;
    if (!videoUrl) return null;
    const { pip: stored, media: storedMedia, screen: storedScreen, ...rest } = latest.props;
    // Your screen recording beside you: the one on the page, if it's the one this edit was made with.
    const screenUrl = storedScreen && detail.screen?.id === storedScreen.screenId ? detail.screen.url : null;
    let screen: EditProps["screen"];
    if (storedScreen) {
      const { screenId, when: _when, ...track } = storedScreen;
      void _when;
      screen = { ...track, src: stable(`screen:${screenId}`, screenUrl) ?? "" };
    }
    const media = storedMedia
      ? {
          cues: storedMedia.cues,
          clips: storedMedia.clips.map((c) => {
            const it = mediaItems?.find((x) => x.id === c.mediaId);
            return { aspect: c.aspect, src: stable(`media:${c.mediaId}`, it?.proxyUrl ?? null) ?? "" };
          }),
        }
      : undefined;
    const base = { style: latest.style, videoUrl, ...rest, ...(media ? { media } : {}), ...(screen ? { screen } : {}) };
    if (!stored) return base;
    const { sourceId, summary: _summary, ...track } = stored;
    void _summary;
    return { ...base, pip: { ...track, src: stable(`pip:${sourceId}`, sourceUrl) ?? "" } };
  }, [latest, finalCuts, sourceUrl, mediaItems, detail.screen?.id, detail.screen?.url]);

  const elements = useMemo(() => {
    const o = latest?.props?.overlays;
    if (!o) return [];
    // target = ✎ (words, colours, timing); remove = 🗑 (take it off the edit).
    const rows: { label: string; text: string; start: number; end: number; target?: TextTarget; remove: RemoveTarget }[] = [];
    const text = (label: string, x: { text: string; start: number; end: number }, target: TextTarget) =>
      rows.push({ label, text: x.text, start: x.start, end: x.end, target, remove: target });
    if (o.title) text("Title", o.title, { slot: "title" });
    o.rungs.forEach((r, i) => {
      const where = r.position.toLowerCase();
      // A pill or tag taken off is empty (not drawn).
      if (r.pill) text(`Pill · ${where}`, { text: r.pill, start: r.start, end: r.end }, { slot: "rung", index: i, field: "pill" });
      if (r.tag) text(`Tag · ${where}`, { text: r.tag, start: r.start, end: r.end }, { slot: "rung", index: i, field: "tag" });
    });
    if (o.qualifier) text("Qualifier", o.qualifier, { slot: "qualifier" });
    if (o.cta) text("CTA", o.cta, { slot: "cta" });
    (o.zooms ?? []).forEach((z, i) => rows.push({ label: "Zoom", text: `Punch in to ${z.scale}×`, start: z.start, end: z.end, remove: { slot: "zoom", index: i } }));
    o.stickers.forEach((s, i) => text(`Sticker ${i + 1}`, s, { slot: "sticker", index: i }));
    o.cards.forEach((c, i) => {
      text(`Card ${i + 1} · ${c.kind}`, c, { slot: "card", index: i, field: "text" });
      if (c.sub) text(`Card ${i + 1} · line 2`, { text: c.sub, start: c.start, end: c.end }, { slot: "card", index: i, field: "sub" });
    });
    return rows.sort((a, b) => a.start - b.start);
  }, [latest]);

  // What can be placed by hand in this edit, and a moment when each one is on screen.
  const movable = useMemo(() => {
    const o = latest?.props?.overlays;
    const words = latest?.props?.words ?? [];
    if (!latest || !o) return [];
    const at = (x: { start: number; end: number }) => Math.min(x.start + 0.6, x.end);
    const list: { slot: MoveKey; label: string; t: number }[] = [];
    if (o.title) list.push({ slot: "title", label: "Title", t: at(o.title) });
    // Ladder pills and tags, one by one (only where the style draws them).
    if (latest.style === "ladder" || (latest.style === "custom" && vertical))
      o.rungs.forEach((r, i) => {
        const where = r.position.toLowerCase();
        if (r.pill) list.push({ slot: `pill:${i}`, label: `Pill · ${where}`, t: at(r) });
        if (r.tag) list.push({ slot: `tag:${i}`, label: `Tag · ${where}`, t: at(r) });
      });
    if (o.qualifier) list.push({ slot: "qualifier", label: "Qualifier", t: at(o.qualifier) });
    if (o.cta) list.push({ slot: "cta", label: "CTA", t: at(o.cta) });
    // Captions move in every style that runs them (the new way too since Dec 7 2026), shown at a
    // moment you're full screen (under a screen recording they keep to the strip under it).
    if (latest.style !== "pov" && o.captions !== false && words.length) {
      const screen = latest.props?.screen;
      const board = screen ? screenSpansOnCut(screen.spans, latest.props?.cut, latest.durationS) : [];
      const free = words.find((w) => !board.some((b) => w.start >= b.start - 0.5 && w.start < b.end + 0.5)) ?? words[0];
      list.push({ slot: "captions", label: "Captions", t: free.start + 0.15 });
    }
    if (o.stickers.length) list.push({ slot: "stickers", label: "Stickers", t: at(o.stickers[0]) });
    if (o.cards.length) list.push({ slot: "cards", label: "Cards", t: at(o.cards[0]) });
    // The new way's glass cards, calendar and closing button (Dec 7 2026: "I should be able to move the cards").
    else {
      const plan = latest.props?.creator;
      const firstCard = plan?.style === "cinematic" ? plan.cinematic.cards[0] : plan?.style === "mix" ? plan.mix.cards[0] : undefined;
      const pill = plan?.style === "keynote" ? plan.keynote.pill : undefined;
      if (firstCard) list.push({ slot: "cards", label: firstCard.kind === "calendar" && plan?.style !== "keynote" ? "Cards & button" : "Cards", t: Math.min(firstCard.start + (firstCard.kind === "calendar" ? 1.8 : 0.6), firstCard.end) });
      else if (pill) list.push({ slot: "cards", label: "Closing button", t: pill.at + 1 });
      // Comparison (Dec 8 2026): every card on its own (above her head by default), sized one by one.
      comparisonCards(plan).forEach((k, i) =>
        list.push({ slot: `card:${i}`, label: cardChip(k), t: Math.min(k.start + (k.kind === "calendar" ? 1.8 : 0.6), k.kind === "calendar" ? k.start + 3 : k.end) })
      );
    }
    const pip = latest.props?.pip;
    if (pip) list.push({ slot: "pip", label: "Corner video", t: (pip.windows[0]?.start ?? 0) + 0.5 });
    return list;
  }, [latest, vertical]);

  // Captions by hand: the look (draft while the panel is open) and retyping one line.
  const [captionDraft, setCaptionDraft] = useState<CaptionStyle | null>(null);
  const [lineEdit, setLineEdit] = useState<{ from: number; to: number; text: string } | null>(null);
  const savedLook = latest?.props?.overlays.captionStyle;
  const perLine = (captionDraft ?? savedLook)?.perLine ?? 3;

  const chunks = useMemo(() => {
    const words = latest?.props?.words ?? [];
    const out: { start: number; from: number; to: number; text: string }[] = [];
    for (let i = 0; i < words.length; i += perLine) {
      const to = Math.min(words.length, i + perLine) - 1;
      out.push({ start: words[i].start, from: i, to, text: words.slice(i, to + 1).map((w) => w.word).join(" ") });
    }
    return out;
  }, [latest, perLine]);
  // POV never runs captions; any other style does unless they were switched off.
  const captionsOn = Boolean(latest && latest.style !== "pov" && latest.props?.overlays.captions !== false);

  async function start(style: EditStyle, instruction?: string) {
    if (!chosenCut) return;
    setPicking(false);
    setView("auto");
    const creator = isCreatorStyle(style);
    setBusy(
      instruction
        ? { label: "Claude is building your edit…", detail: `“${instruction}”` }
        : creator
          ? {
              label: `Claude is planning the ${STYLE_LABEL[style]} edit…`,
              detail: `Beat by beat: the camera, the captions, the ${style === "keynote" ? "slides" : style === "mix" ? "cards and slides" : "cards"} and the sound${newTitle.on ? ", and the title" : ""}. ${
                vertical ? "About a minute." : "A minute or two (a long VSL is planned in parts, side by side)."
              }`,
            }
          : {
              label: `Claude is laying out the ${STYLE_LABEL[style]} edit…`,
              detail: "Captions on the cut's timeline, then the title, cards and their timing from your editing rulebook. About a minute.",
            }
    );
    const durationS = chosenCut.url ? await measureDuration(chosenCut.url) : null;
    // The new way's Instagram-style title (an ad, and a 16:9 VSL the same since Dec 7 2026): off, the typed words, or Claude writes it.
    const title = creator ? (!newTitle.on ? { mode: "none" } : newTitle.text.trim() ? { mode: "text", text: newTitle.text.trim() } : { mode: "write" }) : undefined;
    const r = await send(api(`${p.id}/edit/start`), "POST", { style, instruction, finalCutId: chosenCut.id, durationS, ...(title ? { title } : {}) });
    setBusy(null);
    if (r.ok) {
      setDescribe("");
      onChange(r.data);
    } else onError(r.error);
  }
  // A video made from a hook test: the original's edit (style, placements, colours, caption look) on this cut.
  const origin = p.hookOf?.look && (p.hookOf.look.style !== "custom" || p.hookOf.look.instruction) ? p.hookOf : null;
  async function startLikeOriginal() {
    const look = origin?.look;
    if (!look || !chosenCut) return;
    setPicking(false);
    setView("auto");
    setBusy({ label: "Claude is putting the original's edit on this video…", detail: `${STYLE_LABEL[look.style]}, with its placements, colours and caption look. About a minute.` });
    const durationS = chosenCut.url ? await measureDuration(chosenCut.url) : null;
    const r = await send(api(`${p.id}/edit/start`), "POST", { style: look.style, instruction: look.instruction ?? undefined, finalCutId: chosenCut.id, durationS, keepLook: true });
    setBusy(null);
    if (r.ok) onChange(r.data);
    else onError(r.error);
  }
  // The clips changed after this edit was made (re-made clips → a newer final cut).
  const newestCut = finalCuts[finalCuts.length - 1];
  const onOldCut = Boolean(latest && newestCut && latest.finalCutId !== newestCut.id);
  /** The same edit on the newest cut: same style and instruction, hand placements and caption look kept. */
  async function moveToNewCut() {
    if (!latest || !newestCut) return;
    setView("auto");
    setBusy({ label: "Claude is putting your edit on the new cut…", detail: `${STYLE_LABEL[latest.style]}, with your placements and caption look. About a minute.` });
    const durationS = newestCut.url ? await measureDuration(newestCut.url) : null;
    const instruction = latest.props?.instruction ?? (latest.style === "custom" ? latest.note ?? undefined : undefined);
    const r = await send(api(`${p.id}/edit/start`), "POST", { style: latest.style, instruction, finalCutId: newestCut.id, durationS, keepLook: true });
    setBusy(null);
    if (r.ok) onChange(r.data);
    else onError(r.error);
  }
  async function render() {
    setBusy({ label: "Sending the edit to Remotion Lambda…" });
    const r = await send(api(`${p.id}/edit/render`), "POST");
    setBusy(null);
    setView("auto");
    if (r.ok) onChange(r.data);
    else onError(r.error);
  }
  /** A rendered video's 4:5 feed version, for one rendered before they were made automatically (or after one failed). */
  async function makeFeed(editId: string) {
    setBusy({ label: "Starting the feed version…" });
    const r = await send(api(`${p.id}/edit/feed`), "POST", { editId });
    setBusy(null);
    if (r.ok) {
      onChange(r.data);
      setFrame("feed");
    } else onError(r.error);
  }
  async function leaveLine() {
    setBusy({ label: "Taking it out of line…" });
    const r = await send(api(`${p.id}/edit/render`), "DELETE");
    setBusy(null);
    if (r.ok) onChange(r.data);
    else onError(r.error);
  }
  async function undo() {
    const r = await send(api(`${p.id}/edit/undo`), "POST");
    if (r.ok) onChange(r.data);
    else onError(r.error);
  }
  const jump = (t: number) => setSeek((s) => ({ t, n: (s?.n ?? 0) + 1 }));
  const still = (t: number) => setSeek((s) => ({ t, n: (s?.n ?? 0) + 1, still: true }));

  function startMoving() {
    setCardTiming(null);
    setGraphics(null);
    setEditing(null);
    setCueDraft(null);
    const first = movable[0];
    if (!first || !latest?.props) return;
    setView("preview");
    const pip = latest.props.pip;
    setMoving({
      slot: first.slot,
      layout: { ...(latest.props.overlays.layout ?? {}) },
      rungs: latest.props.overlays.rungs.map((r) => ({ ...(r.pillAt ? { pillAt: r.pillAt } : {}), ...(r.tagAt ? { tagAt: r.tagAt } : {}) })),
      cards: comparisonCards(latest.props.creator).map((k) => ({ ...(k.spot ? { spot: k.spot } : {}), ...(k.size !== undefined ? { size: k.size } : {}) })),
      ...(pip ? { pip: { size: pip.size ?? "m", captions: pip.captions !== false } } : {}),
      captionScale: latest.props.overlays.captionStyle?.scale ?? 1,
      cardScale: latest.props.overlays.sizes?.cards ?? 1,
    });
    still(first.t);
  }
  function pick(slot: MoveKey) {
    setMoving((m) => (m ? { ...m, slot } : m));
    const item = movable.find((x) => x.slot === slot);
    if (item) still(item.t);
  }
  function place(e: React.PointerEvent<HTMLDivElement>) {
    const r = e.currentTarget.getBoundingClientRect();
    let x = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
    const y = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
    if (Math.abs(x - 0.5) < 0.03) x = 0.5; // snap to centre
    const spot = { x: Math.round(x * 10_000) / 10_000, y: Math.round(y * 10_000) / 10_000 };
    setMoving((m) => (m ? withSpot(m, m.slot, spot) : m));
  }
  function resetSlot() {
    setMoving((m) => (m ? withSpot(m, m.slot, undefined) : m));
  }
  /** How one clip on screen shows, and a window's spot, size and fit (a new version; the spots placed by hand stay). */
  async function saveCue(index: number, change: { layout?: MediaLayout; box?: MediaBox; fit?: "fill" | "fit" }) {
    setBusy({ label: change.box ? "Saving the clip's window…" : "Changing how the clip shows…" });
    const r = await send(api(`${p.id}/edit/layout`), "POST", { layout: latest?.props?.overlays.layout ?? {}, media: [{ index, ...change }] });
    setBusy(null);
    if (r.ok) {
      setCueDraft(null);
      onChange(r.data);
    } else onError(r.error);
    return r.ok;
  }
  function adjustCue(index: number) {
    const c = latest?.props?.media?.cues[index];
    if (!c) return;
    setCardTiming(null);
    setGraphics(null);
    setMoving(null);
    setEditing(null);
    setView("preview");
    setCueDraft({ index, box: cleanBox(c.box, vertical), fit: c.fit ?? "fill" });
    still(c.start + Math.min(0.6, (c.end - c.start) / 2));
  }
  // The frame in render pixels, so the window drawn here matches the render exactly.
  const FW = vertical ? 1080 : 1920;
  const FH = vertical ? 1920 : 1080;
  /** Drag on the preview: move the window (grabbed anywhere) or resize it from its corner handle. */
  function dragCue(e: React.PointerEvent<HTMLDivElement>, start: boolean) {
    if (!cueDraft) return;
    const el = e.currentTarget.getBoundingClientRect();
    const px = Math.min(1, Math.max(0, (e.clientX - el.left) / el.width));
    const py = Math.min(1, Math.max(0, (e.clientY - el.top) / el.height));
    const r = windowRect(cueDraft.box, vertical, FW, FH);
    if (start) {
      const handle = Math.abs(px * FW - (r.left + r.width)) < FW * 0.08 && Math.abs(py * FH - (r.top + r.height)) < FH * 0.06;
      const inside = px * FW >= r.left && px * FW <= r.left + r.width && py * FH >= r.top && py * FH <= r.top + r.height;
      cueDrag.current = handle
        ? { mode: "size", dx: 0, dy: 0 }
        : { mode: "move", dx: inside ? cueDraft.box.x - px : 0, dy: inside ? cueDraft.box.y - py : 0 };
    }
    const d = cueDrag.current;
    if (!d) return;
    let box: MediaBox;
    if (d.mode === "size") {
      // The top-left corner stays put; the window grows toward the pointer.
      const h = Math.min(WINDOW_MAX_H, Math.max(WINDOW_MIN_H, Math.max(py * FH - r.top, ((px * FW - r.left) * 16) / 9) / FH));
      const w = Math.min(FW, (h * FH * 9) / 16);
      box = { x: (r.left + w / 2) / FW, y: (r.top + (h * FH) / 2) / FH, h };
    } else box = { ...cueDraft.box, x: px + d.dx, y: py + d.dy };
    // Keep the centre where the window actually lands (fully inside the frame).
    const fitted = windowRect(box, vertical, FW, FH);
    setCueDraft({ ...cueDraft, box: cleanBox({ x: (fitted.left + fitted.width / 2) / FW, y: (fitted.top + fitted.height / 2) / FH, h: box.h }, vertical) });
  }
  function resizeCue(h: number) {
    if (!cueDraft) return;
    const fitted = windowRect({ ...cueDraft.box, h }, vertical, FW, FH);
    setCueDraft({ ...cueDraft, box: cleanBox({ x: (fitted.left + fitted.width / 2) / FW, y: (fitted.top + fitted.height / 2) / FH, h }, vertical) });
  }

  async function saveLayout() {
    if (!moving) return;
    setBusy({ label: "Saving where everything sits…" });
    const r = await send(api(`${p.id}/edit/layout`), "POST", {
      layout: moving.layout,
      rungs: moving.rungs.map((x) => ({ pillAt: x.pillAt ?? null, tagAt: x.tagAt ?? null })),
      ...(moving.pip ? { pip: moving.pip } : {}),
      captionScale: moving.captionScale,
      cardScale: moving.cardScale,
      ...(moving.cards.length ? { cards: moving.cards.map((x) => ({ spot: x.spot ?? null, size: x.size ?? null })) } : {}),
    });
    setBusy(null);
    if (r.ok) {
      setMoving(null);
      onChange(r.data);
    } else onError(r.error);
  }
  // Hand-editing one piece of text: live in the preview, then yours or one of Claude's versions.
  const [editing, setEditing] = useState<{
    target: TextTarget;
    text: string;
    preview: string | null;
    options: string[] | null;
    aboutYours: string;
    loading: boolean;
    /** When it shows — the whole video, or a From/To typed (or taken from the playhead). */
    timing: { mode: "whole" | "custom"; start: string; end: string };
    /** Its size (1 = the rulebook size), dragged live on the preview. */
    size: number;
    /** Its card and text colours ({} = Nexli's), live on the preview. */
    colors: BoxColors;
    /** Its animated icons (null = none), live on the preview. */
    fx: IconFx | null;
  } | null>(null);
  const playhead = useRef<() => number>(() => 0);
  const onPlayer = useCallback((now: () => number) => {
    playhead.current = now;
  }, []);

  function openEditor(target: TextTarget, text: string, start: number, end: number) {
    setCardTiming(null);
    setGraphics(null);
    setMoving(null);
    setView("preview");
    const D = latest?.durationS ?? end;
    const whole = start <= 0.05 && end >= D - 0.05;
    setEditing({
      target,
      text,
      preview: null,
      options: null,
      aboutYours: "",
      loading: false,
      timing: { mode: whole ? "whole" : "custom", start: clock(start), end: clock(end) },
      size: (sizeSlotOf(target) && latest?.props?.overlays.sizes?.[sizeSlotOf(target)!]) || 1,
      colors: latest?.props ? getColors(latest.props.overlays, target) : {},
      fx: latest?.props ? getFx(latest.props.overlays, target) : null,
    });
    still(Math.min(start + 0.6, D));
  }
  async function saveSize() {
    const slot = editing ? sizeSlotOf(editing.target) : null;
    if (!editing || !slot) return;
    setBusy({ label: "Saving the size…" });
    const r = await send(api(`${p.id}/edit/size`), "POST", { slot, scale: editing.size });
    setBusy(null);
    if (r.ok) onChange(r.data);
    else onError(r.error);
  }
  async function saveColors() {
    if (!editing) return;
    setBusy({ label: "Saving the colors…" });
    const r = await send(api(`${p.id}/edit/colors`), "POST", { target: editing.target, colors: editing.colors });
    setBusy(null);
    if (r.ok) onChange(r.data);
    else onError(r.error);
  }
  async function saveFx() {
    if (!editing) return;
    setBusy({ label: editing.fx ? "Adding the icons…" : "Taking the icons off…" });
    const r = await send(api(`${p.id}/edit/icons`), "POST", { target: editing.target, fx: editing.fx });
    setBusy(null);
    if (r.ok) onChange(r.data);
    else onError(r.error);
  }
  /** Pick icons, then replay the element's entrance so the animation shows. */
  function pickFx(fx: IconFx | null) {
    if (!editing) return;
    setEditing((e) => (e ? { ...e, fx } : e));
    const w = latest?.props ? windowOf(latest.props.overlays, editing.target) : null;
    if (fx && w) jump(Math.max(0, w.start - 0.3));
  }
  async function saveTiming() {
    if (!editing || !draftWindow) return;
    setBusy({ label: "Saving when it shows…" });
    const r = await send(
      api(`${p.id}/edit/timing`),
      "POST",
      editing.timing.mode === "whole" ? { target: editing.target, whole: true } : { target: editing.target, start: draftWindow.start, end: draftWindow.end }
    );
    setBusy(null);
    if (r.ok) onChange(r.data);
    else onError(r.error);
  }
  function setTiming(patch: Partial<{ mode: "whole" | "custom"; start: string; end: string }>) {
    setEditing((e) => (e ? { ...e, timing: { ...e.timing, ...patch } } : e));
  }
  async function getVersions() {
    if (!editing?.text.trim()) return;
    const ask = editing;
    setEditing({ ...ask, loading: true, options: null, preview: null });
    try {
      const r = await fetch(api(`${p.id}/edit/suggest`), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ target: ask.target, text: ask.text }),
      });
      const data = await r.json().catch(() => null);
      if (!r.ok) throw new Error(data?.error || `Request failed (${r.status})`);
      setEditing((e) => (e && sameTarget(e.target, ask.target) ? { ...e, loading: false, options: data.options ?? [], aboutYours: data.aboutYours ?? "" } : e));
    } catch (err) {
      setEditing((e) => (e ? { ...e, loading: false } : e));
      onError(err instanceof Error ? err.message : "Getting versions failed");
    }
  }
  /** 🗑: take one element off the edit (a new version, so Undo brings it back). */
  async function removeEl(target: RemoveTarget, label: string) {
    setEditing(null);
    setBusy({ label: `Taking the ${label.toLowerCase()} off…` });
    const r = await send(api(`${p.id}/edit/remove`), "POST", { target });
    setBusy(null);
    if (r.ok) onChange(r.data);
    else onError(r.error);
  }
  async function applyText(text: string) {
    if (!editing) return;
    setBusy({ label: "Saving the new text…" });
    const r = await send(api(`${p.id}/edit/text`), "POST", { target: editing.target, text });
    setBusy(null);
    if (r.ok) {
      setEditing(null);
      onChange(r.data);
    } else onError(r.error);
  }

  // ---- Comparison card timing: when each card shows, for how long, and showing one again.
  const comparisonPlan = latest?.props?.creator?.style === "comparison" ? latest.props.creator.comparison : null;
  function startTiming() {
    if (!comparisonPlan) return;
    setMoving(null);
    setGraphics(null);
    setEditing(null);
    setCueDraft(null);
    setCaptionDraft(null);
    setView("preview");
    const rows = showingsOf(comparisonPlan)
      .sort((a, b) => a.start - b.start)
      .map((x) => ({ from: x.from, at: clockOf(x.start), len: (x.end - x.start).toFixed(1), captions: captionsUnderCard(comparisonPlan.cards[x.from]) }));
    setCardTiming({ rows });
    const first = showingsOf(comparisonPlan)[0];
    if (first) still(first.start + 0.4);
  }
  const showingOf = (row: { from: number; at: string; len: string; captions: boolean }): CardShowing => {
    const start = parseClock(row.at);
    return { from: row.from, start, end: start + Number(row.len), captions: row.captions };
  };
  const timingDraft = cardTiming && comparisonPlan && latest?.props ? retimeComparison(comparisonPlan, cardTiming.rows.map(showingOf), latest.durationS) : null;
  const timingError = timingDraft && "error" in timingDraft ? timingDraft.error : null;
  /** A copy of a card at another moment: where the preview is, unless that's taken, then after the last card. */
  function showAgain(i: number) {
    const t = cardTiming;
    if (!t || !comparisonPlan) return;
    const row = t.rows[i];
    const len = Number(row.len) || 1.5;
    const spans = t.rows.map(showingOf).filter((x) => Number.isFinite(x.start));
    const calendar = comparisonPlan.cards.find((k) => k.kind === "calendar");
    const limit = calendar ? calendar.start : (latest?.durationS ?? 0);
    const here = Math.round(playhead.current() * 10) / 10;
    const free = (at: number) => at + len <= limit && !spans.some((x) => at < x.end && at + len > x.start);
    const after = Math.round((Math.max(0, ...spans.map((x) => x.end)) + 1) * 10) / 10;
    const at = free(here) ? here : after;
    setCardTiming({ rows: [...t.rows, { from: row.from, at: clockOf(at), len: len.toFixed(1), captions: row.captions }].sort((x, y) => (parseClock(x.at) || 0) - (parseClock(y.at) || 0)) });
    still(at + 0.4);
  }
  async function saveCardTiming() {
    if (!cardTiming) return;
    setBusy({ label: "Saving when the cards show…" });
    const r = await send(api(`${p.id}/edit/cards`), "POST", { cards: cardTiming.rows.map(showingOf) });
    setBusy(null);
    if (r.ok) {
      setCardTiming(null);
      onChange(r.data);
    } else onError(r.error);
  }

  // ---- ✎ Edit cards: every new-way card and slide, its words, numbers, icon and timing, or off.
  const creatorPlan = latest?.props?.creator ?? null;
  const graphicRows = useMemo(() => (creatorPlan && latest ? graphicsOf(creatorPlan, latest.durationS) : []), [creatorPlan, latest]);
  function startGraphics() {
    if (!creatorPlan || !latest) return;
    setMoving(null);
    setCardTiming(null);
    setEditing(null);
    setCueDraft(null);
    setCaptionDraft(null);
    setView("preview");
    setGraphics(graphicsDraftOf(creatorPlan, latest.durationS));
  }
  const graphicsResult = graphics && creatorPlan && latest?.props ? applyGraphicEdits(creatorPlan, editsOf(graphics), latest.props.words, latest.durationS) : null;
  const graphicsError = graphicsResult && "error" in graphicsResult ? graphicsResult.error : null;
  async function saveGraphics() {
    if (!graphics) return;
    setBusy({ label: "Saving your changes…" });
    const r = await send(api(`${p.id}/edit/graphics`), "POST", { items: editsOf(graphics) });
    setBusy(null);
    if (r.ok) {
      setGraphics(null);
      onChange(r.data);
    } else onError(r.error);
  }

  const withLayout =
    props && moving
      ? {
          ...props,
          overlays: withCardScale(
            withCaptionScale({ ...props.overlays, layout: moving.layout, rungs: props.overlays.rungs.map((r, i) => placeRung(r, moving.rungs[i])) }, moving.captionScale),
            moving.cardScale
          ),
          ...(props.pip && moving.pip ? { pip: { ...props.pip, ...moving.pip } } : {}),
          ...(props.creator?.style === "comparison" ? { creator: withCardSpots(props.creator, moving.cards) } : {}),
        }
      : props;
  const D = latest?.durationS ?? 0;
  // The draft window: whole video, or the typed From/To when it's readable and at least 0.5 s.
  const draftWindow = (() => {
    if (!editing) return null;
    if (editing.timing.mode === "whole") return { start: 0, end: D };
    const start = parseClock(editing.timing.start);
    const end = parseClock(editing.timing.end);
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end > D + 0.05 || end - start < 0.5) return null;
    return { start: Math.round(start * 100) / 100, end: Math.round(Math.min(end, D) * 100) / 100 };
  })();
  const draftText = editing ? (editing.preview ?? editing.text) : null;
  const withText = withLayout && editing && draftText !== null ? setText(withLayout.overlays, editing.target, draftText) : null;
  const withTime = withText && editing && draftWindow ? setWindow(withText, editing.target, draftWindow.start, draftWindow.end) : withText;
  const baseOverlays = withTime ?? withLayout?.overlays ?? null;
  // The size being dragged, live on the preview.
  const draftSlot = editing ? sizeSlotOf(editing.target) : null;
  const sizedOverlays =
    baseOverlays && editing && draftSlot && editing.size !== (baseOverlays.sizes?.[draftSlot] ?? 1)
      ? { ...baseOverlays, sizes: { ...baseOverlays.sizes, [draftSlot]: editing.size } }
      : baseOverlays;
  // The colours and icons being picked, live on the preview.
  const coloredOverlays =
    sizedOverlays && editing && JSON.stringify(getColors(sizedOverlays, editing.target)) !== JSON.stringify(editing.colors)
      ? (setColors(sizedOverlays, editing.target, editing.colors) ?? sizedOverlays)
      : sizedOverlays;
  const fxOverlays =
    coloredOverlays && editing && canHaveFx(editing.target) && JSON.stringify(getFx(coloredOverlays, editing.target)) !== JSON.stringify(editing.fx)
      ? (setFx(coloredOverlays, editing.target, editing.fx) ?? coloredOverlays)
      : coloredOverlays;
  const lookOverlays = fxOverlays && captionDraft ? withLook(fxOverlays, captionDraft) : fxOverlays;
  const lookProps = withLayout && lookOverlays ? { ...withLayout, overlays: lookOverlays } : withLayout;
  // The window being sized, live on the preview.
  const previewProps =
    lookProps?.media && cueDraft
      ? {
          ...lookProps,
          media: {
            ...lookProps.media,
            cues: lookProps.media.cues.map((c, i) => (i === cueDraft.index ? { ...c, layout: "window" as const, box: cueDraft.box, fit: cueDraft.fit } : c)),
          },
        }
      : lookProps;
  const lookChanged = captionDraft !== null && JSON.stringify(plainLook(captionDraft)) !== JSON.stringify(plainLook(savedLook ?? {}));

  function openLook() {
    setCardTiming(null);
    setGraphics(null);
    setMoving(null);
    setEditing(null);
    setView("preview");
    setShowWords(false);
    setCaptionDraft({ ...(savedLook ?? {}) });
    const first = latest?.props?.words[0];
    if (first) still(first.start + 0.2);
  }
  async function saveLook() {
    if (!captionDraft) return;
    const clean = plainLook(captionDraft);
    setBusy({ label: "Saving the caption look…" });
    const r = await send(api(`${p.id}/edit/captions`), "POST", { style: Object.keys(clean).length ? clean : null });
    setBusy(null);
    if (r.ok) {
      setCaptionDraft(null);
      onChange(r.data);
    } else onError(r.error);
  }
  async function saveLine() {
    if (!lineEdit) return;
    setBusy({ label: "Saving the caption…" });
    const r = await send(api(`${p.id}/edit/captions`), "POST", { words: lineEdit });
    setBusy(null);
    if (r.ok) {
      setLineEdit(null);
      onChange(r.data);
    } else onError(r.error);
  }
  /** Captions on or off, no Claude. On with no caption words makes them from the cut first. */
  async function switchCaptions(on: boolean) {
    setCaptionDraft(null);
    setShowWords(false);
    setLineEdit(null);
    const making = on && !latest?.props?.words.length;
    setBusy(
      making
        ? { label: "Making the captions…", detail: "Listening to the cut for every word and its timing. Up to a minute." }
        : { label: on ? "Turning the captions on…" : "Turning the captions off…" }
    );
    const r = await send(api(`${p.id}/edit/captions`), "POST", { on });
    setBusy(null);
    if (r.ok) {
      onChange(r.data);
      const first = (r.data.edits[r.data.edits.length - 1]?.props?.words ?? [])[0];
      if (on && first) {
        setView("preview");
        still(first.start + 0.2);
      }
    } else onError(r.error);
  }
  const savedWindow = editing && latest?.props ? windowOf(latest.props.overlays, editing.target) : null;
  const timingChanged = Boolean(
    draftWindow && savedWindow && (Math.abs(draftWindow.start - savedWindow.start) > 0.01 || Math.abs(draftWindow.end - savedWindow.end) > 0.01)
  );
  const clashes = editing && draftWindow && latest?.props ? slotClashes(latest.props.overlays, editing.target, draftWindow.start, draftWindow.end) : [];
  const spot = moving ? spotOf(moving, moving.slot) : undefined;
  // Vertical Feed-safe band (rulebook): 285–1248 of 1920.
  const BAND_TOP = 285 / 1920;
  const BAND_BOTTOM = 1248 / 1920;
  const outsideBand = Boolean(vertical && spot && (spot.y < BAND_TOP || spot.y > BAND_BOTTOM));

  const latestOutput = latest?.status === "done" ? stable(`render:${latest.id}`, latest.outputUrl) : null;
  const feedOutput = latest?.status === "done" && latest.feed?.status === "done" ? stable(`feed:${latest.id}`, latest.feed.url) : null;
  // The 4:5 frame on the preview (never while placing things: those spots are on the 9:16).
  const feedView = vertical && frame === "feed" && !moving && !cueDraft;
  const shownOutput = feedView ? feedOutput : latestOutput;
  const showRender = Boolean(shownOutput) && view !== "preview";
  const retimedProps = previewProps && timingDraft && "plan" in timingDraft ? { ...previewProps, creator: { style: "comparison" as const, comparison: timingDraft.plan } } : previewProps;
  const timedProps = retimedProps && graphicsResult && "plan" in graphicsResult ? { ...retimedProps, creator: graphicsResult.plan } : retimedProps;
  const framedProps = timedProps && feedView ? { ...timedProps, feed: true } : timedProps;
  const notes = edits.filter((e) => e.note);

  return (
    <div className="space-y-4">
      {notes.slice(-3).map((e) => (
        <UserBubble key={e.id}>{e.note}</UserBubble>
      ))}

      <AssistantCard
        id="stage-edit"
        accent="cyan"
        icon={SP.film}
        title={latest && !picking ? "Your edit" : "How would you like it edited?"}
        right={
          latest ? (
            <div className="flex flex-wrap items-center gap-1.5">
              <Chip tone="blue">{STYLE_LABEL[latest.style]}</Chip>
              <Chip>v{latest.version}</Chip>
              {latest.status === "done" && <Chip tone="green">✓ Rendered</Chip>}
              {rendering && <Chip tone="blue">Rendering…</Chip>}
            </div>
          ) : null
        }
      >
        {showPicker && (
          <div className="space-y-3">
            <p className="text-sm text-neutral-300">
              {own
                ? "A few questions about how you want it, then Remotion builds it on the auto-cut above. You watch it in the live preview before anything renders."
                : "Old way or new way? Either way you watch it with everything on in the live preview before anything renders."}
            </p>
            {!own && (
              <div className="grid gap-2 sm:grid-cols-2">
                {(
                  [
                    { id: "new", label: "The new way", blurb: "Creator-style: Cinematic, Keynote or Mix. Kinetic captions, camera moves, cards and slides, sound." },
                    { id: "old", label: "The old way", blurb: "Your rulebook styles: Solo, POV, VSL, Ladder, or describe it your way." },
                  ] as const
                ).map((w) => {
                  const current = latest ? (isCreatorStyle(latest.style) ? "new" : "old") === w.id : false;
                  return (
                    <button
                      key={w.id}
                      type="button"
                      onClick={() => setWay(w.id)}
                      aria-pressed={way === w.id}
                      className={`rounded-2xl border p-3 text-left transition ${
                        way === w.id ? "border-cyan-400/70 bg-cyan-500/15" : "border-white/10 bg-white/[0.03] hover:border-cyan-400/40 hover:bg-white/[0.06]"
                      }`}
                    >
                      <div className="flex flex-wrap items-center gap-1.5">
                        <p className="text-sm font-bold text-white">{w.label}</p>
                        {w.id === "new" && <Chip tone="blue">New</Chip>}
                        {current && <Chip>Current</Chip>}
                      </div>
                      <p className="mt-1 text-xs leading-relaxed text-neutral-400">{w.blurb}</p>
                    </button>
                  );
                })}
              </div>
            )}
            {!own && way === "new" && (
              <div className="space-y-3">
                {detail.reaction ? (
                  <p className="rounded-2xl border border-white/10 bg-white/[0.03] p-3 text-sm text-neutral-300">Reaction videos use the old way for now.</p>
                ) : (
                  <>
                    {!vertical && (
                      <p className="rounded-2xl border border-white/10 bg-white/[0.03] p-3 text-sm text-neutral-300">
                        On a 16:9 VSL it&apos;s the ad&apos;s edit, laid out wide: the same captions and cards on her chest, the closing button, the slides across the screen, the same pace.
                      </p>
                    )}
                    <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-3">
                      <label className="inline-flex min-h-10 cursor-pointer items-center gap-2 text-sm font-semibold text-white">
                        <input type="checkbox" checked={newTitle.on} onChange={(e) => setNewTitle((t) => ({ ...t, on: e.target.checked }))} className="h-4 w-4 accent-cyan-400" />
                        Instagram-style title
                      </label>
                      {newTitle.on && (
                        <>
                          <input
                            value={newTitle.text}
                            maxLength={TITLE_MAX}
                            onChange={(e) => setNewTitle((t) => ({ ...t, text: e.target.value }))}
                            placeholder="Leave it empty and Claude writes one"
                            className="mt-1 w-full rounded-xl border border-white/10 bg-black/30 px-3 py-2.5 text-base text-white placeholder:text-neutral-500 focus:border-cyan-400/50 focus:outline-none sm:text-sm"
                          />
                          <p className="mt-1 flex justify-between gap-2 text-[11px] text-neutral-400">
                            <span>The white banner at the top, for the whole video. You can change or remove it after.</span>
                            <span style={NUM_FONT}>
                              {newTitle.text.length}/{TITLE_MAX}
                            </span>
                          </p>
                        </>
                      )}
                    </div>
                    <div className="grid gap-3 sm:grid-cols-2">
                      {NEW_STYLES.map((s) => {
                        const current = latest?.style === s.id;
                        return (
                          <button
                            key={s.id}
                            type="button"
                            onClick={() => void start(s.id)}
                            disabled={Boolean(busy) || rendering || !chosenCut}
                            className={`flex gap-3 rounded-2xl border p-3 text-left transition disabled:opacity-50 ${
                              current ? "border-cyan-400/60 bg-cyan-500/10" : "border-white/10 bg-white/[0.03] hover:border-cyan-400/40 hover:bg-white/[0.06]"
                            }`}
                          >
                            <NewStyleMock style={s.id} />
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <p className="text-sm font-bold text-white">{s.label}</p>
                                {current && <Chip>Current</Chip>}
                              </div>
                              <p className="mt-1 text-xs leading-relaxed text-neutral-400">{s.blurb}</p>
                              <p className="mt-2 text-[10px] font-black uppercase tracking-[0.14em] text-neutral-400">{s.slots}</p>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </>
                )}
              </div>
            )}
            {finalCuts.length > 1 && (
              <label className="flex flex-wrap items-center gap-2 text-xs text-neutral-400">
                Edit this cut:
                <select
                  value={chosenCut?.id ?? ""}
                  onChange={(e) => setCutChoice(e.target.value)}
                  className="rounded-lg border border-white/10 bg-white/5 px-2 py-1.5 text-xs text-white"
                >
                  {finalCuts.map((f) => (
                    <option key={f.id} value={f.id} className="bg-slate-900">
                      {f.filename}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {own && <OwnEditQuestions detail={detail} disabled={Boolean(busy) || rendering || !chosenCut} onStart={(answers) => void startOwn(answers)} />}
            {!own && way === "old" && !latest && origin?.look && (
              <div className="rounded-2xl border border-cyan-400/60 bg-cyan-500/10 p-3 sm:p-4">
                <div className="flex flex-wrap items-center gap-1.5">
                  <p className="text-sm font-bold text-white">Same edit as the original</p>
                  <Chip tone="blue">{STYLE_LABEL[origin.look.style]}</Chip>
                  <Chip>Fastest</Chip>
                </div>
                <p className="mt-1 text-xs leading-relaxed text-neutral-300">
                  The edit from “{origin.title}” on this cut: same style, and the spots, colours, sizes and caption look you set there. Claude re-times the graphics for the new hook.
                </p>
                <button type="button" onClick={() => void startLikeOriginal()} disabled={Boolean(busy) || rendering || !chosenCut} className={`${CTA_CLASSES} mt-3 !px-5 !py-2.5`}>
                  Use the original&apos;s edit
                </button>
              </div>
            )}
            <div className={own || way !== "old" ? "hidden" : "grid gap-3 sm:grid-cols-2"}>
              {EDIT_STYLES.map((s) => {
                const current = latest?.style === s.id;
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => void start(s.id)}
                    disabled={Boolean(busy) || rendering || !chosenCut}
                    className={`flex gap-3 rounded-2xl border p-3 text-left transition disabled:opacity-50 ${
                      current ? "border-cyan-400/60 bg-cyan-500/10" : "border-white/10 bg-white/[0.03] hover:border-cyan-400/40 hover:bg-white/[0.06]"
                    }`}
                  >
                    <StyleMock style={s.id} />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <p className="text-sm font-bold text-white">{s.label}</p>
                        {s.id === suggested && <Chip tone="blue">Suggested</Chip>}
                        {current && <Chip>Current</Chip>}
                      </div>
                      <p className="mt-1 text-xs leading-relaxed text-neutral-400">{s.blurb}</p>
                      <p className="mt-2 text-[10px] font-black uppercase tracking-[0.14em] text-neutral-400">{s.slots}</p>
                    </div>
                  </button>
                );
              })}
            </div>
            {!own && way === "old" && (
            <div className={`rounded-2xl border p-3 ${latest?.style === "custom" ? "border-cyan-400/60 bg-cyan-500/10" : "border-white/10 bg-white/[0.03]"}`}>
              <div className="flex flex-wrap items-center gap-1.5">
                <p className="text-sm font-bold text-white">{own ? "Or describe more" : "Describe it yourself"}</p>
                <Chip>Your way</Chip>
              </div>
              <p className="mt-1 text-xs leading-relaxed text-neutral-400">
                Type how you want it edited and Remotion builds exactly that: captions or none, a title, zooms on certain words, cards, a CTA at the end. You can also just type it in the chat box below.
              </p>
              <textarea
                value={describe}
                onChange={(e) => setDescribe(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && describe.trim()) void start("custom", describe.trim());
                }}
                rows={3}
                placeholder={
                  own
                    ? "e.g. Captions on. Title “How I plan my week” for the first 5 seconds. Zoom in when I say $15,000. CTA “Follow for more” at the end."
                    : "e.g. Captions on. Big title “Stop doing returns” for the first 3 seconds. Zoom in when she says $15,000. CTA “Book a call” at the end."
                }
                className="mt-2 w-full resize-none rounded-xl border border-white/10 bg-black/30 px-3 py-2 text-sm text-white placeholder:text-neutral-500 focus:border-cyan-400/50 focus:outline-none"
              />
              <div className="mt-2 flex items-center justify-end gap-3">
                <span className="text-[10px] text-neutral-500 [@media(hover:none)]:hidden">⌘ Enter</span>
                <button
                  type="button"
                  onClick={() => void start("custom", describe.trim())}
                  disabled={!describe.trim() || Boolean(busy) || rendering || !chosenCut}
                  className={`${CTA_CLASSES} disabled:opacity-50`}
                >
                  Edit it this way
                </button>
              </div>
            </div>
            )}
            {latest && (
              <button type="button" onClick={() => setPicking(false)} className="text-xs font-semibold text-neutral-500 hover:text-white">
                {own ? "Keep this edit" : `Keep the ${STYLE_LABEL[latest.style]} edit`}
              </button>
            )}
          </div>
        )}

        {latest && !picking && (
          <>
            {onOldCut && !rendering && (
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-400/30 bg-amber-500/[0.07] px-3.5 py-3">
                <p className="min-w-0 flex-1 text-sm text-amber-50">
                  {own ? (
                    <>
                      <b className="text-white">New video uploaded.</b> This edit is on the old one. Put it on the new video, with the same placements and caption look?
                    </>
                  ) : (
                    <>
                      <b className="text-white">Your clips changed.</b> This edit is on the old cut. Put it on the new one, with the same style, placements and caption look?
                    </>
                  )}
                </p>
                <button type="button" onClick={() => void moveToNewCut()} disabled={Boolean(busy)} className="min-h-10 rounded-full bg-amber-500 px-4 text-xs font-bold text-black hover:bg-amber-400 disabled:opacity-50">
                  {own ? "Put this edit on the new video" : "Put this edit on the new cut"}
                </button>
              </div>
            )}
            <div
              className={
                vertical ? `grid gap-4 ${moving ? "sm:grid-cols-[minmax(0,340px)_1fr]" : "sm:grid-cols-[minmax(0,260px)_1fr]"}` : "space-y-4"
              }
            >
              <div className="space-y-2">
                <div
                  className={`relative overflow-hidden rounded-2xl border bg-black shadow-2xl shadow-cyan-500/10 ${moving ? "border-cyan-400/60" : "border-white/15"} ${
                    vertical ? `mx-auto w-full ${moving ? "max-w-[340px]" : "max-w-[280px]"}` : "w-full"
                  }`}
                  style={{ aspectRatio: feedView ? "4 / 5" : aspect }}
                >
                  {showRender && shownOutput && !moving ? (
                    <video key={shownOutput} src={shownOutput} controls playsInline preload="metadata" className="h-full w-full object-contain" />
                  ) : framedProps ? (
                    <EditPreview props={framedProps} seek={seek} interactive={!moving && !cueDraft} onPlayer={onPlayer} />
                  ) : (
                    <div className="flex h-full items-center justify-center p-4 text-center text-xs text-neutral-500">The preview appears once the layout is ready.</div>
                  )}
                  {cueDraft && (
                    <div
                      className="absolute inset-0 z-10 cursor-move touch-none select-none"
                      onPointerDown={(e) => {
                        e.currentTarget.setPointerCapture(e.pointerId);
                        dragCue(e, true);
                      }}
                      onPointerMove={(e) => {
                        if (cueDrag.current) dragCue(e, false);
                      }}
                      onPointerUp={() => {
                        cueDrag.current = null;
                      }}
                      onPointerCancel={() => {
                        cueDrag.current = null;
                      }}
                    >
                      {(() => {
                        const r = windowRect(cueDraft.box, vertical, FW, FH);
                        return (
                          <div
                            className="pointer-events-none absolute rounded-md border-2 border-dashed border-cyan-300"
                            style={{ left: `${(r.left / FW) * 100}%`, top: `${(r.top / FH) * 100}%`, width: `${(r.width / FW) * 100}%`, height: `${(r.height / FH) * 100}%` }}
                          >
                            <span className="absolute left-1 top-1 rounded bg-cyan-500 px-1 text-[9px] font-bold text-white">Drag to move</span>
                            <span className="absolute -bottom-2 -right-2 h-5 w-5 cursor-nwse-resize rounded-full border-2 border-white bg-cyan-400 shadow-[0_0_0_4px_rgba(34,211,238,0.35)]" />
                          </div>
                        );
                      })()}
                    </div>
                  )}
                  {moving && (
                    <div
                      className="absolute inset-0 z-10 cursor-crosshair touch-none select-none"
                      onPointerDown={(e) => {
                        dragging.current = true;
                        e.currentTarget.setPointerCapture(e.pointerId);
                        place(e);
                      }}
                      onPointerMove={(e) => {
                        if (dragging.current) place(e);
                      }}
                      onPointerUp={() => {
                        dragging.current = false;
                      }}
                      onPointerCancel={() => {
                        dragging.current = false;
                      }}
                    >
                      {vertical && (
                        <>
                          <div className="absolute inset-x-0 top-0 bg-black/30" style={{ height: `${BAND_TOP * 100}%` }} />
                          <div className="absolute inset-x-0 bottom-0 bg-black/30" style={{ height: `${(1 - BAND_BOTTOM) * 100}%` }} />
                          <div className="absolute inset-x-0 border-t border-dashed border-amber-300/80" style={{ top: `${BAND_TOP * 100}%` }}>
                            <span className="absolute left-1.5 top-0.5 text-[9px] font-bold uppercase tracking-wide text-amber-200/90">Feed crop above</span>
                          </div>
                          <div className="absolute inset-x-0 border-t border-dashed border-amber-300/80" style={{ top: `${BAND_BOTTOM * 100}%` }}>
                            <span className="absolute left-1.5 top-0.5 text-[9px] font-bold uppercase tracking-wide text-amber-200/90">Reels buttons below</span>
                          </div>
                        </>
                      )}
                      {spot?.x === 0.5 && <div className="absolute inset-y-0 left-1/2 border-l border-dashed border-cyan-300/60" />}
                      {movable
                        .filter((m) => spotOf(moving, m.slot))
                        .map((m) => {
                          const at = spotOf(moving, m.slot)!;
                          const active = m.slot === moving.slot;
                          return (
                            <div
                              key={m.slot}
                              className="pointer-events-none absolute flex -translate-x-1/2 -translate-y-1/2 flex-col items-center"
                              style={{ left: `${at.x * 100}%`, top: `${at.y * 100}%` }}
                            >
                              <span className={`h-3 w-3 rounded-full border-2 ${active ? "border-white bg-cyan-400 shadow-[0_0_0_4px_rgba(34,211,238,0.35)]" : "border-white/70 bg-white/30"}`} />
                              <span className={`mt-1 rounded px-1 text-[9px] font-bold ${active ? "bg-cyan-500 text-white" : "bg-black/60 text-white/80"}`}>{m.label}</span>
                            </div>
                          );
                        })}
                    </div>
                  )}
                </div>
                {vertical && latest?.props && !moving && !cueDraft && (
                  <div className="mx-auto flex w-fit rounded-full border border-white/10 bg-white/5 p-0.5 text-[11px] font-semibold" role="group" aria-label="Frame">
                    {(["reels", "feed"] as const).map((f) => (
                      <button
                        key={f}
                        type="button"
                        onClick={() => setFrame(f)}
                        aria-pressed={frame === f}
                        className={`min-h-8 rounded-full px-3 py-1 ${frame === f ? "bg-white/15 text-white" : "text-neutral-400 hover:text-white"}`}
                      >
                        {f === "reels" ? "Reels 9:16" : "Feed 4:5"}
                      </button>
                    ))}
                  </div>
                )}
                {shownOutput && !moving && (
                  <div className="mx-auto flex w-fit rounded-full border border-white/10 bg-white/5 p-0.5 text-[11px] font-semibold">
                    {(["render", "preview"] as const).map((v) => (
                      <button
                        key={v}
                        type="button"
                        onClick={() => setView(v)}
                        className={`rounded-full px-3 py-1 ${(v === "render") === showRender ? "bg-white/15 text-white" : "text-neutral-400 hover:text-white"}`}
                      >
                        {v === "render" ? "Final render" : "Live preview"}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {moving && (
                // Phones: the picker and Done sit above the preview, so they're in reach while you drag.
                <div className="space-y-3 max-sm:order-first">
                  <p className="text-sm text-neutral-200">
                    Pick what to move, then <b className="text-white">tap or drag</b> on the video where it should sit.
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {movable.map((m) => (
                      <button
                        key={m.slot}
                        type="button"
                        onClick={() => pick(m.slot)}
                        className={`rounded-full border px-3 py-1.5 text-xs font-bold transition ${
                          m.slot === moving.slot ? "border-cyan-400 bg-cyan-500/20 text-white" : "border-white/10 bg-white/5 text-neutral-300 hover:text-white"
                        }`}
                      >
                        {m.label}
                        {spotOf(moving, m.slot) ? <span className="ml-1 text-cyan-300">•</span> : null}
                      </button>
                    ))}
                  </div>
                  {moving.slot === "pip" && moving.pip && (
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-semibold text-neutral-400">Size</span>
                        <div className="flex rounded-full border border-white/10 bg-white/5 p-0.5 text-xs font-bold">
                          {(["s", "m", "l"] as const).map((sz) => (
                            <button
                              key={sz}
                              type="button"
                              aria-pressed={moving.pip?.size === sz}
                              onClick={() => setMoving((m) => (m?.pip ? { ...m, pip: { ...m.pip, size: sz } } : m))}
                              className={`min-h-9 min-w-9 rounded-full px-3 ${moving.pip?.size === sz ? "bg-white/15 text-white" : "text-neutral-400 hover:text-white"}`}
                            >
                              {sz.toUpperCase()}
                            </button>
                          ))}
                        </div>
                      </div>
                      <label className="flex min-h-9 cursor-pointer items-center gap-2 text-xs font-semibold text-neutral-300">
                        <input
                          type="checkbox"
                          checked={moving.pip.captions}
                          onChange={(e) => setMoving((m) => (m?.pip ? { ...m, pip: { ...m.pip, captions: e.target.checked } } : m))}
                          className="h-4 w-4 accent-cyan-500"
                        />
                        Caption its words while it plays
                      </label>
                    </div>
                  )}
                  {(moving.slot === "captions" || moving.slot === "cards") &&
                    (() => {
                      const key = moving.slot === "captions" ? ("captionScale" as const) : ("cardScale" as const);
                      const value = moving[key];
                      return (
                        <div className="space-y-1.5">
                          <div className="flex flex-wrap items-center gap-3">
                            <span className="text-xs font-semibold text-neutral-400">Size</span>
                            <input
                              type="range"
                              min={key === "cardScale" ? 0.5 : 0.6}
                              max={1.8}
                              step={0.05}
                              value={value}
                              onChange={(e) => setMoving((m) => (m ? { ...m, [key]: Math.round(Number(e.target.value) * 100) / 100 } : m))}
                              className="h-9 w-44 accent-cyan-500"
                              aria-label={key === "captionScale" ? "Caption size" : "Card size"}
                            />
                            <span className="w-12 text-xs font-bold text-white" style={NUM_FONT}>
                              {Math.round(value * 100)}%
                            </span>
                            {value !== 1 && (
                              <button type="button" onClick={() => setMoving((m) => (m ? { ...m, [key]: 1 } : m))} className="text-xs font-semibold text-neutral-500 hover:text-white">
                                Usual size
                              </button>
                            )}
                          </div>
                          {key === "captionScale" && latest.props?.screen && (
                            <p className="text-[11px] text-neutral-400">While your screen recording shows, the captions keep to the strip under it (at this size).</p>
                          )}
                          {key === "cardScale" && isCreatorStyle(latest.style) && (
                            <p className="text-[11px] text-neutral-400">All the cards (and the closing button) move and size together, so they keep one spot through the video.</p>
                          )}
                        </div>
                      );
                    })()}
                  {cardIndexOf(moving.slot) !== null &&
                    (() => {
                      const i = cardIndexOf(moving.slot)!;
                      const card = comparisonCards(latest.props?.creator)[i];
                      if (!card) return null;
                      const usual = comparisonSizeOf({ kind: card.kind });
                      const value = moving.cards[i]?.size ?? usual;
                      const setCard = (change: (x: CardSpots[number]) => CardSpots[number]) =>
                        setMoving((m) => (m ? { ...m, cards: m.cards.map((x, j) => (j === i ? change(x) : x)) } : m));
                      const sizeTo = (v: number | undefined) =>
                        setCard((x) => {
                          const next = { ...x };
                          if (v === undefined) delete next.size;
                          else next.size = v;
                          return next;
                        });
                      const head = vertical ? HEAD_SPOT.tall : HEAD_SPOT.wide;
                      const chest = vertical ? CHEST_SPOT.tall : CHEST_SPOT.wide;
                      return (
                        <div className="space-y-2">
                          <div className="flex flex-wrap items-center gap-3">
                            <span className="text-xs font-semibold text-neutral-400">Size</span>
                            <input
                              type="range"
                              min={0.4}
                              max={1.8}
                              step={0.05}
                              value={value}
                              onChange={(e) => sizeTo(Math.round(Number(e.target.value) * 100) / 100)}
                              className="h-9 w-44 accent-cyan-500"
                              aria-label="This card's size"
                            />
                            <span className="w-12 text-xs font-bold text-white" style={NUM_FONT}>
                              {Math.round(value * 100)}%
                            </span>
                            {value !== usual && (
                              <button type="button" onClick={() => sizeTo(undefined)} className="text-xs font-semibold text-neutral-500 hover:text-white">
                                Usual size
                              </button>
                            )}
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            <button
                              type="button"
                              onClick={() => setCard((x) => ({ ...x, spot: { ...head }, size: x.size ?? HEAD_CARD_SIZE }))}
                              className="min-h-9 rounded-full border border-white/10 bg-white/5 px-3 text-xs font-bold text-neutral-200 hover:text-white"
                            >
                              Above her head
                            </button>
                            <button
                              type="button"
                              onClick={() => setCard((x) => ({ ...x, spot: { ...chest }, size: x.size ?? 1 }))}
                              className="min-h-9 rounded-full border border-white/10 bg-white/5 px-3 text-xs font-bold text-neutral-200 hover:text-white"
                            >
                              On her chest
                            </button>
                          </div>
                          <p className="text-[11px] text-neutral-400">Only this card moves and sizes; the others keep their spot.</p>
                        </div>
                      );
                    })()}
                  {outsideBand && (
                    <p className="rounded-xl border border-amber-400/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-100">
                      That spot is outside the Feed-safe band: the 4:5 Feed crop or the Reels caption and buttons will cover it. It&apos;ll still go where you put it.
                    </p>
                  )}
                  <p className="text-[11px] leading-relaxed text-neutral-400">
                    {vertical ? "Stay between the dashed lines so nothing gets cropped in the Feed or covered by Reels buttons. " : ""}
                    It snaps to the centre line. Anything you don&apos;t move keeps its rulebook spot.
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <button type="button" onClick={() => void saveLayout()} disabled={Boolean(busy)} className={`${CTA_CLASSES} disabled:opacity-50`}>
                      Done
                    </button>
                    <button
                      type="button"
                      onClick={() => setMoving(null)}
                      className="rounded-full border border-white/10 bg-white/5 px-4 py-2.5 text-sm font-semibold text-neutral-300 hover:bg-white/10 hover:text-white"
                    >
                      Cancel
                    </button>
                    {spot && (
                      <button type="button" onClick={resetSlot} className="px-2 text-xs font-semibold text-neutral-500 hover:text-white">
                        Put the {movable.find((m) => m.slot === moving.slot)?.label.toLowerCase()} back
                      </button>
                    )}
                  </div>
                </div>
              )}
              {cardTiming && comparisonPlan && (
                // Phones: above the preview, like ✥ Move things.
                <div className="space-y-3 max-sm:order-first">
                  <p className="text-sm text-neutral-200">
                    When each card shows and <b className="text-white">for how long</b>. <b className="text-white">Show it again</b> puts a copy at another moment (up to {MAX_COPIES} copies of a card). Play the preview and tap <b className="text-white">Now</b> to use where it is.
                  </p>
                  <div className="space-y-2">
                    {cardTiming.rows.map((row, i) => {
                      const card = comparisonPlan.cards[row.from];
                      if (!card) return null;
                      const key = cardKey(card);
                      const showings = cardTiming.rows.filter((x) => comparisonPlan.cards[x.from] && cardKey(comparisonPlan.cards[x.from]) === key).length;
                      const setRow = (change: Partial<typeof row>) => setCardTiming((t) => (t ? { rows: t.rows.map((x, j) => (j === i ? { ...x, ...change } : x)) } : t));
                      const start = parseClock(row.at);
                      return (
                        <div key={i} className="rounded-xl border border-white/10 bg-white/[0.03] p-2.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="truncate text-xs font-bold text-white">
                              {cardChip(card)}
                              {showings > 1 && <span className="ml-1.5 font-semibold text-neutral-500">· shows {showings}×</span>}
                            </span>
                            {Number.isFinite(start) && (
                              <button type="button" onClick={() => jump(Math.max(0, start - 0.3))} className="min-h-8 shrink-0 px-1.5 text-[11px] font-semibold text-cyan-300 hover:text-white">
                                ▶ Watch
                              </button>
                            )}
                          </div>
                          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-2">
                            <label className="flex items-center gap-1.5 text-[11px] font-semibold text-neutral-400">
                              Shows at
                              <input
                                value={row.at}
                                onChange={(e) => setRow({ at: e.target.value })}
                                inputMode="decimal"
                                className="h-9 w-20 rounded-lg border border-white/10 bg-black/40 px-2 text-base text-white sm:text-sm"
                                style={NUM_FONT}
                                aria-label="Shows at (minutes:seconds)"
                              />
                            </label>
                            <button
                              type="button"
                              onClick={() => setRow({ at: clockOf(Math.round(playhead.current() * 10) / 10) })}
                              className="min-h-9 rounded-full border border-white/10 bg-white/5 px-2.5 text-[11px] font-bold text-neutral-200 hover:text-white"
                            >
                              Now
                            </button>
                            <label className="flex items-center gap-1.5 text-[11px] font-semibold text-neutral-400">
                              For
                              <input
                                type="number"
                                min={0.5}
                                max={30}
                                step={0.1}
                                value={row.len}
                                onChange={(e) => setRow({ len: e.target.value })}
                                className="h-9 w-16 rounded-lg border border-white/10 bg-black/40 px-2 text-base text-white sm:text-sm"
                                style={NUM_FONT}
                                aria-label="How long it shows (seconds)"
                              />
                              s
                            </label>
                          </div>
                          <label className="mt-2 flex min-h-9 cursor-pointer items-center gap-2 text-xs font-semibold text-neutral-300">
                            <input type="checkbox" checked={row.captions} onChange={(e) => setRow({ captions: e.target.checked })} className="h-4 w-4 accent-cyan-500" />
                            Still show captions while it&apos;s up
                          </label>
                          <div className="mt-1 flex flex-wrap gap-1.5">
                            <button
                              type="button"
                              onClick={() => showAgain(i)}
                              disabled={showings >= MAX_COPIES + 1}
                              className="min-h-9 rounded-full border border-cyan-400/30 bg-cyan-500/10 px-3 text-[11px] font-bold text-cyan-100 hover:bg-cyan-500/20 disabled:opacity-40"
                            >
                              {showings >= MAX_COPIES + 1 ? `${MAX_COPIES} copies (the most)` : "Show it again"}
                            </button>
                            <button
                              type="button"
                              onClick={() => setCardTiming((t) => (t ? { rows: t.rows.filter((_, j) => j !== i) } : t))}
                              className="min-h-9 px-2 text-[11px] font-semibold text-neutral-500 hover:text-rose-300"
                            >
                              Remove
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  {(() => {
                    const calendar = comparisonPlan.cards.find((k) => k.kind === "calendar");
                    return calendar ? <p className="text-[11px] text-neutral-400">The closing button stays from {clockOf(calendar.start)} to the end; cards end before it.</p> : null;
                  })()}
                  {timingError && <p className="rounded-xl border border-amber-400/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-100">{timingError}</p>}
                  <div className="flex flex-wrap items-center gap-2">
                    <button type="button" onClick={() => void saveCardTiming()} disabled={Boolean(busy) || Boolean(timingError)} className={`${CTA_CLASSES} disabled:opacity-50`}>
                      Done
                    </button>
                    <button
                      type="button"
                      onClick={() => setCardTiming(null)}
                      className="rounded-full border border-white/10 bg-white/5 px-4 py-2.5 text-sm font-semibold text-neutral-300 hover:bg-white/10 hover:text-white"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}
              {graphics && creatorPlan && (
                <GraphicsPanel
                  draft={graphics}
                  setDraft={setGraphics}
                  noun={graphicsNoun(creatorPlan)}
                  error={graphicsError}
                  busy={Boolean(busy)}
                  onWatch={jump}
                  onShow={still}
                  now={() => playhead.current()}
                  onSave={() => void saveGraphics()}
                  onCancel={() => setGraphics(null)}
                />
              )}
              <div className={moving || cardTiming || graphics ? "hidden" : "space-y-3"}>
                <div className="grid grid-cols-2 gap-2">
                  {[
                    { label: "Style", value: STYLE_LABEL[latest.style] },
                    { label: "Length", value: clock(latest.durationS) },
                    { label: "Graphics", value: String(elements.length) },
                    {
                      label: "Caption words",
                      value: latest.style === "pov" || latest.props?.overlays.captions === false ? "Off" : String(latest.props?.words.length ?? "—"),
                    },
                  ].map((t) => (
                    <div key={t.label} className="rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2">
                      <p className="text-[10px] font-black uppercase tracking-[0.16em] text-neutral-400">{t.label}</p>
                      <p className="truncate text-lg font-extrabold text-white" style={NUM_FONT}>
                        {t.value}
                      </p>
                    </div>
                  ))}
                </div>

                {latest.notes && (
                  <p className="rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-2.5 text-xs leading-relaxed text-neutral-300">{latest.notes}</p>
                )}

                {rendering && latest.waiting && (
                  <div className="flex flex-col gap-2 rounded-2xl border border-cyan-500/20 bg-cyan-500/[0.06] p-3 text-sm sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <p className="font-semibold text-white">In line for AWS…</p>
                      <p className="text-xs text-neutral-400">
                        {latest.renderCrashes > 0
                          ? "A Lambda machine ran out of memory, so it's trying once more with lighter settings in a moment — keep this page or the batch open."
                          : latest.renderAttempts > 0
                            ? "AWS was busy, so it'll try again with fewer machines in a moment."
                            : "Another video is rendering. This one starts by itself as soon as there's room — keep this page or the batch open."}
                      </p>
                    </div>
                    <button type="button" onClick={leaveLine} disabled={Boolean(busy)} className="min-h-9 self-start text-xs font-semibold text-neutral-400 hover:text-white sm:self-center">
                      Take out of line
                    </button>
                  </div>
                )}

                {rendering && !latest.waiting && (
                  <div className="flex flex-col items-center gap-2 rounded-2xl border border-cyan-500/20 bg-cyan-500/[0.06] p-3 text-center sm:flex-row sm:gap-4 sm:text-left">
                    <div className="sm:-my-6 sm:-mr-10 sm:origin-left sm:scale-[0.62] max-sm:scale-75">
                      <ProgressRing percent={latest.progress} />
                    </div>
                    <div className="text-sm">
                      <p className="font-semibold text-white">{latest.renderCrashes > 0 ? "Rendering again, with lighter settings…" : "Rendering on Remotion Lambda…"}</p>
                      <p className="text-xs text-neutral-400">Split across several machines. An ad takes a minute or two; a VSL a few more. You can leave this page.</p>
                    </div>
                  </div>
                )}

                {latest.status === "failed" && (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
                    <span className="min-w-0 break-words">{latest.error ?? "The render didn't finish."}</span>
                    <button type="button" onClick={render} className="text-xs font-bold text-white hover:underline">
                      Try again
                    </button>
                  </div>
                )}

                {latest.status !== "done" && <AwsLimitNote />}

                {/* Your own video whose shape isn't the frame's: all of it with bars, or cropped to fill. */}
                {(shapeOff || latest.props?.fit === "contain") && !rendering && (
                  <div className="flex flex-wrap items-center gap-2 text-xs text-neutral-400">
                    Your video
                    <span className="inline-flex rounded-full border border-white/10 bg-black/30 p-0.5">
                      {(["contain", "cover"] as const).map((f) => {
                        const on = f === "contain" ? latest.props?.fit === "contain" : latest.props?.fit !== "contain";
                        return (
                          <button
                            key={f}
                            type="button"
                            onClick={() => (on ? undefined : void setFit(f))}
                            disabled={Boolean(busy)}
                            aria-pressed={on}
                            className={`min-h-8 rounded-full px-3 text-xs font-bold ${on ? "bg-cyan-500 text-[#04121f]" : "text-neutral-300 hover:text-white"}`}
                          >
                            {f === "contain" ? "Whole video" : "Fill the frame"}
                          </button>
                        );
                      })}
                    </span>
                  </div>
                )}

                {/* Your own video's screen recording: how and when it shows in this edit. */}
                {own && latest.props && !rendering && (latest.props.screen || detail.screen?.sync) && (
                  <ScreenEditPanel detail={detail} latest={latest} disabled={Boolean(busy)} onChange={onChange} onError={onError} onSeek={jump} />
                )}

                {/* Brand logos that pop up in the new way's captions where a brand is named. */}
                {isCreatorStyle(latest.style) && latest.props && !rendering && (
                  <LogosRow projectId={p.id} logos={latest.props.logos} vertical={vertical} disabled={Boolean(busy)} onChange={onChange} onError={onError} />
                )}

                {latest.status === "done" && latest.specs && (
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]" style={NUM_FONT}>
                    <Chip tone={latest.specs.ok ? "green" : "amber"}>{latest.specs.ok ? "✓ Specs pass" : "Check specs"}</Chip>
                    <Chip>
                      {latest.specs.width}×{latest.specs.height}
                    </Chip>
                    <Chip>{latest.specs.fps ?? "?"} fps</Chip>
                    <Chip>
                      {latest.specs.durationS?.toFixed(2) ?? "?"}s / {latest.specs.expectedS.toFixed(2)}s
                    </Chip>
                    {!latest.specs.hasAudio && <Chip tone="red">No audio</Chip>}
                    {latest.feed?.status === "done" && latest.feed.specs && (
                      <Chip tone={latest.feed.specs.ok ? "green" : "amber"}>
                        {latest.feed.specs.ok ? "✓" : "Check"} Feed {latest.feed.specs.width}×{latest.feed.specs.height}
                      </Chip>
                    )}
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2">
                  {(latest.status === "draft" || latest.status === "failed") && (
                    <button type="button" onClick={render} disabled={Boolean(busy)} className={CTA_CLASSES}>
                      Render final video
                    </button>
                  )}
                  {latestOutput && (
                    <SaveVideoLink
                      url={latestOutput}
                      downloadUrl={latest.outputDownloadUrl}
                      filename={videoFileName(p.title, latest.style, `v${latest.version}`, ...(vertical ? ["reels-9x16"] : []))}
                      touchLabel={vertical ? "Save Reels 9:16" : undefined}
                      className={CTA_CLASSES}
                    >
                      <SvgIcon d={SP.download} size={15} /> {vertical ? "Reels 9:16" : "Download"}
                    </SaveVideoLink>
                  )}
                  {/* Its 4:5 feed version (feed-render.ts): made right after the render; older videos on a tap. */}
                  {vertical && latest.status === "done" && feedOutput && (
                    <SaveVideoLink
                      url={feedOutput}
                      downloadUrl={latest.feed?.downloadUrl}
                      filename={videoFileName(p.title, latest.style, `v${latest.version}`, "feed-4x5")}
                      touchLabel="Save Feed 4:5"
                      className={CTA_CLASSES}
                    >
                      <SvgIcon d={SP.download} size={15} /> Feed 4:5
                    </SaveVideoLink>
                  )}
                  {vertical && latest.status === "done" && feedBusy && (
                    <span className="inline-flex min-h-11 items-center gap-2 rounded-full border border-cyan-400/30 bg-cyan-500/10 px-4 text-sm font-semibold text-cyan-100" role="status">
                      <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-cyan-300/30 border-t-cyan-200" aria-hidden />
                      Feed 4:5 · {latest.feed?.waiting ? "in line…" : `${latest.feed?.progress ?? 0}%`}
                    </span>
                  )}
                  {vertical && latest.status === "done" && (!latest.feed || latest.feed.status === "failed") && (
                    <button
                      type="button"
                      onClick={() => void makeFeed(latest.id)}
                      disabled={Boolean(busy)}
                      className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-cyan-400/30 bg-cyan-500/10 px-4 text-sm font-semibold text-cyan-100 hover:bg-cyan-500/20 hover:text-white disabled:opacity-50"
                    >
                      {latest.feed ? "Feed 4:5 · Try again" : "Make Feed 4:5"}
                    </button>
                  )}
                  {!rendering && movable.length > 0 && props && (
                    <button
                      type="button"
                      onClick={startMoving}
                      disabled={Boolean(busy)}
                      className="inline-flex items-center gap-1.5 rounded-full border border-cyan-400/30 bg-cyan-500/10 px-4 py-2.5 text-sm font-semibold text-cyan-100 hover:bg-cyan-500/20 hover:text-white"
                    >
                      ✥ Move things
                    </button>
                  )}
                  {!rendering && props && comparisonPlan && comparisonPlan.cards.some((k) => k.kind !== "calendar") && (
                    <button
                      type="button"
                      onClick={startTiming}
                      disabled={Boolean(busy)}
                      className="inline-flex items-center gap-1.5 rounded-full border border-cyan-400/30 bg-cyan-500/10 px-4 py-2.5 text-sm font-semibold text-cyan-100 hover:bg-cyan-500/20 hover:text-white"
                    >
                      🕑 Card timing
                    </button>
                  )}
                  {!rendering && props && creatorPlan && graphicRows.length > 0 && (
                    <button
                      type="button"
                      onClick={startGraphics}
                      disabled={Boolean(busy)}
                      className="inline-flex items-center gap-1.5 rounded-full border border-cyan-400/30 bg-cyan-500/10 px-4 py-2.5 text-sm font-semibold text-cyan-100 hover:bg-cyan-500/20 hover:text-white"
                    >
                      ✎ Edit {graphicsNoun(creatorPlan).many}
                    </button>
                  )}
                  {!rendering && (
                    <button
                      type="button"
                      onClick={() => {
                        // Your own video: the questions start from this edit's answers (own-edit-questions.tsx).
                        // Old way or new way: asked again; the new way's title starts from this edit's.
                        setWay(null);
                        if (latest.props) setNewTitle({ on: Boolean(latest.props.overlays.title), text: latest.props.overlays.title?.text ?? "" });
                        setPicking(true);
                      }}
                      disabled={Boolean(busy)}
                      className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/5 px-4 py-2.5 text-sm font-semibold text-neutral-300 hover:bg-white/10 hover:text-white"
                    >
                      {own ? "Start over" : "Change style"}
                    </button>
                  )}
                  {edits.length > 1 && !rendering && (
                    <button type="button" onClick={undo} className="inline-flex items-center gap-1 px-2 text-xs font-semibold text-neutral-500 hover:text-white">
                      <SvgIcon d={SP.undo} size={14} /> Undo last change
                    </button>
                  )}
                </div>
                {vertical && latest.status === "done" && (
                  <p className="text-xs text-neutral-400">
                    {latest.feed?.status === "failed" ? (
                      <span className="text-rose-200">The feed version didn&apos;t render: {latest.feed.error ?? "unknown error"}</span>
                    ) : !latest.feed ? (
                      <>
                        <span className="text-neutral-200">Make Feed 4:5</span> makes this video&apos;s copy for Facebook and Instagram feeds: the same edit, with the title and captions
                        kept inside the 4:5 frame. A minute or two on AWS, no Kling credits.
                      </>
                    ) : (
                      <>
                        <span className="text-neutral-200">Reels 9:16</span> for Reels and Stories, <span className="text-neutral-200">Feed 4:5</span> for Facebook and Instagram feeds
                        {feedBusy ? " (it's rendering now; check it with Feed 4:5 above the video)" : ""}.
                      </>
                    )}
                  </p>
                )}
                {lastDone && lastDone.id !== latest.id && lastDone.outputUrl && (
                  <p className="text-xs text-neutral-400">
                    Last render: v{lastDone.version} · {STYLE_LABEL[lastDone.style]} ·{" "}
                    <SaveVideoLink
                      url={lastDone.outputUrl}
                      downloadUrl={lastDone.outputDownloadUrl}
                      filename={videoFileName(p.title, lastDone.style, `v${lastDone.version}`, ...(vertical ? ["reels-9x16"] : []))}
                      touchLabel={vertical ? "Save Reels 9:16" : undefined}
                      className="inline-flex min-h-8 items-center font-semibold text-neutral-300 hover:text-white"
                    >
                      {vertical ? "Reels 9:16" : "Download"}
                    </SaveVideoLink>
                    {lastDone.feed?.status === "done" && lastDone.feed.url && (
                      <>
                        {" · "}
                        <SaveVideoLink
                          url={lastDone.feed.url}
                          downloadUrl={lastDone.feed.downloadUrl}
                          filename={videoFileName(p.title, lastDone.style, `v${lastDone.version}`, "feed-4x5")}
                          touchLabel="Save Feed 4:5"
                          className="inline-flex min-h-8 items-center font-semibold text-neutral-300 hover:text-white"
                        >
                          Feed 4:5
                        </SaveVideoLink>
                      </>
                    )}
                  </p>
                )}
                {latest.status === "draft" && (
                  <p className="text-xs text-neutral-400">
                    Watch it. To put the title, captions{latest.props?.pip ? ", the corner video" : " or qualifier"} somewhere else, use <span className="text-neutral-200">✥ Move things</span> and tap
                    where they should sit. For anything else, tell me in the box below, e.g. <span className="text-neutral-200">“shorter title”</span> or{" "}
                    <span className="text-neutral-200">“qualifier at 0:03”</span>.
                  </p>
                )}
              </div>
            </div>

            {(latest.props?.media?.cues.length ?? 0) > 0 && (
              <div className="mt-4 space-y-1.5">
                <p className="text-[10px] font-black uppercase tracking-[0.16em] text-neutral-400">
                  Clips on screen <span className="normal-case tracking-normal text-neutral-600">· tap to watch it · pick how it shows</span>
                </p>
                {latest.props!.media!.cues.map((c, i) => (
                  <div key={i} className={`rounded-lg border px-2.5 py-1.5 ${cueDraft?.index === i ? "border-cyan-400/40 bg-cyan-500/[0.04]" : "border-white/5 bg-white/[0.02]"}`}>
                  <div className="flex flex-wrap items-center gap-2">
                    <button type="button" onClick={() => jump(c.start + 0.3)} className="min-h-8 flex-1 text-left text-xs text-neutral-200 hover:text-white">
                      <span className="mr-2 rounded bg-cyan-500/20 px-1.5 py-0.5 text-[10px] font-bold text-cyan-200">
                        {latest.props!.media!.clips[c.clip]?.avatar ? `AI avatar · ${latest.props!.media!.clips[c.clip].avatar}` : `Clip ${c.clip + 1}`}
                      </span>
                      <span className="text-neutral-400" style={NUM_FONT}>
                        {c.start.toFixed(1)}–{c.end.toFixed(1)}s
                      </span>
                    </button>
                    <select
                      value={c.layout}
                      disabled={Boolean(busy) || latest.status === "rendering"}
                      onChange={(e) => {
                        const layout = e.target.value as MediaLayout;
                        void saveCue(i, { layout }).then((ok) => {
                          if (ok && layout === "window") adjustCue(i);
                        });
                      }}
                      className="rounded-lg border border-white/10 bg-[#0b1220] px-2 py-1 text-xs text-white outline-none focus:border-cyan-400/60 disabled:opacity-50"
                      aria-label={`How clip ${c.clip + 1} shows`}
                    >
                      <option value="window">9:16 window</option>
                      <option value="full">Full screen</option>
                      <option value="split">Split screen</option>
                      <option value="corner">You in the corner</option>
                    </select>
                    {c.layout === "window" && cueDraft?.index !== i && (
                      <button
                        type="button"
                        onClick={() => adjustCue(i)}
                        disabled={Boolean(busy) || latest.status === "rendering"}
                        className="min-h-8 rounded-full border border-white/10 px-2.5 text-xs font-semibold text-neutral-200 hover:border-cyan-400/50 hover:text-white disabled:opacity-50"
                      >
                        ⤢ Size &amp; place
                      </button>
                    )}
                  </div>
                  {cueDraft?.index === i && (
                    <div className="mt-2 space-y-2 border-t border-white/5 pt-2">
                      <p className="text-[11px] text-neutral-400">Drag the window on the preview to move it; drag its corner dot, or use the slider, to make it bigger or smaller.</p>
                      <label className="flex items-center gap-2 text-[11px] text-neutral-300">
                        <span className="w-9 shrink-0">Size</span>
                        <input
                          type="range"
                          min={WINDOW_MIN_H}
                          max={WINDOW_MAX_H}
                          step={0.01}
                          value={cueDraft.box.h}
                          onChange={(e) => resizeCue(Number(e.target.value))}
                          className="flex-1 accent-cyan-400"
                          aria-label="Window size"
                        />
                        <span className="w-10 text-right text-neutral-400" style={NUM_FONT}>
                          {Math.round(cueDraft.box.h * 100)}%
                        </span>
                      </label>
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                        <span className="w-9 shrink-0 text-neutral-300">Spot</span>
                        {(
                          [
                            ["Left", 0],
                            ["Centre", 0.5],
                            ["Right", 1],
                          ] as const
                        ).map(([label, x]) => (
                          <button
                            key={label}
                            type="button"
                            onClick={() => {
                              const fitted = windowRect({ ...cueDraft.box, x }, vertical, FW, FH);
                              setCueDraft({ ...cueDraft, box: cleanBox({ ...cueDraft.box, x: (fitted.left + fitted.width / 2) / FW }, vertical) });
                            }}
                            className="min-h-8 rounded-full border border-white/10 px-2.5 font-semibold text-neutral-300 hover:text-white"
                          >
                            {label}
                          </button>
                        ))}
                        <span className="ml-2 text-neutral-300">Clip</span>
                        {(
                          [
                            ["fill", "Fill the window"],
                            ["fit", "Whole clip"],
                          ] as const
                        ).map(([fit, label]) => (
                          <button
                            key={fit}
                            type="button"
                            aria-pressed={cueDraft.fit === fit}
                            onClick={() => setCueDraft({ ...cueDraft, fit })}
                            className={`min-h-8 rounded-full border px-2.5 font-semibold ${cueDraft.fit === fit ? "border-cyan-400 bg-cyan-500/20 text-white" : "border-white/10 text-neutral-300 hover:text-white"}`}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void saveCue(i, { layout: "window", box: cueDraft.box, fit: cueDraft.fit })}
                          disabled={Boolean(busy)}
                          className="min-h-8 rounded-full bg-cyan-600 px-3 text-xs font-bold text-white hover:bg-cyan-500 disabled:opacity-50"
                        >
                          Save
                        </button>
                        {(latest.props!.media!.cues.length > 1) && (
                          <button
                            type="button"
                            onClick={async () => {
                              setBusy({ label: "Saving every clip's window…" });
                              const all = latest.props!.media!.cues.map((x, j) => (x.layout === "window" || j === i ? { index: j, layout: "window" as const, box: cueDraft.box, fit: cueDraft.fit } : null)).filter(Boolean);
                              const r = await send(api(`${p.id}/edit/layout`), "POST", { layout: latest.props?.overlays.layout ?? {}, media: all });
                              setBusy(null);
                              if (r.ok) {
                                setCueDraft(null);
                                onChange(r.data);
                              } else onError(r.error);
                            }}
                            disabled={Boolean(busy)}
                            className="min-h-8 rounded-full border border-white/10 px-3 text-xs font-semibold text-neutral-200 hover:text-white disabled:opacity-50"
                          >
                            Save for every window
                          </button>
                        )}
                        <button type="button" onClick={() => setCueDraft(null)} className="min-h-8 px-2 text-xs font-semibold text-neutral-500 hover:text-white">
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}
                  </div>
                ))}
              </div>
            )}

            {elements.length > 0 && (
              <div className="mt-4 space-y-1.5">
                <p className="text-[10px] font-black uppercase tracking-[0.16em] text-neutral-400">
                  On screen <span className="normal-case tracking-normal text-neutral-600">· ✎ to change the words, colors, icons or when it shows · 🗑 to take it off</span>
                </p>
                {elements.map((el, i) => {
                  const open = Boolean(editing && el.target && sameTarget(editing.target, el.target));
                  return (
                    <div key={i} className={`rounded-lg border ${open ? "border-cyan-400/40 bg-cyan-500/[0.04]" : "border-white/5 bg-white/[0.02]"}`}>
                      <div className="flex items-center">
                        <button
                          type="button"
                          onClick={() => jump(el.start)}
                          disabled={showRender || Boolean(moving)}
                          className="grid min-w-0 flex-1 grid-cols-[auto_1fr] items-baseline gap-x-2 gap-y-0.5 px-3 py-2 text-left hover:bg-white/[0.03] sm:flex sm:gap-3 sm:py-1.5"
                        >
                          <span className="shrink-0 text-[10px] font-bold text-cyan-300 sm:w-[86px]" style={NUM_FONT}>
                            {clock(el.start)}–{clock(el.end)}
                          </span>
                          <span className="shrink-0 truncate text-[10px] font-bold uppercase tracking-wide text-neutral-500 sm:w-[92px]">{el.label}</span>
                          <span className="col-span-2 min-w-0 flex-1 break-words text-[13px] text-neutral-200 sm:col-span-1">{el.text}</span>
                        </button>
                        {el.target && !rendering && (
                          <button
                            type="button"
                            onClick={() => (open ? setEditing(null) : openEditor(el.target!, el.text, el.start, el.end))}
                            className={`mr-1 flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-sm sm:mr-1.5 sm:h-7 sm:w-7 sm:rounded-md ${open ? "bg-cyan-500/20 text-white" : "text-neutral-500 hover:bg-white/10 hover:text-white"}`}
                            aria-label={`Change the ${el.label.toLowerCase()} text`}
                            title="Change the words, colors, icons or when it shows"
                          >
                            ✎
                          </button>
                        )}
                        {!rendering && (
                          <button
                            type="button"
                            onClick={() => void removeEl(el.remove, el.label)}
                            disabled={Boolean(busy) || Boolean(moving)}
                            className="mr-1 flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-neutral-500 hover:bg-rose-500/15 hover:text-rose-300 disabled:opacity-40 sm:mr-1.5 sm:h-7 sm:w-7 sm:rounded-md"
                            aria-label={`Take the ${el.label.toLowerCase()} off`}
                            title="Take it off the video (Undo last change brings it back)"
                          >
                            <SvgIcon d={SP.trash} size={14} />
                          </button>
                        )}
                      </div>

                      {open && editing && (
                        <div className="space-y-2.5 border-t border-white/5 p-3">
                          <div className="flex items-center gap-2">
                            <input
                              autoFocus
                              value={editing.text}
                              maxLength={textLimit(editing.target)}
                              onChange={(e) => setEditing({ ...editing, text: e.target.value, preview: null })}
                              onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                  e.preventDefault();
                                  void getVersions();
                                }
                                if (e.key === "Escape") setEditing(null);
                              }}
                              placeholder="Type what it should say…"
                              className="min-w-0 flex-1 rounded-lg border border-white/10 bg-black/30 px-3 py-2 text-sm text-white placeholder:text-neutral-500 focus:border-cyan-400/50 focus:outline-none"
                            />
                            <span className="shrink-0 text-[10px] text-neutral-500" style={NUM_FONT}>
                              {editing.text.length}/{textLimit(editing.target)}
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() => void applyText(editing.text)}
                              disabled={(!editing.text.trim() && !(editing.target.slot === "card" && editing.target.field === "sub")) || Boolean(busy)}
                              className="min-h-9 rounded-full bg-cyan-600 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-cyan-500 disabled:opacity-40"
                            >
                              Use mine
                            </button>
                            <button
                              type="button"
                              onClick={() => void getVersions()}
                              disabled={!editing.text.trim() || editing.loading}
                              className="min-h-9 rounded-full border border-violet-400/40 bg-violet-500/15 px-3.5 py-1.5 text-xs font-bold text-violet-100 hover:bg-violet-500/25 disabled:opacity-40"
                            >
                              ✨ {editing.options ? "New AI versions" : "AI versions of mine"}
                            </button>
                            <button type="button" onClick={() => setEditing(null)} className="px-1 text-xs font-semibold text-neutral-500 hover:text-white">
                              Cancel
                            </button>
                            <span className="text-[10px] text-neutral-600 [@media(hover:none)]:hidden">Enter = AI versions</span>
                          </div>

                          {editing.loading && (
                            <p className="flex items-center gap-2 text-xs text-violet-200">
                              <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-violet-400/20 border-t-violet-300" />
                              Claude is writing versions of yours…
                            </p>
                          )}

                          {editing.options && (
                            <div className="space-y-1.5">
                              {[{ text: editing.text, mine: true }, ...editing.options.map((o) => ({ text: o, mine: false }))].map((opt, k) => {
                                const previewing = (editing.preview ?? editing.text) === opt.text;
                                return (
                                  <div
                                    key={k}
                                    className={`flex items-center gap-2 rounded-lg border px-2.5 py-1.5 ${previewing ? "border-cyan-400/50 bg-cyan-500/10" : "border-white/10 bg-white/[0.03]"}`}
                                  >
                                    <span className={`shrink-0 rounded px-1.5 py-0.5 text-[9px] font-black uppercase tracking-wide ${opt.mine ? "bg-white/10 text-neutral-300" : "bg-violet-500/20 text-violet-200"}`}>
                                      {opt.mine ? "Yours" : "✨ AI"}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() => setEditing({ ...editing, preview: opt.mine ? null : opt.text })}
                                      className="min-w-0 flex-1 text-left text-[13px] text-white"
                                      title="Show it in the preview"
                                    >
                                      {opt.text || <span className="text-neutral-500">(empty)</span>}
                                      {opt.mine && editing.aboutYours && <span className="mt-0.5 block text-[11px] text-amber-200/90">{editing.aboutYours}</span>}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => void applyText(opt.text)}
                                      disabled={Boolean(busy)}
                                      className="min-h-8 shrink-0 rounded-full bg-white/10 px-3 py-1 text-[11px] font-bold text-white hover:bg-cyan-600 disabled:opacity-40"
                                    >
                                      Use
                                    </button>
                                  </div>
                                );
                              })}
                              <p className="text-[10px] text-neutral-400">Tap a version to see it on the video, then Use the one you want.</p>
                            </div>
                          )}

                          {/* Colors: the card and its words (just this one) */}
                          {latest.props && (() => {
                            const saved = getColors(latest.props.overlays, editing.target);
                            const changed = (saved.bg ?? null) !== (editing.colors.bg ?? null) || (saved.text ?? null) !== (editing.colors.text ?? null);
                            const t = editing.target;
                            const which =
                              t.slot === "card" ? "this card" : t.slot === "sticker" ? "this sticker" : t.slot === "rung" ? `this ${t.field}` : `the ${t.slot === "cta" ? "CTA" : t.slot}`;
                            return (
                              <div className="space-y-2.5 border-t border-white/5 pt-2.5">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="text-[10px] font-black uppercase tracking-[0.14em] text-neutral-500">Colors · just {which}</span>
                                  {(editing.colors.bg || editing.colors.text) && (
                                    <button
                                      type="button"
                                      onClick={() => setEditing((e) => (e ? { ...e, colors: {} } : e))}
                                      className="min-h-8 px-1 text-[11px] font-semibold text-neutral-500 hover:text-white"
                                    >
                                      Back to Nexli colors
                                    </button>
                                  )}
                                </div>
                                <BoxColorPicker
                                  value={editing.colors}
                                  defaults={defaultColors(latest.props.overlays, editing.target)}
                                  onChange={(colors) => setEditing((e) => (e ? { ...e, colors } : e))}
                                />
                                <button
                                  type="button"
                                  onClick={() => void saveColors()}
                                  disabled={!changed || Boolean(busy)}
                                  className="min-h-9 rounded-full bg-cyan-600 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-cyan-500 disabled:opacity-40"
                                >
                                  Save colors
                                </button>
                              </div>
                            );
                          })()}

                          {/* Animated icons with this box */}
                          {latest.props && canHaveFx(editing.target) && (() => {
                            const saved = getFx(latest.props.overlays, editing.target);
                            const changed = JSON.stringify(saved) !== JSON.stringify(editing.fx);
                            const motion = editing.fx?.motion ?? "around";
                            return (
                              <div className="space-y-2.5 border-t border-white/5 pt-2.5">
                                <span className="block text-[10px] font-black uppercase tracking-[0.14em] text-neutral-500">Animated icons</span>
                                <div className="flex flex-wrap gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => pickFx(null)}
                                    aria-pressed={!editing.fx}
                                    className={`flex min-h-9 items-center rounded-full border px-3 text-[11px] font-bold ${
                                      !editing.fx ? "border-cyan-400 bg-cyan-500/15 text-white" : "border-white/10 text-neutral-400 hover:text-white"
                                    }`}
                                  >
                                    None
                                  </button>
                                  {ICON_KINDS.map((k) => {
                                    const on = editing.fx?.icon === k;
                                    return (
                                      <button
                                        key={k}
                                        type="button"
                                        onClick={() => pickFx({ icon: k, motion })}
                                        aria-pressed={on}
                                        className={`flex min-h-9 items-center gap-1.5 rounded-full border py-1 pl-1.5 pr-3 text-[11px] font-bold ${
                                          on ? "border-cyan-400 bg-cyan-500/15 text-white" : "border-white/10 text-neutral-300 hover:bg-white/5 hover:text-white"
                                        }`}
                                      >
                                        <FxIcon kind={k} size={20} />
                                        {ICON_INFO[k].label}
                                      </button>
                                    );
                                  })}
                                </div>
                                {editing.fx && (
                                  <div className="flex w-fit rounded-full border border-white/10 bg-white/5 p-0.5 text-[11px] font-semibold">
                                    {(
                                      [
                                        ["around", "Around the card"],
                                        ["rain", "Shower over the video"],
                                      ] as const
                                    ).map(([m, label]) => (
                                      <button
                                        key={m}
                                        type="button"
                                        onClick={() => pickFx({ icon: editing.fx!.icon, motion: m })}
                                        className={`min-h-8 rounded-full px-3 py-1 ${motion === m ? "bg-white/15 text-white" : "text-neutral-400 hover:text-white"}`}
                                      >
                                        {label}
                                      </button>
                                    ))}
                                  </div>
                                )}
                                {editing.fx && (
                                  <p className="text-[10px] text-neutral-500">
                                    {motion === "rain"
                                      ? "They fall over the whole video for a few seconds as it pops in."
                                      : "They burst out of it as it pops in, then twinkle at its edges while it shows."}{" "}
                                    The preview replays it from the start.
                                  </p>
                                )}
                                <button
                                  type="button"
                                  onClick={() => void saveFx()}
                                  disabled={!changed || Boolean(busy)}
                                  className="min-h-9 rounded-full bg-cyan-600 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-cyan-500 disabled:opacity-40"
                                >
                                  {editing.fx || !saved ? "Save icons" : "Take the icons off"}
                                </button>
                              </div>
                            );
                          })()}

                          {/* Size, like Instagram's text size: the whole box scales */}
                          {sizeSlotOf(editing.target) && (() => {
                            const slot = sizeSlotOf(editing.target)!;
                            const saved = latest.props?.overlays.sizes?.[slot] ?? 1;
                            const pct = Math.round(editing.size * 100);
                            return (
                              <div className="space-y-2 border-t border-white/5 pt-2.5">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="text-[10px] font-black uppercase tracking-[0.14em] text-neutral-500">
                                    Size{slot === "stickers" ? " · every sticker" : slot === "cards" ? " · every card" : ""}
                                  </span>
                                  <span className="text-xs font-bold text-white" style={NUM_FONT}>
                                    {pct}%
                                  </span>
                                  {editing.size !== 1 && (
                                    <button
                                      type="button"
                                      onClick={() => setEditing((e) => (e ? { ...e, size: 1 } : e))}
                                      className="min-h-8 px-1 text-[11px] font-semibold text-neutral-500 hover:text-white"
                                    >
                                      Back to 100%
                                    </button>
                                  )}
                                </div>
                                <div className="flex items-center gap-3">
                                  <span className="text-xs font-black text-neutral-400" aria-hidden="true">A</span>
                                  <input
                                    type="range"
                                    min={SIZE_MIN}
                                    max={SIZE_MAX}
                                    step={0.05}
                                    value={editing.size}
                                    onChange={(e) => setEditing((x) => (x ? { ...x, size: Number(e.target.value) } : x))}
                                    className="h-9 min-w-0 flex-1 accent-cyan-500"
                                    aria-label="Text size"
                                    aria-valuetext={`${pct}%`}
                                  />
                                  <span className="text-lg font-black text-neutral-300" aria-hidden="true">A</span>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => void saveSize()}
                                  disabled={Math.abs(editing.size - saved) < 0.005 || Boolean(busy)}
                                  className="min-h-9 rounded-full bg-cyan-600 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-cyan-500 disabled:opacity-40"
                                >
                                  Save size
                                </button>
                              </div>
                            );
                          })()}

                          {/* When it shows */}
                          <div className="space-y-2 border-t border-white/5 pt-2.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-[10px] font-black uppercase tracking-[0.14em] text-neutral-500">When it shows</span>
                              <div className="flex rounded-full border border-white/10 bg-white/5 p-0.5 text-[11px] font-semibold">
                                {(["whole", "custom"] as const).map((m) => (
                                  <button
                                    key={m}
                                    type="button"
                                    onClick={() => setTiming({ mode: m })}
                                    className={`min-h-8 rounded-full px-3 py-1 ${editing.timing.mode === m ? "bg-white/15 text-white" : "text-neutral-400 hover:text-white"}`}
                                  >
                                    {m === "whole" ? "Whole video" : "Custom"}
                                  </button>
                                ))}
                              </div>
                              {draftWindow && (
                                <span className="text-[10px] text-neutral-500" style={NUM_FONT}>
                                  {clock(draftWindow.start)}–{clock(draftWindow.end)} · {(draftWindow.end - draftWindow.start).toFixed(1)}s
                                </span>
                              )}
                            </div>
                            {editing.timing.mode === "custom" && (
                              <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-xs text-neutral-400">
                                {(["start", "end"] as const).map((k) => (
                                  <label key={k} className="flex items-center gap-1.5">
                                    {k === "start" ? "From" : "To"}
                                    <input
                                      value={editing.timing[k]}
                                      onChange={(e) => setTiming({ [k]: e.target.value })}
                                      className="w-[76px] rounded-md border border-white/10 bg-black/30 px-2 py-1.5 text-center text-xs text-white focus:border-cyan-400/50 focus:outline-none"
                                      style={NUM_FONT}
                                      aria-label={k === "start" ? "Starts at" : "Ends at"}
                                    />
                                    <button
                                      type="button"
                                      onClick={() => setTiming({ [k]: clock(Math.min(D, Math.max(0, playhead.current()))) })}
                                      className="min-h-9 rounded-md border border-white/10 px-2 text-[11px] font-bold text-neutral-300 hover:bg-white/10 hover:text-white"
                                      title="Use where the video is paused"
                                    >
                                      ⟵ now
                                    </button>
                                  </label>
                                ))}
                                <span className="text-[10px] text-neutral-600">Pause the video where it should start or end, then ⟵ now.</span>
                              </div>
                            )}
                            {editing.timing.mode === "custom" && !draftWindow && (
                              <p className="text-[11px] text-rose-300">Use times like 0:02.5 or 2.5, with the end at least half a second after the start (the video is {clock(D)}).</p>
                            )}
                            {clashes.length > 0 && (
                              <p className="rounded-lg border border-amber-400/30 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-100">
                                {clashes.map((c) => `${c.label} (${clock(c.start)}–${clock(c.end)})`).join(", ")} {clashes.length > 1 ? "show" : "shows"} in the same spot
                                then, so they&apos;ll stack. Move one with ✥ Move things or shorten this. It&apos;ll still save what you chose.
                              </p>
                            )}
                            <button
                              type="button"
                              onClick={() => void saveTiming()}
                              disabled={!draftWindow || !timingChanged || Boolean(busy)}
                              className="min-h-9 rounded-full bg-cyan-600 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-cyan-500 disabled:opacity-40"
                            >
                              Save timing
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {latest.props && (
              <div className="mt-4 rounded-xl border border-white/10 bg-white/[0.02] p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-[10px] font-black uppercase tracking-[0.16em] text-neutral-400">
                    Captions{" "}
                    <span className="normal-case tracking-normal text-neutral-600">
                      {!captionsOn
                        ? "· off"
                        : chunks.length
                          ? isCreatorStyle(latest.style)
                            ? `· ${STYLE_LABEL[latest.style]} captions`
                            : `· ${chunks.length} lines${savedLook ? " · your look" : " · Nexli look"}`
                          : "· no words yet"}
                    </span>
                  </p>
                  {!rendering && (
                    <div className="flex flex-wrap gap-1.5">
                      {captionsOn && chunks.length > 0 && (
                        <>
                          {!isCreatorStyle(latest.style) && (
                          <button
                            type="button"
                            onClick={() => (captionDraft ? setCaptionDraft(null) : openLook())}
                            className={`rounded-full border px-3 py-1 text-[11px] font-bold ${captionDraft ? "border-cyan-400 bg-cyan-500/20 text-white" : "border-white/10 bg-white/5 text-neutral-300 hover:text-white"}`}
                          >
                            🎨 Change the look
                          </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setShowWords((v) => !v);
                              setLineEdit(null);
                            }}
                            className={`rounded-full border px-3 py-1 text-[11px] font-bold ${showWords ? "border-cyan-400 bg-cyan-500/20 text-white" : "border-white/10 bg-white/5 text-neutral-300 hover:text-white"}`}
                          >
                            ✎ Edit the words
                          </button>
                        </>
                      )}
                      {captionsOn && chunks.length > 0 ? (
                        <button
                          type="button"
                          onClick={() => void switchCaptions(false)}
                          disabled={Boolean(busy)}
                          className="rounded-full border border-white/10 bg-white/5 px-3 py-1 text-[11px] font-bold text-neutral-400 hover:text-white disabled:opacity-40"
                        >
                          Turn off
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => void switchCaptions(true)}
                          disabled={Boolean(busy)}
                          className="rounded-full bg-cyan-600 px-3.5 py-1 text-[11px] font-bold text-white hover:bg-cyan-500 disabled:opacity-40"
                        >
                          {captionsOn ? "Make captions" : "Turn captions on"}
                        </button>
                      )}
                    </div>
                  )}
                </div>
                {captionsOn && chunks.length === 0 && (
                  <p className="mt-2 text-[11px] leading-relaxed text-amber-200">
                    This edit has no caption words, so nothing shows on the video. Make captions listens to the cut and puts them on.
                  </p>
                )}
                {!captionsOn && latest.style === "pov" && (
                  <p className="mt-2 text-[11px] leading-relaxed text-neutral-400">Organic / POV runs without captions. Turning them on switches this edit to “Your way” and keeps the stickers.</p>
                )}

                {captionDraft && (
                  <div className="mt-3 space-y-3">
                    <div className="flex flex-wrap gap-1.5">
                      {LOOK_PRESETS.map((pr) => {
                        const on = JSON.stringify(plainLook(captionDraft)) === JSON.stringify(plainLook(pr.look));
                        return (
                          <button
                            key={pr.label}
                            type="button"
                            onClick={() => setCaptionDraft({ ...pr.look })}
                            className={`rounded-lg border px-3 py-1.5 text-xs font-bold ${on ? "border-cyan-400 bg-cyan-500/15 text-white" : "border-white/10 bg-white/[0.04] text-neutral-300 hover:text-white"}`}
                          >
                            {pr.label}
                          </button>
                        );
                      })}
                    </div>
                    <div className="grid gap-2 sm:grid-cols-2">
                      {LOOK_OPTIONS.map((opt) => {
                        const current = captionDraft[opt.key] ?? LOOK_DEFAULT[opt.key];
                        return (
                          <div key={opt.key} className="flex flex-col items-start gap-1 sm:flex-row sm:items-center sm:justify-between sm:gap-2">
                            <span className="text-[11px] text-neutral-400">{opt.label}</span>
                            <div className="flex flex-wrap rounded-2xl border border-white/10 bg-white/5 p-0.5 text-[11px] font-semibold sm:rounded-full">
                              {opt.values.map((val) => (
                                <button
                                  key={String(val.v)}
                                  type="button"
                                  onClick={() => setCaptionDraft({ ...captionDraft, [opt.key]: val.v })}
                                  className={`min-h-8 rounded-full px-3 py-0.5 sm:min-h-0 sm:px-2.5 ${current === val.v ? "bg-white/15 text-white" : "text-neutral-400 hover:text-white"}`}
                                >
                                  {val.label}
                                </button>
                              ))}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                    <p className="text-[10px] text-neutral-400">The preview shows it as you click. Nexli is the rulebook look (3 words, ALL CAPS, brand gradient).</p>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void saveLook()}
                        disabled={!lookChanged || Boolean(busy)}
                        className="min-h-9 rounded-full bg-cyan-600 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-cyan-500 disabled:opacity-40"
                      >
                        Save look
                      </button>
                      <button type="button" onClick={() => setCaptionDraft(null)} className="px-1 text-xs font-semibold text-neutral-500 hover:text-white">
                        Cancel
                      </button>
                    </div>
                  </div>
                )}

                {showWords && (
                  <div className="mt-3 space-y-2">
                    <div className="flex flex-wrap gap-1.5">
                      {chunks.map((c, i) => {
                        const open = lineEdit?.from === c.from;
                        return (
                          <button
                            key={`${c.from}-${i}`}
                            type="button"
                            onClick={() => {
                              setView("preview");
                              still(c.start + 0.1);
                              setLineEdit(open ? null : { from: c.from, to: c.to, text: c.text });
                            }}
                            className={`rounded-md px-2 py-1 text-left text-[11px] font-bold ${open ? "bg-cyan-500/25 text-white ring-1 ring-cyan-400" : "bg-white/[0.04] text-neutral-200 hover:bg-cyan-500/15 hover:text-white"}`}
                            style={NUM_FONT}
                          >
                            <span className="mr-1 text-neutral-500">{clock(c.start)}</span>
                            {c.text}
                          </button>
                        );
                      })}
                    </div>
                    {lineEdit && (
                      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-cyan-400/30 bg-cyan-500/[0.05] p-2">
                        <input
                          autoFocus
                          value={lineEdit.text}
                          onChange={(e) => setLineEdit({ ...lineEdit, text: e.target.value })}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              void saveLine();
                            }
                            if (e.key === "Escape") setLineEdit(null);
                          }}
                          className="min-w-0 flex-1 rounded-md border border-white/10 bg-black/30 px-2.5 py-1.5 text-sm uppercase text-white focus:border-cyan-400/50 focus:outline-none"
                          aria-label="Caption words"
                        />
                        <button
                          type="button"
                          onClick={() => void saveLine()}
                          disabled={Boolean(busy)}
                          className="rounded-full bg-cyan-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-cyan-500 disabled:opacity-40"
                        >
                          Save
                        </button>
                        <button type="button" onClick={() => setLineEdit(null)} className="px-1 text-xs font-semibold text-neutral-500 hover:text-white">
                          Cancel
                        </button>
                        <p className="w-full text-[10px] text-neutral-400">
                          The new words keep this line&apos;s timing. Leave it empty to take these words out of the captions (the audio stays).
                        </p>
                      </div>
                    )}
                    {!lineEdit && <p className="text-[10px] text-neutral-400">Click a line to jump there and retype it.</p>}
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </AssistantCard>

      {busy && <ThinkingCard accent="cyan" label={busy.label} detail={busy.detail} />}
    </div>
  );
}

/** A tiny drawing of each style's layout, for the picker. */
/** The new way's looks, drawn small. */
function NewStyleMock({ style }: { style: NewStyle }) {
  if (style === "comparison")
    return (
      <div className="relative h-[92px] w-[52px] shrink-0 overflow-hidden rounded-lg border border-white/15 bg-gradient-to-b from-[#3a2a1f] to-[#0e0b12]">
        <div className="absolute bottom-0 left-1/2 h-[40%] w-[60%] -translate-x-1/2 rounded-t-full bg-slate-400/40" />
        <div className="absolute bottom-[38%] left-1/2 aspect-square w-[34%] -translate-x-1/2 rounded-full bg-slate-300/50" />
        <div className="absolute inset-x-2 top-[10%] flex h-[16px] items-center justify-center rounded-[4px] border border-white/40 bg-white/20 text-[7px] font-black text-white">$10M</div>
        <div className="absolute inset-x-1 top-[66%] text-center leading-none">
          <div className="text-[5px] font-semibold text-white">the $1M firm</div>
          <div className="bg-gradient-to-r from-sky-300 via-cyan-400 to-teal-300 bg-clip-text text-[9px] font-black text-transparent">vs $10M</div>
        </div>
      </div>
    );
  if (style === "mix")
    return (
      <div className="relative h-[92px] w-[52px] shrink-0 overflow-hidden rounded-lg border border-white/15 bg-gradient-to-b from-[#3a2a1f] to-[#0e0b12]">
        <div className="absolute bottom-0 left-[8%] h-[40%] w-[46%] rounded-t-full bg-slate-400/40" />
        <div className="absolute bottom-[38%] left-[18%] aspect-square w-[26%] rounded-full bg-slate-300/50" />
        <div className="absolute -right-2 top-2 h-[46px] w-[34px] rotate-6 rounded bg-white shadow-md">
          <div className="absolute bottom-2 left-2 flex items-end gap-[2px]">
            <div className="h-[3px] w-[5px] rounded-sm bg-blue-500" />
            <div className="h-[16px] w-[5px] rounded-sm bg-gradient-to-b from-blue-500 to-cyan-500" />
          </div>
        </div>
        <div className="absolute inset-x-1 top-[60%] text-center leading-none">
          <div className="text-[5px] font-semibold text-white">I know exactly</div>
          <div className="bg-gradient-to-r from-sky-300 via-cyan-400 to-teal-300 bg-clip-text text-[9px] font-black text-transparent">up at night</div>
        </div>
      </div>
    );
  if (style === "keynote")
    return (
      <div className="relative h-[92px] w-[52px] shrink-0 overflow-hidden rounded-lg border border-white/15 bg-gradient-to-br from-[#E9E8F0] to-[#F7F7FA]">
        <div className="absolute -left-2 top-3 h-[78px] w-[64px] -rotate-6 rounded bg-white shadow-md">
          <div className="ml-3 mt-2 h-[3px] w-6 rounded bg-slate-400/70" />
          <div className="ml-3 mt-1 text-[13px] font-black leading-none text-slate-900">$50K</div>
          <div className="absolute bottom-3 left-3 flex items-end gap-[3px]">
            <div className="h-[3px] w-[7px] rounded-sm bg-blue-500" />
            <div className="h-[10px] w-[7px] rounded-sm bg-blue-500" />
            <div className="h-[26px] w-[7px] rounded-sm bg-gradient-to-b from-blue-500 to-cyan-500" />
          </div>
        </div>
      </div>
    );
  return (
    <div className="relative h-[92px] w-[52px] shrink-0 overflow-hidden rounded-lg border border-white/15 bg-gradient-to-b from-[#3a2a1f] to-[#0e0b12]">
      <div className="absolute bottom-0 left-1/2 h-[40%] w-[60%] -translate-x-1/2 rounded-t-full bg-slate-400/40" />
      <div className="absolute bottom-[38%] left-1/2 aspect-square w-[34%] -translate-x-1/2 rounded-full bg-slate-300/50" />
      <div className="absolute inset-x-1 top-[56%] text-center leading-none">
        <div className="text-[5px] font-semibold text-white">I know exactly</div>
        <div className="bg-gradient-to-r from-sky-300 via-cyan-400 to-teal-300 bg-clip-text text-[9px] font-black text-transparent">up at night</div>
      </div>
      <div className="absolute inset-x-2 top-[22%] h-[14px] rounded-[4px] border border-white/40 bg-white/20" />
    </div>
  );
}

function StyleMock({ style }: { style: EditStyle }) {
  const wide = style === "vsl";
  const people = style === "ladder" ? [22, 50, 78] : [50];
  const captions = (
    <div className="absolute bottom-[14%] left-1/2 flex -translate-x-1/2 gap-[2px]">
      <span className="h-[3px] w-2 rounded bg-white" />
      <span className="h-[3px] w-2.5 rounded bg-gradient-to-r from-blue-500 to-cyan-400" />
      <span className="h-[3px] w-2 rounded bg-white/50" />
    </div>
  );
  return (
    <div
      className={`relative shrink-0 self-center overflow-hidden rounded-lg border border-white/10 bg-gradient-to-b from-slate-600 to-slate-900 ${wide ? "h-[56px] w-[100px]" : "h-[100px] w-[56px]"}`}
      aria-hidden="true"
    >
      {people.map((x) => (
        <div key={x}>
          <div className="absolute bottom-0 h-[42%] -translate-x-1/2 rounded-t-full bg-slate-400/50" style={{ left: `${x}%`, width: style === "ladder" ? "24%" : wide ? "26%" : "52%" }} />
          <div className="absolute -translate-x-1/2 rounded-full bg-slate-300/60" style={{ left: `${x}%`, bottom: "40%", width: style === "ladder" ? "13%" : wide ? "12%" : "26%", aspectRatio: "1" }} />
        </div>
      ))}
      {style === "solo" && (
        <>
          <div className="absolute left-[12%] right-[12%] top-[16%] h-[8%] rounded-sm bg-white" />
          {captions}
        </>
      )}
      {style === "pov" && (
        <>
          <div className="absolute inset-x-0 top-0 h-1/3 bg-gradient-to-b from-black/30 to-transparent" />
          <div className="absolute left-[14%] right-[14%] top-[24%] space-y-[2px] rounded-[3px] bg-white px-1 py-[3px]">
            <div className="h-[2px] w-full rounded bg-black/80" />
            <div className="h-[2px] w-2/3 rounded bg-black/80" />
          </div>
        </>
      )}
      {style === "vsl" && (
        <>
          <div className="absolute left-[5%] top-[26%] w-[30%] space-y-[3px] rounded-[3px] bg-[#0a0e1e]/95 p-[4px]">
            <div className="h-[2px] w-full rounded bg-cyan-400" />
            <div className="h-[2px] w-2/3 rounded bg-white/70" />
          </div>
          {captions}
        </>
      )}
      {style === "ladder" && (
        <>
          <div className="absolute left-[12%] right-[12%] top-[12%] h-[7%] rounded-sm bg-white" />
          {people.map((x) => (
            <div key={x} className="absolute top-[24%] h-[6%] w-[18%] -translate-x-1/2 rounded-full bg-emerald-500" style={{ left: `${x}%` }} />
          ))}
          <div className="absolute left-[10%] right-[10%] top-[50%] h-[6%] rounded-sm bg-gradient-to-r from-red-600 to-red-800" />
          {captions}
        </>
      )}
    </div>
  );
}
