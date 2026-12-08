import { getStroke } from "perfect-freehand";
import type { Stroke } from "@/lib/sales-calls/types";

/**
 * Ink as a smooth, pressure-shaped outline (Dec 8 2026, Marcel: the writing
 * "looks a little pixelated and funky … not as smooth as … the Notes app").
 * perfect-freehand turns the pencil's points and pressure into one filled
 * shape, like real ink, instead of short straight segments of different
 * widths. Shared by the writing space (canvas), the prospect's copy (SVG) and
 * the pages Claude reads (PNG), so all three look the same.
 */

/** The stroke's outline; `live` while it's still being written (its end isn't capped yet). */
export function strokeOutline(s: Stroke, live = false, extra: number[] = []): number[][] {
  const p = extra.length ? [...s.p, ...extra] : s.p;
  const pts: number[][] = [];
  for (let i = 0; i + 2 < p.length; i += 3) pts.push([p[i], p[i + 1], Math.max(0.05, p[i + 2] / 100)]);
  if (!pts.length) return [];
  return getStroke(pts, {
    size: s.hl ? s.w : s.w * 1.15,
    thinning: s.hl ? 0 : 0.6,
    smoothing: 0.62,
    streamline: 0.38,
    simulatePressure: false,
    last: !live,
    start: { cap: true, taper: 0 },
    end: { cap: true, taper: 0 },
  });
}

/** An outline as an SVG path (quadratic curves through the midpoints, closed). */
export function outlinePath(points: number[][]): string {
  const n = points.length;
  if (n < 2) return "";
  const r = (v: number) => Math.round(v * 100) / 100;
  let d = `M${r(points[0][0])},${r(points[0][1])} Q`;
  for (let i = 0; i < n; i++) {
    const [x0, y0] = points[i];
    const [x1, y1] = points[(i + 1) % n];
    d += `${r(x0)},${r(y0)} ${r((x0 + x1) / 2)},${r((y0 + y1) / 2)} `;
  }
  return `${d}Z`;
}

/** A stroke straight to an SVG path. */
export const strokePath = (s: Stroke, live = false) => outlinePath(strokeOutline(s, live));
