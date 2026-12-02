/**
 * Your own video's auto-cut, played by Remotion instead of re-encoded: the
 * kept parts of the upload (source seconds) back to back at the cut's speed.
 * Pure and shared — the composition places the parts with `cutPieces`, the
 * portal maps caption words and graphics times with `srcToCut` / `cutToSrc`,
 * so the preview, the render and the captions agree to the frame.
 */

/** The kept parts of the upload, in order (source seconds), and the playback speed. */
export type PlateCut = {
  speed: number;
  segments: { start: number; end: number }[];
};

/** One kept part on the composition's timeline (frames). */
export interface CutPiece {
  /** First composition frame it shows on. */
  from: number;
  /** How many composition frames it shows for. */
  frames: number;
  /** Where it starts in the upload, in frames at the composition's fps (OffthreadVideo trimBefore). */
  trimBefore: number;
}

/** Each part's start on the cut's timeline, in seconds (exact, before frame rounding). */
function starts(cut: PlateCut): number[] {
  const out: number[] = [];
  let t = 0;
  for (const s of cut.segments) {
    out.push(t);
    t += (s.end - s.start) / cut.speed;
  }
  return out;
}

/** The cut's length in seconds. */
export function cutLength(cut: PlateCut): number {
  return cut.segments.reduce((t, s) => t + (s.end - s.start), 0) / cut.speed;
}

/** The parts as Sequences: placed from their exact start times, so frame rounding never adds up. */
export function cutPieces(cut: PlateCut, fps: number): CutPiece[] {
  const at = starts(cut);
  return cut.segments.map((s, i) => {
    const from = Math.round(at[i] * fps);
    const next = i + 1 < at.length ? Math.round(at[i + 1] * fps) : Math.round(cutLength(cut) * fps);
    return { from, frames: Math.max(1, next - from), trimBefore: Math.max(0, Math.round(s.start * fps)) };
  });
}

/** Where a moment of the upload lands on the cut (null = it was cut out). */
export function srcToCut(t: number, cut: PlateCut): number | null {
  const at = starts(cut);
  for (let i = 0; i < cut.segments.length; i++) {
    const s = cut.segments[i];
    if (t >= s.start && t <= s.end) return at[i] + (t - s.start) / cut.speed;
  }
  return null;
}

/** The next moment of the cut at or after a moment of the upload (a cut-out moment moves to where the video picks up again). */
export function srcToCutForward(t: number, cut: PlateCut): number {
  const at = starts(cut);
  for (let i = 0; i < cut.segments.length; i++) {
    const s = cut.segments[i];
    if (t <= s.end) return at[i] + (Math.max(t, s.start) - s.start) / cut.speed;
  }
  return cutLength(cut);
}

/** The moment of the upload a moment of the cut shows. */
export function cutToSrc(t: number, cut: PlateCut): number {
  const at = starts(cut);
  for (let i = cut.segments.length - 1; i >= 0; i--) {
    if (t >= at[i]) return Math.min(cut.segments[i].end, cut.segments[i].start + (t - at[i]) * cut.speed);
  }
  return cut.segments[0]?.start ?? 0;
}
