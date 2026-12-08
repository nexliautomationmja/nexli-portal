import { BODY_FONT, DISPLAY_FONT, DOC, DOC_COVER, inkOnDark } from "@/lib/sales-calls/doc-style";
import { PAD_WIDTH, type Stroke } from "@/lib/sales-calls/types";

/**
 * The pieces of the Nexli call-notes document, shared by Marcel's page (where
 * he writes) and the prospect's copy (/analysis/[token]): the blue → cyan
 * cover, section headings, the handwriting drawn as it was written, and the
 * footer.
 */

export function DocCover({ label, title, sub }: { label: string; title: string; sub: string }) {
  return (
    <header className="px-6 pb-8 pt-8 sm:px-10 sm:pb-10 sm:pt-10" style={{ background: DOC_COVER }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/logos/nexli-logo-white-wordmark@2x.png" alt="Nexli" className="h-7 w-auto" />
      <p className="mt-10 text-[11px] font-semibold uppercase tracking-[0.24em] text-white/80" style={{ fontFamily: BODY_FONT }}>
        {label}
      </p>
      <h1 className="mt-2 text-3xl font-bold leading-tight text-white sm:text-4xl" style={{ fontFamily: DISPLAY_FONT }}>
        {title}
      </h1>
      <p className="mt-3 text-sm text-white/85" style={{ fontFamily: BODY_FONT }}>
        {sub}
      </p>
    </header>
  );
}

export function DocSectionHead({ label, title }: { label: string; title: string }) {
  return (
    <>
      <p className="text-[11px] font-semibold uppercase tracking-[0.22em]" style={{ color: DOC.cyan, fontFamily: BODY_FONT }}>
        {label}
      </p>
      <h2 className="mt-1.5 text-2xl font-bold text-white" style={{ fontFamily: DISPLAY_FONT }}>
        {title}
      </h2>
    </>
  );
}

export function DocQuestions({ questions }: { questions: string[] }) {
  if (!questions.length) return null;
  return (
    <ul className="mt-3 space-y-1.5" style={{ fontFamily: BODY_FONT }}>
      {questions.map((q, i) => (
        <li key={i} className="flex gap-2.5 text-[15px] leading-snug" style={{ color: DOC.muted }}>
          <span className="mt-[9px] h-1 w-1 shrink-0 rounded-full" style={{ background: DOC.cyan }} />
          <span>{q}</span>
        </li>
      ))}
    </ul>
  );
}

export function DocFooter() {
  return (
    <footer className="flex flex-wrap items-center justify-between gap-2 border-t px-6 py-5 text-[11px] sm:px-10" style={{ borderColor: DOC.line, color: DOC.muted, fontFamily: BODY_FONT }}>
      <span>www.nexli.net</span>
      <span>© {new Date().getFullYear()} Nexli Automation</span>
    </footer>
  );
}

/**
 * Handwriting as it was written, white on the page (read-only): cropped to
 * the writing, scaling with the page. Nothing written → nothing.
 */
export function InkView({ ink }: { ink: Stroke[] }) {
  const strokes = ink.filter((s) => s.p.length >= 3);
  if (!strokes.length) return null;
  let top = Infinity;
  let bottom = 0;
  for (const s of strokes)
    for (let i = 1; i < s.p.length; i += 3) {
      top = Math.min(top, s.p[i] - s.w);
      bottom = Math.max(bottom, s.p[i] + s.w);
    }
  const y0 = Math.max(0, Math.floor(top - 12));
  const h = Math.ceil(bottom + 12) - y0;
  const line = (s: Stroke) => {
    const pts: string[] = [];
    let pressure = 0;
    for (let i = 0; i + 2 < s.p.length; i += 3) {
      pts.push(`${s.p[i]},${s.p[i + 1]}`);
      pressure += s.p[i + 2];
    }
    if (pts.length === 1) pts.push(pts[0]);
    return { points: pts.join(" "), width: s.hl ? s.w : s.w * (0.4 + (pressure / Math.max(1, pts.length) / 100) * 0.8) };
  };
  return (
    <svg viewBox={`0 ${y0} ${PAD_WIDTH} ${h}`} className="block h-auto w-full" role="img" aria-label="Handwritten notes">
      {[...strokes.filter((s) => s.hl), ...strokes.filter((s) => !s.hl)].map((s, i) => {
        const l = line(s);
        return (
          <polyline
            key={i}
            points={l.points}
            fill="none"
            stroke={s.hl ? s.c : inkOnDark(s.c)}
            strokeWidth={l.width}
            strokeLinecap="round"
            strokeLinejoin="round"
            opacity={s.hl ? 0.32 : 1}
          />
        );
      })}
    </svg>
  );
}
