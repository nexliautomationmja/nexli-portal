import { computeSegments, cutRanges, DEFAULT_CUT, round3 } from "@/lib/creative-studio/cutplan";
import { finalizeWords, mergeTokens, normalizeWord } from "@/lib/creative-studio/words";
import { cutLength, cutToSrc, srcToCutForward, type PlateCut } from "@/remotion/cut";
import type { CaptionWord, EditOverlays, TimedText } from "@/remotion/types";
import type { TranscriptWord } from "@/lib/creative-studio/tables";

/**
 * Your own video's auto-cut (the Remotion tab), pure and client-safe: the
 * filler words found in what Scribe heard, the kept parts from the same maths
 * as the Kling videos' auto-cut (cutplan.ts computeSegments: 0.1 s lead,
 * 0.15 s tail, pauses capped at 0.25 s, 1.2×, a near-seamless join where a
 * word is cut), and the caption words and graphics moved onto it. Nothing is
 * re-encoded: Remotion plays the kept parts (remotion/cut.ts).
 */

/** What kind of filler a cut is (for the list on the page). */
export type FillerKind = "filler" | "phrase" | "repeat" | "false_start";

/** One filler: words [from..to] of what Scribe heard (indexes, inclusive). */
export interface FillerHit {
  from: number;
  to: number;
  kind: FillerKind;
}

/** Stored on the upload (creative_assets.metadata.ownCut). */
export interface OwnCutInfo {
  version: 1;
  /** false = the whole video as it is (no cut, normal speed). */
  on: boolean;
  speed: number;
  /** Longest pause left, at playback speed (seconds). */
  gap: number;
  fillers: FillerHit[];
  /** Fillers kept by hand (their `from` index). */
  keep: number[];
  /** Who found them: Claude and the rules, or the rules alone (Claude unavailable). */
  by: "claude" | "rules";
  at: string;
}

/** The auto-cut saved on an upload (creative_assets row), or null before it's made. */
export const ownCutOf = (finalCut: { metadata: Record<string, unknown> | null }): OwnCutInfo | null => {
  const v = (finalCut.metadata as { ownCut?: OwnCutInfo } | null)?.ownCut;
  return v && v.version === 1 ? v : null;
};

/** The upload's length: stored at upload, else the browser's reading at the first edit, else the last word. */
export function sourceLengthOf(finalCut: { durationMs: number | null; metadata: Record<string, unknown> | null }, words: TranscriptWord[]): number {
  if (finalCut.durationMs && finalCut.durationMs > 0) return finalCut.durationMs / 1000;
  const meta = (finalCut.metadata ?? {}) as { durationS?: number };
  if (meta.durationS && meta.durationS > 0) return meta.durationS;
  const last = words[words.length - 1];
  return last ? last.end + 0.5 : 1;
}

/** The speeds offered on the page (1.2 = the Kling videos' auto-cut). */
export const OWN_SPEEDS = [1, 1.1, 1.2, 1.3] as const;

/** A word with its punctuation and case stripped ("Um," → "um"). */
export const bareWord = (text: string) => text.toLowerCase().replace(/[^a-z0-9']/g, "");

/** Pure hesitation sounds: always cut. */
// Not "am" or "hm…"-words: only sounds that are never a real word.
const HESITATION = /^(u+h*m+|u+h+|e+r+m*|e+h+|a+h+|ahm+|h+m+|m+h*m+|mhm)$/;
export const isHesitation = (text: string) => HESITATION.test(bareWord(text));

/** The hesitation sounds in what Scribe heard (the rules' part; Claude finds the rest). */
export function ruleFillers(words: TranscriptWord[]): FillerHit[] {
  return words.flatMap((w, i) => (isHesitation(w.text) ? [{ from: i, to: i, kind: "filler" as const }] : []));
}

/**
 * Claude's marks, kept only where the words it quotes really are at those
 * indexes (moved up to 3 words when it miscounted); at most 6 words each.
 */
export function matchMarks(raw: { from: number; to: number; kind: FillerKind; words: string }[], words: TranscriptWord[]): FillerHit[] {
  const said = (a: number, b: number) =>
    words
      .slice(a, b + 1)
      .map((w) => bareWord(w.text))
      .filter(Boolean)
      .join(" ");
  const out: FillerHit[] = [];
  for (const c of raw) {
    const quoted = String(c.words ?? "").split(/\s+/).map(bareWord).filter(Boolean).join(" ");
    const len = c.to - c.from;
    if (!quoted || !Number.isInteger(c.from) || !Number.isInteger(c.to) || len < 0 || len > 5) continue;
    for (const shift of [0, -1, 1, -2, 2, -3, 3]) {
      const a = c.from + shift;
      const b = c.to + shift;
      if (a < 0 || b >= words.length) continue;
      if (said(a, b) === quoted) {
        out.push({ from: a, to: b, kind: c.kind });
        break;
      }
    }
  }
  return out;
}

/** Sorted, inside the words, never overlapping (the longer of two that start together wins). */
export function cleanFillers(hits: FillerHit[], count: number): FillerHit[] {
  const sorted = hits
    .filter((h) => Number.isInteger(h.from) && Number.isInteger(h.to) && h.from >= 0 && h.to >= h.from && h.to < count)
    .sort((a, b) => a.from - b.from || b.to - a.to);
  const out: FillerHit[] = [];
  for (const h of sorted) {
    const prev = out[out.length - 1];
    if (prev && h.from <= prev.to) continue;
    out.push(h);
  }
  return out;
}

/** A fresh auto-cut: the same settings as the Kling videos' auto-cut, every filler cut. */
export function newOwnCut(fillers: FillerHit[], by: OwnCutInfo["by"]): OwnCutInfo {
  return { version: 1, on: true, speed: DEFAULT_CUT.speed, gap: DEFAULT_CUT.gap, fillers, keep: [], by, at: new Date().toISOString() };
}

/** Word indexes cut as fillers (the kept ones left out). */
export function cutWordIndexes(info: OwnCutInfo): number[] {
  const keep = new Set(info.keep);
  return info.fillers.filter((f) => !keep.has(f.from)).flatMap((f) => Array.from({ length: f.to - f.from + 1 }, (_, k) => f.from + k));
}

/**
 * The kept parts of the upload, or null when the auto-cut is off. A video
 * with no words keeps all of it, only sped up.
 */
export function ownPlateCut(words: TranscriptWord[], sourceS: number, info: OwnCutInfo | null | undefined): PlateCut | null {
  if (!info?.on) return null;
  const { segments } = computeSegments({
    transcript: words.length ? { version: 1, durationS: sourceS, words, text: "" } : null,
    sourceS,
    settings: { speed: info.speed, gap: info.gap },
    overrides: cutRanges(cutWordIndexes(info)),
  });
  return { speed: info.speed, segments };
}

/** Same cut (so nothing to redo). */
export const sameCut = (a: PlateCut | null | undefined, b: PlateCut | null | undefined) =>
  JSON.stringify(a ? { s: a.speed, g: a.segments } : null) === JSON.stringify(b ? { s: b.speed, g: b.segments } : null);

/** Caption words on the cut's timeline: each heard word through its kept part ÷ speed (cut words drop out). */
export function cutCaptionWords(words: TranscriptWord[], cut: PlateCut | null): CaptionWord[] {
  if (!cut) return finalizeWords(mergeTokens(words.map((w) => ({ word: normalizeWord(w.text), start: w.start, end: w.end })).filter((w) => w.word)));
  const mapped: CaptionWord[] = [];
  let before = 0;
  let k = 0;
  for (const w of words) {
    const mid = (w.start + w.end) / 2;
    // Parts and words are both in order: walk them together.
    while (k < cut.segments.length && cut.segments[k].end < mid) {
      before += cut.segments[k].end - cut.segments[k].start;
      k++;
    }
    const s = cut.segments[k];
    if (!s || mid < s.start) continue;
    const a = Math.max(w.start, s.start);
    const b = Math.min(w.end, s.end);
    mapped.push({ word: normalizeWord(w.text), start: (before + (a - s.start)) / cut.speed, end: (before + (b - s.start)) / cut.speed });
  }
  return finalizeWords(mergeTokens(mapped.filter((w) => w.word)));
}

/** The video's length with this cut (or the whole upload). */
export const ownLength = (cut: PlateCut | null, sourceS: number) => round3(cut ? cutLength(cut) : sourceS);

/**
 * Move an edit's graphics from one cut to another (auto-cut on/off, another
 * speed, a filler kept): each time goes back to the moment of the upload it
 * was on, then onto the new cut (a moment that was cut out moves to where the
 * video picks up again). Something on until the end stays on until the end.
 */
export function moveOverlays(o: EditOverlays, from: { cut: PlateCut | null; length: number }, to: { cut: PlateCut | null; length: number }): EditOverlays {
  const D = to.length;
  const map = (t: number) => {
    if (t >= from.length - 0.05) return D;
    const src = from.cut ? cutToSrc(t, from.cut) : t;
    return round2(Math.min(D, to.cut ? srcToCutForward(src, to.cut) : src));
  };
  const span = <T extends { start: number; end: number }>(x: T, min = 0.8): T => {
    const start = Math.min(map(x.start), Math.max(0, D - min));
    const end = Math.max(map(x.end), Math.min(D, start + min));
    return { ...x, start, end };
  };
  const one = (x: TimedText | null) => (x ? span(x) : null);
  return {
    ...o,
    title: one(o.title),
    qualifier: one(o.qualifier),
    cta: one(o.cta),
    rungs: o.rungs.map((r) => span(r)),
    stickers: o.stickers.map((s) => span(s)),
    cards: o.cards.map((c) => span(c)),
    ...(o.zooms ? { zooms: o.zooms.map((z) => span(z, 0.4)) } : {}),
  };
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/** What the page shows for the auto-cut: the fillers with the words around them, and the before/after lengths. */
export interface OwnCutView {
  on: boolean;
  speed: number;
  by: OwnCutInfo["by"];
  sourceS: number;
  lengthS: number;
  fillers: { from: number; to: number; kind: FillerKind; text: string; before: string; after: string; at: number; kept: boolean }[];
}

export function ownCutView(words: TranscriptWord[], sourceS: number, info: OwnCutInfo): OwnCutView {
  const keep = new Set(info.keep);
  const text = (a: number, b: number) =>
    words
      .slice(Math.max(0, a), Math.max(0, b))
      .map((w) => w.text)
      .join(" ");
  return {
    on: info.on,
    speed: info.speed,
    by: info.by,
    sourceS: round3(sourceS),
    lengthS: ownLength(ownPlateCut(words, sourceS, info), sourceS),
    fillers: info.fillers
      .filter((f) => f.to < words.length)
      .map((f) => ({
        from: f.from,
        to: f.to,
        kind: f.kind,
        text: text(f.from, f.to + 1),
        before: text(f.from - 4, f.from),
        after: text(f.to + 1, f.to + 5),
        at: round3(words[f.from].start),
        kept: keep.has(f.from),
      })),
  };
}
