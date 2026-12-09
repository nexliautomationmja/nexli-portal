import { LaunchPadStyles } from "@/components/launch-pad/styles";
import { SHIMMER_CONIC, ShimmerPill } from "@/components/launch-pad/primitives";
import { DocNav, type DocNavItem } from "@/components/sales-calls/doc-nav";
import { BODY_FONT, DOC_BODY_TRACKING, DOC_HEADING, DOC_TITLE } from "@/lib/sales-calls/doc-style";
import { STATUS_LABEL, type AreaStatus } from "@/lib/sales-calls/methodology";

/**
 * The page around a prospect's documents (Dec 8 2026, Marcel: "look pretty
 * sick … kind of how when we send off engagements it takes them to an
 * engagement page. Of course I still want it to be a document"): the
 * engagement letter page's canvas (#020617, the brand glows, the Nexli
 * wordmark and a shimmer badge), a hero with the gradient title, numbered
 * section cards with floating icon chips, and the section list in the left
 * gutter. Inside the portal (a preview) it's the same cards on a dark panel,
 * no page around them.
 */

export function DocShell({
  badge,
  icon,
  embedded,
  nav,
  navLabel,
  hero,
  children,
}: {
  badge: string;
  icon: React.ReactNode;
  embedded: boolean;
  nav: DocNavItem[];
  navLabel: string;
  hero: React.ReactNode;
  children: React.ReactNode;
}) {
  if (embedded) {
    return (
      <div className="space-y-4 rounded-3xl border border-white/10 bg-[#020617] p-3 text-white sm:p-5" style={{ fontFamily: BODY_FONT, letterSpacing: DOC_BODY_TRACKING }}>
        {hero}
        {children}
      </div>
    );
  }
  return (
    <div className="relative min-h-screen overflow-x-clip bg-[#020617] text-white" style={{ fontFamily: BODY_FONT, letterSpacing: DOC_BODY_TRACKING }}>
      <LaunchPadStyles />
      <style>{`
        @keyframes sc-ring { from { stroke-dasharray: 0 400; } }
        @media (prefers-reduced-motion: reduce) { .sc-ring { animation: none !important; } }
        html { scroll-behavior: smooth; }
      `}</style>
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 overflow-hidden">
        <div className="absolute -right-32 -top-40 h-[560px] w-[560px] rounded-full" style={{ background: "radial-gradient(circle, rgba(59,130,246,0.12) 0%, transparent 70%)" }} />
        <div className="absolute -left-40 top-1/3 h-[480px] w-[480px] rounded-full" style={{ background: "radial-gradient(circle, rgba(139,92,246,0.08) 0%, transparent 70%)" }} />
        <div className="absolute -bottom-32 -right-24 h-[480px] w-[480px] rounded-full" style={{ background: "radial-gradient(circle, rgba(6,182,212,0.10) 0%, transparent 70%)" }} />
      </div>
      <div className="relative mx-auto max-w-3xl space-y-5 break-words px-4 pb-10 pt-8 sm:px-6 sm:pb-16 sm:pt-12">
        <header className="lp-card flex items-center justify-between gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logos/nexli-logo-white-wordmark@2x.png" alt="Nexli" className="h-7 w-auto" />
          <ShimmerPill conic={SHIMMER_CONIC}>
            {icon}
            <span className="text-[10px] font-black uppercase tracking-[0.12em] text-white min-[360px]:whitespace-nowrap sm:tracking-[0.2em] md:text-xs">{badge}</span>
          </ShimmerPill>
        </header>
        {hero}
        {/* The reading bar, the side list (wide screens) and the chips that stay at the top (phones).
            In a display:contents wrapper so the column's space-y margin never lands on the fixed bar. */}
        <div className="contents">
          <DocNav items={nav} label={navLabel} />
        </div>
        {children}
        <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-5 text-[11px] text-neutral-500">
          <span>Prepared by Nexli · www.nexli.net</span>
          <span>© {new Date().getFullYear()} Nexli Automation</span>
        </footer>
      </div>
    </div>
  );
}

/** The hero: eyebrow, the title with its last words in the brand gradient, the lines under it, and something on the right (the scorecard ring). */
export function DocHero({
  id,
  eyebrow,
  lead,
  accent,
  sub,
  meta,
  aside,
  compact = false,
}: {
  id: string;
  eyebrow: string;
  /** The title's first words (white). */
  lead: string;
  /** The title's last words (the gradient). */
  accent: string;
  sub: React.ReactNode;
  meta?: React.ReactNode;
  aside?: React.ReactNode;
  /** Inside the portal's narrower preview: a smaller title. */
  compact?: boolean;
}) {
  return (
    <section id={id} className="lp-card py-2 sm:py-4" style={{ animationDelay: "0.05s", scrollMarginTop: 72 }}>
      <div className="flex flex-col items-center gap-7 sm:flex-row sm:gap-8">
        <div className="min-w-0 flex-1 text-center sm:text-left">
          <p className="text-[10px] font-black uppercase tracking-[0.2em] text-neutral-400">{eyebrow}</p>
          <h1 className={`mt-1 break-words font-bold tracking-tight text-white ${compact ? "text-2xl sm:text-3xl" : "text-3xl sm:text-[2.6rem] sm:leading-[1.1]"}`} style={DOC_HEADING}>
            {lead}{" "}
            <span className="bg-gradient-to-r from-blue-500 via-violet-500 to-cyan-500 bg-clip-text text-transparent">{accent}</span>
          </h1>
          <p className="mt-3 text-sm leading-relaxed text-neutral-300">{sub}</p>
          {meta && <p className="mt-2 text-xs text-neutral-400">{meta}</p>}
        </div>
        {aside}
      </div>
    </section>
  );
}

export type Tone = "blue" | "cyan" | "violet" | "emerald" | "amber" | "rose" | "slate";

export const TONE: Record<Tone, { chip: string; glow: string; icon: string; strip: string; label: string }> = {
  blue: { chip: "bg-blue-500/20 border border-blue-500/30", glow: "drop-shadow(0 4px 8px rgba(37,99,235,0.3))", icon: "text-blue-300", strip: "bg-blue-500/10 border border-blue-500/25", label: "text-blue-300" },
  cyan: { chip: "bg-cyan-500/20 border border-cyan-500/30", glow: "drop-shadow(0 4px 8px rgba(6,182,212,0.3))", icon: "text-cyan-300", strip: "bg-cyan-500/10 border border-cyan-500/25", label: "text-cyan-300" },
  violet: { chip: "bg-violet-500/20 border border-violet-500/30", glow: "drop-shadow(0 4px 8px rgba(139,92,246,0.3))", icon: "text-violet-300", strip: "bg-violet-500/10 border border-violet-500/25", label: "text-violet-300" },
  emerald: { chip: "bg-emerald-500/20 border border-emerald-500/30", glow: "drop-shadow(0 4px 8px rgba(16,185,129,0.3))", icon: "text-emerald-300", strip: "bg-emerald-500/10 border border-emerald-500/25", label: "text-emerald-300" },
  amber: { chip: "bg-amber-500/20 border border-amber-500/30", glow: "drop-shadow(0 4px 8px rgba(245,158,11,0.3))", icon: "text-amber-300", strip: "bg-amber-500/10 border border-amber-500/25", label: "text-amber-300" },
  rose: { chip: "bg-rose-500/20 border border-rose-500/30", glow: "drop-shadow(0 4px 8px rgba(244,63,94,0.3))", icon: "text-rose-300", strip: "bg-rose-500/10 border border-rose-500/25", label: "text-rose-300" },
  slate: { chip: "bg-white/10 border border-white/15", glow: "none", icon: "text-neutral-300", strip: "bg-white/[0.04] border border-white/10", label: "text-neutral-400" },
};

/** The floating tinted icon chip of the engagement letter's section cards. */
export function Chip({ tone, index = 0, children }: { tone: Tone; index?: number; children: React.ReactNode }) {
  const t = TONE[tone];
  return (
    <div
      className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl ${t.chip}`}
      style={{ filter: t.glow, animation: `lp-float 3.5s ease-in-out ${(index % 5) * 0.35}s infinite` }}
    >
      {children}
    </div>
  );
}

/** One section of the document: a card with its icon chip, eyebrow and title. */
export function DocCard({
  id,
  eyebrow,
  title,
  icon,
  tone = "cyan",
  index = 0,
  right,
  className = "",
  children,
}: {
  id?: string;
  eyebrow: string;
  title?: React.ReactNode;
  icon: React.ReactNode;
  tone?: Tone;
  index?: number;
  right?: React.ReactNode;
  className?: string;
  children?: React.ReactNode;
}) {
  return (
    <section id={id} className={`lp-card rounded-2xl border border-white/10 bg-white/[0.04] p-5 sm:p-6 ${className}`} style={{ animationDelay: `${Math.min(0.05 * index, 0.4)}s`, scrollMarginTop: 72 }}>
      <div className="flex items-start gap-3">
        <Chip tone={tone} index={index}>
          {icon}
        </Chip>
        <div className="min-w-0 flex-1">
          <p className="text-[10px] font-black uppercase tracking-[0.2em] text-neutral-400">{eyebrow}</p>
          {title && (
            <h2 className="text-lg font-bold text-white sm:text-xl" style={DOC_TITLE}>
              {title}
            </h2>
          )}
          {right && <div className="mt-1.5 sm:hidden">{right}</div>}
        </div>
        {right && <div className="hidden shrink-0 pt-0.5 sm:block">{right}</div>}
      </div>
      {children && <div className="mt-4">{children}</div>}
    </section>
  );
}

/** A shimmer-bordered card (the #1 bottleneck; the link to their analysis). */
export function ShimmerBox({ id, className = "", children }: { id?: string; className?: string; children: React.ReactNode }) {
  return (
    <section id={id} className={`lp-card relative overflow-hidden rounded-2xl p-[1.5px] ${className}`} style={{ scrollMarginTop: 72 }}>
      <span className="absolute inset-[-200%] animate-[shimmer_7s_linear_infinite] opacity-90 motion-reduce:animate-none" style={{ background: SHIMMER_CONIC }} />
      <div className="relative z-10 rounded-[14px] bg-gradient-to-br from-[#0b1430] via-[#0c1a3a] to-[#062a36] p-5 sm:p-7">{children}</div>
    </section>
  );
}

/** Paragraphs from text with blank lines between them. */
export function Paras({ text, className = "" }: { text: string; className?: string }) {
  const parts = text
    .split(/\n{2,}/)
    .map((x) => x.trim())
    .filter(Boolean);
  return (
    <div className={className}>
      {parts.map((x, i) => (
        <p key={i} className="mt-3 whitespace-pre-line first:mt-0">
          {x}
        </p>
      ))}
    </div>
  );
}

export const STATUS_TONE: Record<AreaStatus, { tone: Tone; fg: string; bg: string; dot: string }> = {
  "in-place": { tone: "emerald", fg: "#6EE7B7", bg: "rgba(52,211,153,0.12)", dot: "#34D399" },
  "needs-work": { tone: "amber", fg: "#FCD34D", bg: "rgba(245,158,11,0.13)", dot: "#F59E0B" },
  missing: { tone: "rose", fg: "#FDA4AF", bg: "rgba(244,63,94,0.13)", dot: "#F43F5E" },
  "not-discussed": { tone: "slate", fg: "#94A3B8", bg: "rgba(148,163,184,0.12)", dot: "#64748B" },
};

export function StatusChip({ status }: { status: AreaStatus }) {
  const t = STATUS_TONE[status];
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-[10px] font-black uppercase tracking-[0.12em]" style={{ color: t.fg, background: t.bg }}>
      <span className="h-1.5 w-1.5 rounded-full" style={{ background: t.dot }} />
      {STATUS_LABEL[status]}
    </span>
  );
}

/**
 * The scorecard ring: one arc per area in its status colour (grey when it
 * didn't come up), how many are in place in the middle.
 */
export function ScoreRing({ statuses, size = 148 }: { statuses: AreaStatus[]; size?: number }) {
  const n = Math.max(1, statuses.length);
  const R = 50;
  const C = 2 * Math.PI * R;
  const gap = n > 1 ? 7 : 0;
  const seg = C / n - gap;
  const inPlace = statuses.filter((s) => s === "in-place").length;
  const discussed = statuses.filter((s) => s !== "not-discussed").length;
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg viewBox="0 0 120 120" className="h-full w-full -rotate-90" role="img" aria-label={`${inPlace} of ${discussed || n} areas in place`}>
        <circle cx="60" cy="60" r={R} fill="none" stroke="rgba(255,255,255,0.06)" strokeWidth="11" />
        {statuses.map((s, i) => (
          <circle
            key={i}
            className="sc-ring"
            cx="60"
            cy="60"
            r={R}
            fill="none"
            stroke={STATUS_TONE[s].dot}
            strokeOpacity={s === "not-discussed" ? 0.45 : 1}
            strokeWidth="11"
            strokeLinecap="round"
            strokeDasharray={`${seg} ${C - seg}`}
            strokeDashoffset={-(i * (C / n)) - gap / 2}
            style={{ animation: `sc-ring 0.7s cubic-bezier(0.4,0,0.2,1) ${0.2 + i * 0.09}s backwards` }}
          />
        ))}
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
        <span className="text-4xl font-black leading-none text-white" style={{ letterSpacing: "-0.03em" }}>
          {inPlace}
          <span className="text-lg font-bold text-neutral-500">/{discussed || n}</span>
        </span>
        <span className="mt-1 text-[9px] font-black uppercase tracking-[0.2em] text-neutral-400">In place</span>
      </div>
    </div>
  );
}

/** Marcel's sign-off: his name in the signature hand. */
export function Signature() {
  return (
    <div className="pt-1">
      <p className="text-4xl leading-none text-white" style={{ fontFamily: "var(--font-signature), cursive" }}>
        Marcel
      </p>
      <p className="mt-2 text-sm font-semibold text-white">Marcel</p>
      <p className="text-xs text-neutral-400">Founder, Nexli</p>
    </div>
  );
}

export const DATE_OPTS: Intl.DateTimeFormatOptions = { month: "long", day: "numeric", year: "numeric" };
export function docDate(iso: string): string {
  const d = new Date(iso);
  return (Number.isNaN(d.getTime()) ? new Date() : d).toLocaleDateString("en-US", DATE_OPTS);
}
