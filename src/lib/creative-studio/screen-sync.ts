import type { CreatorPlan } from "@/remotion/creator/plan";
import type { ScreenLayout, ScreenSpan } from "@/remotion/screen";

/**
 * Your screen recording and your camera video, lined up (Dec 7 2026): pure
 * maths, shared by the server and the tests.
 *
 * - By voice: when the tablet's mic heard you too, Scribe's words in both
 *   recordings vote for how far apart they started.
 * - Writing: the screen recording sampled twice a second; where the picture
 *   changes (ink going down, a page turning) you're writing, and the screen
 *   shows from just before until a few seconds after.
 *
 * Times: the screen recording's own seconds, or your camera video's (the
 * upload, before any auto-cut). offsetS = the camera moment the recording's
 * first frame was recorded at.
 */

type Timed = { text: string; start: number };

const norm = (w: string) =>
  w
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9$%]/g, "");

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const r3 = (n: number) => Math.round(n * 1000) / 1000;

/** The densest run of values within `width` of each other (values sorted). */
function densest(values: number[], width: number): { count: number; lo: number; hi: number } {
  let best = { count: 0, lo: 0, hi: -1 };
  let j = 0;
  for (let i = 0; i < values.length; i++) {
    while (values[i] - values[j] > width) j++;
    if (i - j + 1 > best.count) best = { count: i - j + 1, lo: j, hi: i };
  }
  return best;
}

export interface VoiceMatch {
  offsetS: number;
  /** Three-word runs that agreed, of the runs in the screen recording. */
  matched: number;
  of: number;
}

/**
 * How far apart the two recordings started, from what you said in both: the
 * same three words in a row vote for the gap between them; the strongest
 * cluster must clearly beat any other, then each word next to its twin at
 * that gap refines it. Null when it isn't clear (no sound, too few words).
 */
export function matchOffset(camera: Timed[], screen: Timed[]): VoiceMatch | null {
  const cam = camera.map((w) => ({ k: norm(w.text), t: w.start })).filter((w) => w.k);
  const scr = screen.map((w) => ({ k: norm(w.text), t: w.start })).filter((w) => w.k);
  if (cam.length < 6 || scr.length < 6) return null;
  const tri = (ws: { k: string }[], i: number) => `${ws[i].k} ${ws[i + 1].k} ${ws[i + 2].k}`;
  const camAt = new Map<string, number[]>();
  for (let i = 0; i + 2 < cam.length; i++) {
    const key = tri(cam, i);
    const list = camAt.get(key);
    if (list) list.push(cam[i].t);
    else camAt.set(key, [cam[i].t]);
  }
  const votes: number[] = [];
  let grams = 0;
  for (let i = 0; i + 2 < scr.length; i++) {
    grams++;
    const at = camAt.get(tri(scr, i));
    // A phrase said many times can't tell us where we are.
    if (!at || at.length > 3) continue;
    for (const t of at) votes.push(t - scr[i].t);
  }
  if (votes.length < 5) return null;
  votes.sort((a, b) => a - b);
  const best = densest(votes, 0.5);
  const peak = median(votes.slice(best.lo, best.hi + 1));
  // Any other cluster, a second or more away, must be clearly weaker.
  const others = votes.filter((v) => Math.abs(v - peak) > 1);
  const second = others.length ? densest(others, 0.5).count : 0;
  if (best.count < 5 || best.count < second * 2.5) return null;

  // Refine with single words: each one beside its twin at that gap.
  const near: number[] = [];
  let j = 0;
  for (const w of scr) {
    const want = w.t + peak;
    while (j < cam.length && cam[j].t < want - 0.35) j++;
    for (let k = j; k < cam.length && cam[k].t <= want + 0.35; k++) {
      if (cam[k].k === w.k) {
        near.push(cam[k].t - w.t);
        break;
      }
    }
  }
  return { offsetS: r3(near.length >= 5 ? median(near) : peak), matched: best.count, of: grams };
}

// ---------------------------------------------------------------- writing

/** Seconds between samples of the screen recording, and the sample's size (grayscale). */
export const ACTIVITY_STEP = 0.5;
export const ACTIVITY_W = 320;
export const ACTIVITY_H = 240;

/**
 * How much of the screen changed between two samples: the share of pixels
 * that moved by more than a little. The top strip (the status bar's clock)
 * and the bottom edge (the home bar) don't count.
 */
export function changeScore(prev: Uint8Array, cur: Uint8Array, w = ACTIVITY_W, h = ACTIVITY_H): number {
  const y0 = Math.round(h * 0.06);
  const y1 = Math.round(h * 0.97);
  let n = 0;
  for (let y = y0; y < y1; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      const d = cur[row + x] - prev[row + x];
      if (d > 24 || d < -24) n++;
    }
  }
  return n / ((y1 - y0) * w);
}

/** The writing rules: what counts as a change, and how a stretch of writing is padded and joined. */
export const WRITING = {
  /**
   * A sample counts when at least this share of the screen changed. Pen
   * strokes, sampled at 320×240, change ~0.02–0.15% of it each half second
   * (a still screen: 0); this is about six pixels.
   */
  threshold: 0.00008,
  /** Bursts of writing this close together are one stretch (you write, talk a moment, write again). */
  joinS: 8,
  /** The screen comes up this long before the first stroke… */
  leadS: 1.2,
  /** …and stays this long after the last one, while you talk about it. */
  tailS: 3.5,
  /** Stretches this close after padding run on as one (no flicking back to you for a moment). */
  mergeS: 5,
  /** Shorter stretches aren't worth a move. */
  minS: 2.5,
};

/** The stretches of writing in the screen recording (its own seconds), from its change scores. */
export function writingStretches(scores: number[], step = ACTIVITY_STEP, lengthS = scores.length * step): { start: number; end: number }[] {
  const T = WRITING.threshold;
  const active: number[] = [];
  scores.forEach((s, i) => {
    if (!(s > T)) return;
    // A lone change (a notification sliding in, a page flick) isn't writing: writing keeps changing the screen.
    if (scores.some((o, k) => k !== i && Math.abs(k - i) <= 2 && o > T)) active.push(i);
  });
  const groups: { start: number; end: number }[] = [];
  for (const i of active) {
    const t = i * step;
    const g = groups[groups.length - 1];
    if (g && t - g.end <= WRITING.joinS) g.end = t;
    // The change happened between the sample before and this one.
    else groups.push({ start: Math.max(0, t - step), end: t });
  }
  const padded: { start: number; end: number }[] = [];
  for (const g of groups) {
    const s = { start: Math.max(0, g.start - WRITING.leadS), end: Math.min(lengthS, g.end + WRITING.tailS) };
    const last = padded[padded.length - 1];
    if (last && s.start - last.end < WRITING.mergeS) last.end = Math.max(last.end, s.end);
    else padded.push(s);
  }
  return padded.filter((s) => s.end - s.start >= WRITING.minS).map((s) => ({ start: r3(s.start), end: r3(s.end) }));
}

/** Screen-recording seconds → spans on your camera video, clipped to it. */
function toCamera(stretches: { start: number; end: number }[], offsetS: number, cameraS: number, layout: ScreenLayout): ScreenSpan[] {
  return stretches
    .map((s) => ({ from: r3(Math.max(0, s.start + offsetS)), to: r3(Math.min(cameraS, s.end + offsetS)), layout }))
    .filter((s) => s.to - s.from >= 1);
}

/** The screen on while you write (and a few seconds either side), you full screen otherwise. */
export function writingSpans(scores: number[], offsetS: number, lengthS: number, cameraS: number, layout: ScreenLayout, step = ACTIVITY_STEP): ScreenSpan[] {
  return toCamera(writingStretches(scores, step, lengthS), offsetS, cameraS, layout);
}

/** The screen on for as long as both recordings run. */
export function wholeSpan(offsetS: number, lengthS: number, cameraS: number, layout: ScreenLayout): ScreenSpan[] {
  return toCamera([{ start: 0, end: lengthS }], offsetS, cameraS, layout);
}

/** The closing call to action wins: the screen gives way to you there (a camera second). */
export function trimSpansAt(spans: ScreenSpan[], at: number | null): ScreenSpan[] {
  if (at === null) return spans;
  return spans.map((s) => (s.to > at ? { ...s, to: r3(at) } : s)).filter((s) => s.to - s.from >= 1);
}

// ---------------------------------------------------------------- the new way's plan

const overlaps = (a: { start: number; end: number }, spans: { start: number; end: number }[]) => spans.some((s) => a.start < s.end && a.end > s.start);
const inside = (t: number, spans: { start: number; end: number }[]) => spans.some((s) => t >= s.start && t < s.end);

/**
 * A new-way plan with the screen recording's spans (on the cut) changed after
 * it was made: cards and slides under the screen come off (the calendar
 * stays: the screen gives way to it), and the camera doesn't whip in there.
 */
export function planClearOfBoard(plan: CreatorPlan, board: { start: number; end: number }[]): { plan: CreatorPlan; removed: number } {
  if (!board.length) return { plan, removed: 0 };
  let removed = 0;
  const keepCard = <T extends { kind: string; start: number; end: number }>(c: T) => {
    const ok = c.kind === "calendar" || !overlaps(c, board);
    if (!ok) removed++;
    return ok;
  };
  const keepSlide = <T extends { start: number; end: number }>(s: T) => {
    const ok = !overlaps(s, board);
    if (!ok) removed++;
    return ok;
  };
  const calm = <T extends { at: number; whip?: boolean }>(s: T): T => (s.whip && inside(s.at, board) ? { ...s, whip: false } : s);
  if (plan.style === "cinematic") {
    const c = plan.cinematic;
    return { plan: { style: "cinematic", cinematic: { ...c, cards: c.cards.filter(keepCard), shots: c.shots.map(calm) } }, removed };
  }
  if (plan.style === "comparison") {
    const c = plan.comparison;
    return { plan: { style: "comparison", comparison: { ...c, cards: c.cards.filter(keepCard), shots: c.shots.map(calm) } }, removed };
  }
  if (plan.style === "mix") {
    const m = plan.mix;
    return { plan: { style: "mix", mix: { ...m, cards: m.cards.filter(keepCard), slides: m.slides.filter(keepSlide), shots: m.shots.map(calm) } }, removed };
  }
  const k = plan.keynote;
  return { plan: { style: "keynote", keynote: { ...k, slides: k.slides.filter(keepSlide), punches: k.punches.filter((p) => !overlaps(p, board)) } }, removed };
}
