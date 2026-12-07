/**
 * Your screen recording beside you (Dec 7 2026, Marcel: a VSL he recorded
 * himself while writing on his tablet — "I need this video to be in
 * alignment with the screen record … a split screen, me in the corner").
 *
 * The recording plays in sync with your camera video, through the same
 * auto-cut (fillers out, pauses tightened, 1.2×), so the ink lands as your
 * hand moves. While it shows, you move into a corner bubble, a column beside
 * it, or off screen; between its spans you're full screen as usual.
 *
 * Pure and shared by the portal and the Remotion bundle (relative imports
 * only). Spans are seconds of your camera video (the upload), so they
 * survive a change of auto-cut; the composition maps them onto the cut.
 */

import type { PlateCut } from "./cut";

/** corner = the screen big, you in a bubble · side = the screen with you in a column beside it · screen = the screen alone (your voice carries on). */
export type ScreenLayout = "corner" | "side" | "screen";
export const SCREEN_LAYOUTS: readonly ScreenLayout[] = ["corner", "side", "screen"];

/** Where your bubble sits in the corner layout (and which side your column takes in the side layout: l = left). */
export type ScreenCorner = "br" | "bl" | "tr" | "tl";
export const SCREEN_CORNERS: readonly ScreenCorner[] = ["br", "bl", "tr", "tl"];

/** One stretch with the screen on, in seconds of your camera video. */
export interface ScreenSpan {
  from: number;
  to: number;
  layout: ScreenLayout;
}

export interface ScreenTrack {
  /** The screen recording (signed when previewed or rendered). */
  src: string;
  /** Its width ÷ height. */
  aspect: number;
  /** The moment of your camera video (seconds) its first frame was recorded at; negative = it started first. */
  offsetS: number;
  /** Its length in seconds. */
  lengthS: number;
  /** In order, never overlapping. */
  spans: ScreenSpan[];
  /** Absence = bottom right. */
  corner?: ScreenCorner;
  /** Where your face is in your camera video (fractions of its width and height). Absence = the middle, a little high. */
  me?: { x: number; y: number };
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A span on the composition's timeline (seconds of the cut). */
export interface CutSpan {
  start: number;
  end: number;
  layout: ScreenLayout;
}

/** Seconds each move between you full screen and the screen takes. */
export const SCREEN_EASE = 0.45;
/** A span shorter than this on the cut isn't shown. */
const MIN_SPAN = 0.6;

const DEFAULT_ME = { x: 0.5, y: 0.42 };

// ---------------------------------------------------------------- time

/** Each kept part's start on the cut (exact), as cut.ts places them. */
function starts(cut: PlateCut): number[] {
  const out: number[] = [];
  let t = 0;
  for (const s of cut.segments) {
    out.push(t);
    t += (s.end - s.start) / cut.speed;
  }
  return out;
}

/** The moment of the cut a moment of your camera video lands on (a cut-out moment moves to where the video picks up again). */
function onCut(t: number, cut: PlateCut | undefined): number {
  if (!cut) return t;
  const at = starts(cut);
  for (let i = 0; i < cut.segments.length; i++) {
    const s = cut.segments[i];
    if (t <= s.end) return at[i] + (Math.max(t, s.start) - s.start) / cut.speed;
  }
  const last = cut.segments.length - 1;
  return last >= 0 ? at[last] + (cut.segments[last].end - cut.segments[last].start) / cut.speed : 0;
}

/** The spans on the cut's timeline, in order, clipped to the video and to each other. */
export function screenSpansOnCut(spans: ScreenSpan[], cut: PlateCut | undefined, durationS: number): CutSpan[] {
  const out: CutSpan[] = [];
  for (const s of [...spans].sort((a, b) => a.from - b.from)) {
    let start = Math.max(0, onCut(s.from, cut));
    const end = Math.min(durationS, onCut(s.to, cut));
    const prev = out[out.length - 1];
    if (prev && start < prev.end) start = prev.end;
    if (end - start < MIN_SPAN) continue;
    // Spans that meet with the same look run on as one.
    if (prev && prev.layout === s.layout && start - prev.end < 0.05) prev.end = end;
    else out.push({ start, end, layout: s.layout });
  }
  return out;
}

/** One stretch of the screen recording on the composition (frames), like the cut's own parts. */
export interface ScreenPiece {
  from: number;
  frames: number;
  /** Where it starts in the screen recording, in frames at the composition's fps (OffthreadVideo trimBefore). */
  trimBefore: number;
}

/**
 * The screen recording's parts inside one span: wherever the cut keeps your
 * camera video, the screen recording at the same moment (the sync offset
 * applied), at the cut's speed. Before it started or after it ended: nothing.
 */
export function screenPieces(
  cut: PlateCut | undefined,
  durationS: number,
  track: Pick<ScreenTrack, "offsetS" | "lengthS">,
  span: { start: number; end: number },
  fps: number
): ScreenPiece[] {
  const segments = cut ? cut.segments : [{ start: 0, end: durationS }];
  const speed = cut ? cut.speed : 1;
  const out: ScreenPiece[] = [];
  let t = 0;
  for (const seg of segments) {
    const len = (seg.end - seg.start) / speed;
    let a = Math.max(t, span.start);
    let b = Math.min(t + len, span.end);
    if (b > a + 1e-3) {
      let screenAt = seg.start + (a - t) * speed - track.offsetS;
      // The recording hadn't started yet: begin where it does.
      if (screenAt < 0) {
        a += -screenAt / speed;
        screenAt = 0;
      }
      // …and stop where it ends.
      b = Math.min(b, a + Math.max(0, track.lengthS - screenAt) / speed);
      const from = Math.round(a * fps);
      const to = Math.round(b * fps);
      if (to > from) out.push({ from, frames: to - from, trimBefore: Math.max(0, Math.round(screenAt * fps)) });
    }
    t += len;
  }
  return out;
}

// ---------------------------------------------------------------- layout

/** Where things sit with the screen on, for one layout. */
export interface ScreenLook {
  /** The screen recording's box. */
  screen: Rect;
  /** Your window (null = you're off screen), and the part of your camera video it shows (frame pixels). */
  me: Rect | null;
  crop: Rect | null;
  /** The captions' band under the screen: its centre line, its left and right edges, and a type scale. */
  captions: { y: number; left: number; right: number; scale: number };
}

export interface LookOptions {
  /** Captions on: a band is kept for them under the screen. */
  captions: boolean;
  /** The captions' size set by hand (1 = the style's): bigger captions get a taller band. Absence = 1. */
  captionScale?: number;
  /** A title banner on top: the screen starts below it. */
  titled: boolean;
  corner?: ScreenCorner;
  me?: { x: number; y: number };
  /** The part of the frame that's seen (a vertical video's 4:5 feed version shows only its middle). */
  band?: { top: number; bottom: number };
}

const clampTo = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** The part of the frame (W×H) to show in a window of this shape: around your face, as big as fits, kept inside the frame. */
function cropFor(W: number, H: number, shape: number, heightShare: number, me: { x: number; y: number }, below: number): Rect {
  let h = H * heightShare;
  let w = h * shape;
  if (w > W) {
    w = W;
    h = w / shape;
  }
  // Centre a little under the face (head and shoulders), kept inside the frame.
  const cx = clampTo(me.x * W, w / 2, W - w / 2);
  const cy = clampTo(me.y * H + below * h, h / 2, H - h / 2);
  return { x: cx - w / 2, y: cy - h / 2, w, h };
}

function fit(box: Rect, aspect: number): Rect {
  const w = Math.min(box.w, box.h * aspect);
  const h = w / aspect;
  return { x: box.x + (box.w - w) / 2, y: box.y + (box.h - h) / 2, w, h };
}

/** Where the screen, you and the captions sit for a layout in a W×H frame. */
export function screenLook(layout: ScreenLayout, W: number, H: number, aspect: number, o: LookOptions): ScreenLook {
  const me = o.me ?? DEFAULT_ME;
  const corner = o.corner ?? "br";
  const left = corner === "bl" || corner === "tl";
  const topCorner = corner === "tr" || corner === "tl";
  const a = aspect > 0 && Number.isFinite(aspect) ? aspect : 16 / 9;

  if (W > H) {
    // 16:9: the screen as big as it can be, the captions in a band underneath.
    const M = 28;
    const G = 28;
    const bandH = o.captions ? Math.round(152 * Math.min(1.6, Math.max(1, o.captionScale ?? 1))) : 0;
    const top = o.titled ? 150 : M;
    const bottom = H - M - bandH;
    const availH = bottom - top;
    const capY = H - M - bandH / 2;
    if (layout === "side") {
      // You in a column, the screen beside it as big as fits.
      const meW = clampTo(W - 2 * M - G - availH * a, 520, 760);
      const areaW = W - 2 * M - G - meW;
      const areaX = left ? M + meW + G : M;
      const screen = fit({ x: areaX, y: top, w: areaW, h: availH }, a);
      const meRect = { x: left ? M : W - M - meW, y: M, w: meW, h: H - 2 * M };
      return {
        screen,
        me: meRect,
        crop: cropFor(W, H, meRect.w / meRect.h, 1, me, 0.08),
        captions: { y: capY, left: areaX, right: areaX + areaW, scale: 0.68 },
      };
    }
    if (layout === "screen") {
      const screen = fit({ x: M, y: top, w: W - 2 * M, h: availH }, a);
      return { screen, me: null, crop: null, captions: { y: capY, left: Math.max(M, screen.x), right: Math.min(W - M, screen.x + screen.w), scale: 0.68 } };
    }
    // corner: you in a bubble; with room beside the screen it moves over so you don't cover it.
    const bw = 330;
    const bh = Math.round(bw * 1.25);
    const sw = Math.min(W - 2 * M, availH * a);
    const roomBeside = W - 2 * M - sw >= bw + G;
    const screen = roomBeside
      ? fit({ x: left ? M + bw + G : M, y: top, w: W - 2 * M - bw - G, h: availH }, a)
      : fit({ x: M, y: top, w: W - 2 * M, h: availH }, a);
    const meRect = { x: left ? M : W - M - bw, y: topCorner ? top : H - M - bh, w: bw, h: bh };
    // The captions run under the screen, clear of a bubble at the bottom.
    let capL = Math.max(M, screen.x);
    let capR = Math.min(W - M, screen.x + screen.w);
    if (!topCorner) {
      if (left) capL = Math.max(capL, meRect.x + meRect.w + G);
      else capR = Math.min(capR, meRect.x - G);
    }
    return { screen, me: meRect, crop: cropFor(W, H, bw / bh, 0.62, me, 0.12), captions: { y: capY, left: capL, right: capR, scale: 0.68 } };
  }

  // Vertical: the screen across the top of the seen part, you underneath (or in a bubble), the captions between.
  const bandTop = o.band?.top ?? 0;
  const bandBottom = o.band?.bottom ?? H;
  const M = 36;
  const G = 24;
  // Below the app's own buttons at the top (and a title, when there is one).
  const top = bandTop + (o.titled ? 320 : 250);
  const screenW = W - 2 * M;
  const maxScreenH = (bandBottom - top) * 0.55;
  const screen = fit({ x: M, y: top, w: screenW, h: maxScreenH }, a);
  screen.y = top;
  const below = screen.y + screen.h + G;
  if (layout === "side") {
    const meRect = { x: M, y: below, w: W - 2 * M, h: Math.max(200, bandBottom - 120 - below) };
    return {
      screen,
      me: meRect,
      crop: cropFor(W, H, meRect.w / meRect.h, 0.7, me, 0.05),
      captions: { y: meRect.y + meRect.h - 110, left: M, right: W - M, scale: 0.78 },
    };
  }
  if (layout === "screen") {
    return { screen, me: null, crop: null, captions: { y: below + 120, left: M, right: W - M, scale: 0.78 } };
  }
  const bw = 360;
  const bh = Math.round(bw * 1.25);
  const meRect = { x: left ? M : W - M - bw, y: Math.max(below + 200, bandBottom - 200 - bh), w: bw, h: bh };
  return { screen, me: meRect, crop: cropFor(W, H, bw / bh, 0.4, me, 0.06), captions: { y: below + 110, left: M, right: W - M, scale: 0.78 } };
}

// ---------------------------------------------------------------- the moment

const lerp = (a: number, b: number, q: number) => a + (b - a) * q;
export const lerpRect = (a: Rect, b: Rect, q: number): Rect => ({ x: lerp(a.x, b.x, q), y: lerp(a.y, b.y, q), w: lerp(a.w, b.w, q), h: lerp(a.h, b.h, q) });
const smooth = (x: number) => {
  const c = Math.min(1, Math.max(0, x));
  return c * c * (3 - 2 * c);
};

/**
 * Where everything is at one moment of the cut. `on` 0 = you full screen
 * (nothing to draw), 1 = the layout; in between, a move. `look` is the
 * layout being shown (between two spans that meet, a blend of both).
 */
export interface ScreenMoment {
  on: number;
  look: ScreenLook;
  /** How much of you shows (the "screen" layout fades you out). */
  meOpacity: number;
  /** The captions' band applies (the screen is mostly on). */
  band: boolean;
}

export function screenMoment(t: number, spans: CutSpan[], lookOf: (layout: ScreenLayout) => ScreenLook): ScreenMoment | null {
  const E = SCREEN_EASE;
  for (let i = 0; i < spans.length; i++) {
    const s = spans[i];
    const prev = spans[i - 1];
    const next = spans[i + 1];
    const meetsPrev = Boolean(prev && s.start - prev.end < 0.05);
    const meetsNext = Boolean(next && next.start - s.end < 0.05);
    if (t < s.start - (meetsPrev ? E / 2 : 0) || t >= s.end + (meetsNext ? E / 2 : 0)) continue;
    const look = lookOf(s.layout);
    // A span that meets the next with another look: blend across the join.
    if (meetsNext && next && t >= s.end - E / 2) {
      if (next.layout === s.layout) return { on: 1, look, meOpacity: look.me ? 1 : 0, band: true };
      const q = smooth((t - (s.end - E / 2)) / E);
      return blend(look, lookOf(next.layout), q);
    }
    if (meetsPrev && prev && t < s.start + E / 2) {
      if (prev.layout === s.layout) return { on: 1, look, meOpacity: look.me ? 1 : 0, band: true };
      const q = smooth((t - (s.start - E / 2)) / E);
      return blend(lookOf(prev.layout), look, q);
    }
    let on = 1;
    if (!meetsPrev) on = Math.min(on, smooth((t - s.start) / E));
    if (!meetsNext) on = Math.min(on, smooth((s.end - t) / E));
    return { on, look, meOpacity: look.me ? 1 : 1 - on, band: on > 0.5 };
  }
  return null;
}

function blend(a: ScreenLook, b: ScreenLook, q: number): ScreenMoment {
  const me = a.me && b.me ? lerpRect(a.me, b.me, q) : (q < 0.5 ? a.me : b.me) ?? a.me ?? b.me;
  const crop = a.crop && b.crop ? lerpRect(a.crop, b.crop, q) : (q < 0.5 ? a.crop : b.crop) ?? a.crop ?? b.crop;
  const meOpacity = a.me && b.me ? 1 : a.me ? 1 - q : b.me ? q : 0;
  const capA = a.captions;
  const capB = b.captions;
  return {
    on: 1,
    look: {
      screen: lerpRect(a.screen, b.screen, q),
      me,
      crop,
      captions: q < 0.5 ? capA : capB,
    },
    meOpacity,
    band: true,
  };
}
