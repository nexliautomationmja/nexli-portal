import {
  ArrowRight,
  Building2,
  CalendarCheck,
  CalendarClock,
  CheckCircle2,
  ChevronRight,
  CircleDollarSign,
  Clapperboard,
  Filter,
  Library,
  MessagesSquare,
  MonitorSmartphone,
  Percent,
  Phone,
  Plus,
  ScanFace,
  Sparkles,
  Wrench,
} from "lucide-react";
import { SYNE } from "@/components/launch-pad/primitives";
import { MetaLogo } from "@/components/creative-studio/meta";
import { NexliMark } from "@/components/sales-calls/nexli-mark";
import { ShimmerBox, STATUS_TONE, TONE, type Tone } from "@/components/sales-calls/doc-page";
import { FOLLOW_UP_CALL_URL, GROWTH_MONTH, INCLUDED, OFFER, OFFER_PHONE, QUIET_MONTH, SYSTEM_PIECES, workedMonth } from "@/lib/sales-calls/offer";
import type { AnalysisArea } from "@/lib/sales-calls/types";

/**
 * The bottom of a prospect's Bottleneck Analysis (Dec 8 2026): what working
 * with Nexli includes (each piece marked with the bottlenecks it fixes for
 * THIS firm), what it costs (laid out like nexli.net/booking-confirmed-b's
 * pricing: the three numbered cards, the 10% worked out, where the money
 * goes, the terms), then the follow-up call and Marcel's number.
 */

const SURFACE = "linear-gradient(160deg, #101c33 0%, #0a1020 100%)";
const MUTED = "rgba(255,255,255,0.64)";
const usd = (n: number) => `$${n.toLocaleString("en-US")}`;

const PIECE_ICON: Record<string, typeof Sparkles> = {
  website: MonitorSmartphone,
  portal: Building2,
  avatar: ScanFace,
  ads: Clapperboard,
  funnel: Filter,
  library: Library,
};
const PIECE_TONE: Tone[] = ["cyan", "blue", "violet", "amber", "emerald", "cyan"];

/** The site's numbered tile: an icon in a tinted square, its number on the corner. */
function Tile({ tone, n, children }: { tone: Tone; n?: number; children: React.ReactNode }) {
  return (
    <span className="relative inline-flex shrink-0">
      <span aria-hidden="true" className={`flex h-11 w-11 items-center justify-center rounded-xl ${TONE[tone].chip}`} style={{ filter: TONE[tone].glow }}>
        {children}
      </span>
      {n !== undefined && (
        <span aria-hidden="true" className="absolute -right-1.5 -top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-cyan-500 text-[10px] font-black text-[#020617] ring-2 ring-[#0b1220]">
          {n}
        </span>
      )}
    </span>
  );
}

function Kicker({ children, tone = "text-cyan-400" }: { children: React.ReactNode; tone?: string }) {
  return <p className={`text-[10px] font-black uppercase tracking-[0.2em] sm:text-[11px] ${tone}`}>{children}</p>;
}

function Join() {
  return (
    <div className="relative z-10 -my-2.5 flex justify-center" aria-hidden="true">
      <span className="flex h-8 w-8 items-center justify-center rounded-full border border-white/15 bg-[#0d1526] text-white/60">
        <Plus className="h-4 w-4" strokeWidth={2.5} />
      </span>
    </div>
  );
}

/** One worked month of the performance fee. */
function Month({ label, m, tone }: { label: string; m: ReturnType<typeof workedMonth>; tone: "emerald" | "amber" }) {
  const above = m.above;
  const rows: [string, string, boolean?][] = [
    ["Collected from the clients the system brought in", usd(m.collected)],
    ["Ad spend", `−${usd(m.adSpend)}`],
    ["Commissions", `−${usd(m.commissions)}`],
    ["Net attributed revenue", usd(m.net), true],
  ];
  return (
    <div className="rounded-2xl border border-white/10 p-4 sm:p-5" style={{ background: SURFACE }}>
      <p className={`text-[10px] font-black uppercase tracking-[0.18em] ${tone === "emerald" ? "text-emerald-300" : "text-amber-300"}`}>{label}</p>
      <div className="mt-3 space-y-1.5">
        {rows.map(([k, v, strong]) => (
          <div key={k} className={`flex items-baseline justify-between gap-3 text-[13px] ${strong ? "border-t border-white/10 pt-1.5 font-bold text-white" : ""}`} style={strong ? undefined : { color: MUTED }}>
            <span>{k}</span>
            <span className="tabular-nums">{v}</span>
          </div>
        ))}
      </div>
      <p className="mt-3 text-[12.5px] leading-snug" style={{ color: MUTED }}>
        {above > 0
          ? `Your ${OFFER.monthly} covers the first ${OFFER.threshold}. ${OFFER.percent} of the ${usd(above)} above it is ${usd(m.more)}.`
          : `At or below ${OFFER.threshold}, your ${OFFER.monthly} covers it all.`}
      </p>
      <p className={`mt-2 text-2xl font-black ${tone === "emerald" ? "text-emerald-300" : "text-amber-300"}`}>
        {m.more > 0 ? `${usd(m.more)} more` : "$0 more"}
      </p>
    </div>
  );
}

/** A lane of "where your money goes": a line with a moving dot, then who gets it. */
function Lane({ color, logo, name, amount, detail, delay }: { color: string; logo: React.ReactNode; name: string; amount: string; detail: string; delay: number }) {
  return (
    <div className="flex items-center">
      <div className="relative h-[2px] min-w-[1rem] flex-1 rounded-full" style={{ background: `linear-gradient(90deg, rgba(255,255,255,0.12), ${color})` }}>
        <span aria-hidden="true" className="sc-packet absolute top-1/2 h-2 w-2 -translate-y-1/2 rounded-full" style={{ background: color, boxShadow: `0 0 10px ${color}`, animationDelay: `${delay}s` }} />
      </div>
      <ChevronRight className="-ml-1.5 h-4 w-4 shrink-0" style={{ color }} aria-hidden="true" />
      <div className="ml-1 flex w-[9.5rem] shrink-0 items-center gap-2 rounded-xl border border-white/10 bg-[#0d1526] px-2.5 py-2.5 min-[380px]:w-[10.5rem] min-[420px]:w-[12rem] sm:w-64 sm:gap-2.5 sm:px-4">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-white/[0.04]">{logo}</span>
        <span className="min-w-0">
          <span className="block text-[10px] font-bold uppercase tracking-[0.14em] text-white/50">{name}</span>
          <span className="block text-sm font-bold text-white">{amount}</span>
          <span className="block text-[11px] leading-snug" style={{ color: MUTED }}>
            {detail}
          </span>
        </span>
      </div>
    </div>
  );
}

export function OfferSection({ areas }: { areas: AnalysisArea[] }) {
  const weak = new Map(areas.filter((a) => a.status === "needs-work" || a.status === "missing").map((a) => [a.id, a]));

  const prices = [
    {
      n: 1,
      tone: "emerald" as Tone,
      icon: <CircleDollarSign className="h-5 w-5 text-emerald-300" />,
      label: "Monthly minimum",
      value: OFFER.monthly,
      unit: "a month",
      note: `Paid at the beginning of the month. It covers the first ${OFFER.threshold} of net attributed revenue that month. Includes the build and ongoing management. ${OFFER.termMonths}-month initial term.`,
      highlight: true,
    },
    {
      n: 2,
      tone: "amber" as Tone,
      icon: <Percent className="h-5 w-5 text-amber-300" />,
      label: "Performance fee",
      value: OFFER.percent,
      unit: `of net attributed revenue above ${OFFER.threshold}`,
      note: `Net attributed revenue is what the clients the system brings you paid that month, minus the agreed ad spend and commissions. At or below ${OFFER.threshold}, you pay nothing more. Above it, we bill ${OFFER.percent} of the difference at the end of the month. Never ${OFFER.percent} of every sale.`,
      highlight: false,
    },
    {
      n: 3,
      tone: "blue" as Tone,
      icon: <MetaLogo className="h-5 w-5" />,
      label: "Advertising, funded separately",
      value: OFFER.adRange,
      unit: "a month",
      note: `Recommended minimum: ${OFFER.adMin} per month, paid directly to Meta on your own card. Agreed ad spend is subtracted before net attributed revenue is worked out. It is not part of Nexli’s payment.`,
      highlight: false,
    },
  ];

  const terms = [
    { Icon: Wrench, title: "No separate setup fee", body: "Nothing separate to pay for the build." },
    { Icon: CalendarClock, title: `${OFFER.termMonths}-month initial term`, body: "Long enough for the campaigns to have actually run." },
    { Icon: MessagesSquare, title: "Walked through on the call", body: "The agreement, line by line, before anything is signed." },
  ];

  return (
    <>
      <style>{`
        @keyframes sc-packet { 0% { left: 0%; opacity: 0; } 15% { opacity: 1; } 85% { opacity: 1; } 100% { left: 100%; opacity: 0; } }
        .sc-packet { animation: sc-packet 2.2s ease-in-out infinite; }
        @media (prefers-reduced-motion: reduce) { .sc-packet { animation: none; opacity: 0; } }
      `}</style>

      {/* What's included */}
      <section id="included" className="lp-card rounded-2xl border border-white/10 bg-white/[0.04] p-5 sm:p-7" style={{ scrollMarginTop: 72 }}>
        <div className="text-center">
          <span className="inline-flex items-center gap-2 rounded-full border border-cyan-400/30 bg-cyan-500/10 px-3 py-1">
            <NexliMark className="h-2.5 w-auto" />
            <span className="text-[10px] font-black uppercase tracking-[0.2em] text-cyan-200">Working with Nexli</span>
          </span>
          <h2 className="mt-3 text-2xl font-bold tracking-tight text-white sm:text-3xl" style={SYNE}>
            What&apos;s included when you{" "}
            <span className="bg-gradient-to-r from-blue-500 via-violet-500 to-cyan-500 bg-clip-text text-transparent">work with us</span>
          </h2>
          <p className="mx-auto mt-2 max-w-xl text-sm leading-relaxed" style={{ color: MUTED }}>
            The Digital Rainmaker System is built to fix exactly what this analysis found: one system that attracts, educates, qualifies and books the clients you want.
          </p>
        </div>

        <div className="mt-6 grid gap-3 sm:grid-cols-2">
          {SYSTEM_PIECES.map((p, i) => {
            const Icon = PIECE_ICON[p.id] ?? Sparkles;
            const tone = PIECE_TONE[i % PIECE_TONE.length];
            const fixes = p.fixes.map((id) => weak.get(id)).filter((x): x is AnalysisArea => Boolean(x));
            return (
              <div key={p.id} className="flex flex-col rounded-2xl border border-white/10 p-4 sm:p-5" style={{ background: SURFACE }}>
                <div className="flex items-start gap-3">
                  <Tile tone={tone} n={i + 1}>
                    <Icon className={`h-5 w-5 ${TONE[tone].icon}`} />
                  </Tile>
                  <p className="pt-0.5 text-[15px] font-bold leading-snug text-white">{p.title}</p>
                </div>
                <p className="mt-3 text-[13.5px] leading-relaxed" style={{ color: MUTED }}>
                  {p.body}
                </p>
                {fixes.length > 0 && (
                  <div className="mt-auto flex flex-wrap items-center gap-1.5 pt-3">
                    <span className="text-[10px] font-black uppercase tracking-[0.16em] text-neutral-500">Fixes</span>
                    {fixes.map((a) => (
                      <a
                        key={a.id}
                        href={`#area-${a.id}`}
                        className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold"
                        style={{ color: STATUS_TONE[a.status].fg, background: STATUS_TONE[a.status].bg }}
                      >
                        <span className="h-1.5 w-1.5 rounded-full" style={{ background: STATUS_TONE[a.status].dot }} />
                        {a.name}
                      </a>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <div className="mt-6">
          <Kicker tone="text-emerald-300">Everything in the engagement</Kicker>
          <ul className="mt-3 grid gap-2 sm:grid-cols-2">
            {INCLUDED.map((item) => (
              <li key={item} className="flex items-start gap-2.5 rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-3">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" aria-hidden="true" />
                <span className="text-[13.5px] leading-snug text-white/90">{item}</span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* What it costs */}
      <section id="pricing" className="lp-card rounded-2xl border border-white/10 bg-white/[0.04] p-5 sm:p-7" style={{ scrollMarginTop: 72 }}>
        <div className="text-center">
          <Kicker>What it costs</Kicker>
          <h2 className="mt-2 text-2xl font-bold tracking-tight text-white sm:text-3xl" style={SYNE}>
            One monthly fee. No setup fee.
          </h2>
        </div>

        <div className="mt-6">
          {prices.map((p, i) => (
            <div key={p.label}>
              {i > 0 && <Join />}
              <div
                className={`rounded-2xl border p-5 ${p.highlight ? "border-emerald-400/55 shadow-[0_0_50px_-16px_rgba(52,211,153,0.6)]" : "border-white/10"}`}
                style={{ background: SURFACE }}
              >
                <div className="flex items-center justify-between gap-3">
                  <Tile tone={p.tone} n={p.n}>
                    {p.icon}
                  </Tile>
                  <span className={`text-right text-[10px] font-bold uppercase tracking-[0.16em] sm:text-[11px] ${TONE[p.tone].label}`}>{p.label}</span>
                </div>
                <div className="mt-4 flex flex-wrap items-baseline gap-x-2 gap-y-1">
                  <span className="whitespace-nowrap text-[2.4rem] font-black leading-none tracking-tight text-white sm:text-5xl">{p.value}</span>
                  <span className="text-sm font-bold text-white/70 sm:text-base">{p.unit}</span>
                </div>
                <p className="mt-3 text-[13px] leading-snug sm:text-sm" style={{ color: MUTED }}>
                  {p.note}
                </p>
              </div>
            </div>
          ))}
        </div>

        <div className="mt-5 rounded-2xl border border-white/10 p-4 sm:p-5" style={{ background: SURFACE }}>
          <Kicker tone="text-amber-300">How the {OFFER.percent} works</Kicker>
          <p className="mt-1.5 text-[15px] font-bold leading-snug text-white">
            Your {OFFER.monthly} covers the first {OFFER.threshold} of net attributed revenue each month. Above {OFFER.threshold}, we bill {OFFER.percent} of the difference.
          </p>
          <p className="mt-1.5 text-[13px] leading-snug" style={{ color: MUTED }}>
            Net attributed revenue is what the clients the Nexli system brought you paid that month, minus the agreed ad spend and commissions. Your referrals and other sales are not part of it, and it is not your firm&apos;s net profit.
          </p>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <Month label="A quiet month" m={QUIET_MONTH} tone="emerald" />
            <Month label="A growth month" m={GROWTH_MONTH} tone="amber" />
          </div>
        </div>

        <div className="mt-5 rounded-2xl border border-white/10 p-4 sm:p-6" style={{ background: SURFACE }}>
          <Kicker>Where your money goes</Kicker>
          <div className="mt-5 flex items-stretch gap-2 sm:gap-3">
            <div className="flex shrink-0 flex-col items-center justify-center gap-2">
              <Tile tone="cyan">
                <Building2 className="h-5 w-5 text-cyan-300" />
              </Tile>
              <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-white/55">Your firm</span>
            </div>
            <div className="relative flex flex-1 flex-col justify-center gap-4">
              <span aria-hidden="true" className="absolute bottom-[22%] left-0 top-[22%] w-[2px] rounded-full bg-white/15" />
              <Lane color="#10B981" logo={<NexliMark className="h-3 w-auto" />} name="Nexli" amount={`${OFFER.monthly} monthly minimum`} detail={`+ ${OFFER.percent} of net attributed revenue above ${OFFER.threshold}`} delay={0} />
              <Lane color="#0081FB" logo={<MetaLogo className="h-5 w-5" />} name="Meta" amount={`${OFFER.adRange} a month`} detail="Your separately funded advertising budget" delay={1.1} />
            </div>
          </div>
        </div>

        <div className="relative mt-5 overflow-hidden rounded-2xl border py-5 pl-6 pr-5 sm:pl-7" style={{ borderColor: "rgba(20,168,119,0.4)", background: "linear-gradient(160deg, #0c2620 0%, #0a1020 100%)" }}>
          <span aria-hidden="true" className="absolute inset-y-0 left-0 w-1" style={{ background: "#14A877" }} />
          <Kicker tone="text-emerald-300">The terms</Kicker>
          <ul className="mt-3 space-y-3.5">
            {terms.map(({ Icon, title, body }) => (
              <li key={title} className="flex items-start gap-3">
                <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-emerald-500/30 bg-emerald-500/15">
                  <Icon className="h-3.5 w-3.5 text-emerald-400" strokeWidth={2.25} aria-hidden="true" />
                </span>
                <span>
                  <span className="flex items-center gap-1.5 text-sm font-bold text-white sm:text-[15px]">
                    {title}
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
                  </span>
                  <span className="mt-0.5 block text-[13px] leading-snug" style={{ color: MUTED }}>
                    {body}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* The next step: the follow-up call */}
      <ShimmerBox id="book">
        <div className="text-center">
          <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-cyan-400/30 bg-cyan-500/15" style={{ animation: "lp-float 3.5s ease-in-out infinite" }}>
            <CalendarCheck className="h-6 w-6 text-cyan-200" />
          </span>
          <p className="mt-4 text-[10px] font-black uppercase tracking-[0.2em] text-cyan-200/90">Your next step</p>
          <h2 className="mt-1 text-2xl font-bold leading-tight text-white sm:text-3xl" style={SYNE}>
            Let&apos;s go over your engagement together
          </h2>
          <p className="mx-auto mt-2 max-w-lg text-[15px] leading-relaxed text-neutral-300">
            Book a follow-up call and I&apos;ll walk you through the engagement line by line and answer every question before anything is signed.
          </p>
          <div className="mt-6 flex flex-col items-stretch justify-center gap-3 sm:flex-row sm:items-center">
            <a
              href={FOLLOW_UP_CALL_URL}
              target="_blank"
              rel="noreferrer"
              className="flex min-h-12 items-center justify-center gap-2 rounded-full bg-blue-600 px-7 py-3 text-sm font-bold text-white shadow-xl shadow-blue-600/25 transition hover:scale-[1.02] hover:bg-blue-500 active:scale-[0.98]"
            >
              Book your follow-up call <ArrowRight className="h-4 w-4" />
            </a>
            <a
              href={`tel:${OFFER_PHONE.tel}`}
              className="flex min-h-12 items-center justify-center gap-2 rounded-full border border-white/15 bg-white/5 px-6 py-3 text-sm font-semibold text-white transition hover:bg-white/10"
            >
              <Phone className="h-4 w-4 text-cyan-300" /> {OFFER_PHONE.display}
            </a>
          </div>
        </div>
      </ShimmerBox>
    </>
  );
}
