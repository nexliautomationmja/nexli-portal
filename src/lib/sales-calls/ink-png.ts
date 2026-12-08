import sharp from "sharp";
import { PAD_WIDTH, type Stroke } from "@/lib/sales-calls/types";
import { DOC, inkOnDark } from "@/lib/sales-calls/doc-style";

/**
 * A section's handwriting as PNG pages for Claude to read, as it looks in the
 * document: white (or coloured) ink on the dark page, the pad's own coordinates. Only the stretches with writing are kept (a blank
 * gap taller than GAP is cut out, the next stretch stacked under the last), and
 * a page is at most PAGE_H tall. Empty → none.
 */
const PAGE_H = 1400;
const GAP = 140;
const MARGIN = 24;

function strokeSvg(s: Stroke): string {
  const pts: string[] = [];
  let pressure = 0;
  for (let i = 0; i + 2 < s.p.length; i += 3) {
    pts.push(`${s.p[i]},${s.p[i + 1]}`);
    pressure += s.p[i + 2];
  }
  const n = Math.max(1, pts.length);
  const width = s.hl ? s.w : s.w * (0.55 + (pressure / n / 100) * 0.6);
  if (pts.length === 1) pts.push(pts[0]);
  return `<polyline points="${pts.join(" ")}" fill="none" stroke="${s.hl ? s.c : inkOnDark(s.c)}" stroke-width="${width.toFixed(2)}" stroke-linecap="round" stroke-linejoin="round"${s.hl ? ' opacity="0.35"' : ""}/>`;
}

const rangeOf = (s: Stroke) => {
  let top = Infinity;
  let bottom = -Infinity;
  for (let i = 1; i < s.p.length; i += 3) {
    top = Math.min(top, s.p[i]);
    bottom = Math.max(bottom, s.p[i]);
  }
  return { top: top - s.w, bottom: bottom + s.w };
};

export async function inkPages(ink: Stroke[]): Promise<Buffer[]> {
  const strokes = ink.filter((s) => s.p.length >= 3).map((s) => ({ s, ...rangeOf(s) }));
  if (!strokes.length) return [];
  // Stretches of writing: strokes within GAP of each other belong together.
  const bands: { top: number; bottom: number; strokes: Stroke[] }[] = [];
  for (const x of [...strokes].sort((a, b) => a.top - b.top)) {
    const last = bands[bands.length - 1];
    if (last && x.top <= last.bottom + GAP) {
      last.bottom = Math.max(last.bottom, x.bottom);
      last.strokes.push(x.s);
    } else bands.push({ top: x.top, bottom: x.bottom, strokes: [x.s] });
  }
  // Pages: stretches stacked until PAGE_H; one taller than a page is cut into page-sized pieces.
  const pieces = bands.flatMap((b) => {
    const out: { top: number; bottom: number; strokes: Stroke[] }[] = [];
    for (let y = b.top - MARGIN; y < b.bottom + MARGIN; y += PAGE_H) out.push({ top: y, bottom: Math.min(y + PAGE_H, b.bottom + MARGIN), strokes: b.strokes });
    return out;
  });
  const pages: { h: number; parts: { dy: number; top: number; bottom: number; strokes: Stroke[] }[] }[] = [];
  for (const p of pieces) {
    const h = p.bottom - p.top;
    const page = pages[pages.length - 1];
    if (page && page.h + h <= PAGE_H) {
      page.parts.push({ dy: page.h, ...p });
      page.h += h;
    } else pages.push({ h, parts: [{ dy: 0, ...p }] });
  }
  return Promise.all(
    pages.map((page) => {
      const h = Math.ceil(page.h);
      const groups = page.parts
        .map((part, i) => {
          // Highlighter first, ink over it (as on the pad); each part clipped to its own stretch.
          const body = [...part.strokes.filter((s) => s.hl), ...part.strokes.filter((s) => !s.hl)].map(strokeSvg).join("");
          const ph = part.bottom - part.top;
          return `<clipPath id="c${i}"><rect x="0" y="${part.dy}" width="${PAD_WIDTH}" height="${ph}"/></clipPath><g clip-path="url(#c${i})"><g transform="translate(0 ${part.dy - part.top})">${body}</g></g>`;
        })
        .join("");
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${PAD_WIDTH}" height="${h}" viewBox="0 0 ${PAD_WIDTH} ${h}"><rect width="100%" height="100%" fill="${DOC.page}"/>${groups}</svg>`;
      return sharp(Buffer.from(svg)).png({ compressionLevel: 9 }).toBuffer();
    })
  );
}
