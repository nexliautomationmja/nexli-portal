import { ArrowRight, BookUser, CircleAlert, FileText, Flag, Gauge, Globe, GraduationCap, Handshake, Headphones, ListChecks, Magnet, NotebookPen, Target, TrendingDown, TrendingUp } from "lucide-react";
import { DOC_HEADING, DOC_TITLE } from "@/lib/sales-calls/doc-style";
import { DocCard, DocHero, DocShell, Paras, ScoreRing, ShimmerBox, Signature, STATUS_TONE, StatusChip, TONE, docDate } from "@/components/sales-calls/doc-page";
import type { DocNavItem } from "@/components/sales-calls/doc-nav";
import { OfferSection } from "@/components/sales-calls/offer-section";
import { methodArea, type AreaStatus } from "@/lib/sales-calls/methodology";
import { VoicePlayer } from "@/components/sales-calls/voice-player";
import { minutesLabel, type Analysis, type VoicePlayback } from "@/lib/sales-calls/types";

/**
 * The prospect's Bottleneck Analysis (Dec 8 2026, Marcel: "a Nexli-branded
 * document with the true bottleneck analysis … based off of our methodology";
 * then "look pretty sick … kind of how when we send off engagements it takes
 * them to an engagement page. Of course I still want it to be a document").
 * On the engagement letter page's design: the hero with the scorecard ring,
 * then the document in numbered cards: a note from Marcel, the real numbers
 * (what it leads with), where they want to be, the scorecard, THE bottleneck,
 * each area (what we heard, what it's costing them, what good looks like),
 * the plan of action and his sign-off. Their call notes are a link away.
 *
 * With Daniela's voice note (Dec 8 2026, Marcel: "two ways: the text-based
 * version … [or] the simple down version with Daniela's voice notes"), the
 * page opens on the Listen view: the score, their #1 bottleneck, Daniela's
 * voice note (with the read-along) and what working with Nexli includes;
 * the full written analysis is one tap away.
 */

export type DocView = "listen" | "read";

const AREA_ICON: Record<string, typeof Globe> = {
  presence: Globe,
  acquisition: Magnet,
  growth: TrendingUp,
  capacity: Gauge,
  offer: Target,
  book: BookUser,
  education: GraduationCap,
  sales: Handshake,
};

export function BottleneckDocument({
  name,
  firm,
  date: iso,
  analysis: a,
  notesHref,
  embedded = false,
  voice = null,
  view = "read",
  viewHref = null,
  onView,
}: {
  name: string;
  firm: string | null;
  date: string;
  analysis: Analysis;
  /** Their call notes; null on a preview inside the portal. */
  notesHref: string | null;
  /** Inside the portal (a live preview): the document alone, no page around it. */
  embedded?: boolean;
  /** Daniela's voice note (null = the written analysis only). */
  voice?: VoicePlayback | null;
  /** Which version: Daniela's (listen) or the full written one (read). Listen only shows with a voice note. */
  view?: DocView;
  /** The prospect's page: links to each version. */
  viewHref?: { listen: string; read: string } | null;
  /** The portal's preview: switches versions in place. */
  onView?: (v: DocView) => void;
}) {
  const first = name.trim().split(/\s+/)[0] || name;
  const date = docDate(iso);
  const areas = a.areas ?? [];
  const discussed = areas.filter((x) => x.status !== "not-discussed");
  const [top, ...more] = a.bottlenecks.filter((b) => b.title.trim());
  const lead = a.lead?.title.trim() ? a.lead : null;
  const plan = a.plan.filter((s) => s.step.trim());
  // What working with Nexli includes, the price and the follow-up call (Marcel's per-analysis switch; on unless he turns it off).
  const offer = a.offer !== false;
  const icon = (id: string, cls: string) => {
    const I = AREA_ICON[id] ?? ListChecks;
    return <I className={cls} />;
  };

  const listening = Boolean(voice) && view === "listen";

  const nav: DocNavItem[] = listening
    ? [
        { id: "overview", label: "Overview" },
        ...(areas.length ? [{ id: "scorecard", label: "Your score" }] : []),
        ...(top ? [{ id: "bottleneck", label: "#1 bottleneck" }] : []),
        { id: "listen", label: "Daniela's breakdown" },
        ...(offer ? [{ id: "included", label: "What's included" }, { id: "pricing", label: "What it costs" }, { id: "book", label: "Book a call" }] : []),
      ]
    : [
    { id: "overview", label: "Overview" },
    ...(lead ? [{ id: "numbers", label: "The real numbers" }] : []),
    ...(a.goal.trim() ? [{ id: "goal", label: "Where you want to be" }] : []),
    ...(areas.length ? [{ id: "scorecard", label: "Scorecard" }] : []),
    ...(top ? [{ id: "bottleneck", label: "#1 bottleneck" }] : []),
    ...discussed.map((x, i) => ({ id: `area-${x.id}`, label: x.name, num: i + 1 })),
    ...(plan.length ? [{ id: "plan", label: "Plan of action" }] : []),
    { id: "next", label: "Next steps" },
    ...(offer ? [{ id: "included", label: "What's included" }, { id: "pricing", label: "What it costs" }, { id: "book", label: "Book a call" }] : []),
  ];

  const hero = (
    <DocHero
      id="overview"
      compact={embedded}
      eyebrow={firm ? `${firm} · prepared for ${name}` : `Prepared for ${name}`}
      lead="Your"
      accent="Bottleneck Analysis"
      sub={
        <>
          From our call on <span className="font-semibold text-white">{date}</span>.{" "}
          {listening && voice
            ? `Daniela, Nexli's AI avatar, walks you through all of it in ${minutesLabel(voice.seconds)}: your score, your #1 bottleneck and the plan.`
            : areas.length
            ? `${areas.length} areas of your firm, scored the way Nexli analyzes a firm, your #1 bottleneck and a plan of action.`
            : "What we found and a plan of action."}
        </>
      }
      meta={
        areas.length ? (
          <span className="inline-flex flex-wrap items-center justify-center gap-x-3 gap-y-1 sm:justify-start">
            {(["in-place", "needs-work", "missing"] as AreaStatus[]).map((s) => (
              <span key={s} className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full" style={{ background: STATUS_TONE[s].dot }} />
                {areas.filter((x) => x.status === s).length} {s === "in-place" ? "in place" : s === "needs-work" ? "need work" : "missing"}
              </span>
            ))}
          </span>
        ) : undefined
      }
      aside={areas.length ? <ScoreRing statuses={areas.map((x) => x.status)} size={embedded ? 128 : 148} /> : undefined}
    />
  );

  const scorecard = (index: number) => (
      <DocCard id="scorecard" eyebrow="The scorecard" title="Where your firm stands" icon={<ListChecks className="h-[22px] w-[22px] text-blue-300" />} tone="blue" index={index}>
        <div className="grid gap-2 min-[480px]:grid-cols-2">
          {areas.map((x) => {
            const tile = (
              <>
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl" style={{ background: STATUS_TONE[x.status].bg }}>
                  {icon(x.id, "h-4 w-4")}
                </span>
                <span className="min-w-0">
                  <span className="block text-sm font-bold leading-tight text-white">{x.name}</span>
                  <span className="mt-1 block">
                    <StatusChip status={x.status} />
                  </span>
                </span>
              </>
            );
            const cls = "flex min-h-16 items-center gap-3 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2.5";
            return x.status === "not-discussed" ? (
              <div key={x.id} className={`${cls} opacity-70`} style={{ color: STATUS_TONE[x.status].fg }}>
                {tile}
              </div>
            ) : (
              <a key={x.id} href={`#area-${x.id}`} className={`${cls} transition hover:border-white/20 hover:bg-white/[0.06]`} style={{ color: STATUS_TONE[x.status].fg }}>
                {tile}
              </a>
            );
          })}
        </div>
      </DocCard>
  );

  const bottleneck = top ? (
      <ShimmerBox id="bottleneck">
        <div className="flex items-start gap-3">
          <div className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl ${TONE.rose.chip}`} style={{ filter: TONE.rose.glow, animation: "lp-float 3.5s ease-in-out infinite" }}>
            <CircleAlert className="h-[22px] w-[22px] text-rose-300" />
          </div>
          <div className="min-w-0">
            <p className="text-[10px] font-black uppercase tracking-[0.2em] text-cyan-200/90">Your #1 bottleneck</p>
            <h2 className="mt-1 text-2xl font-bold leading-tight text-white sm:text-[1.7rem]" style={DOC_HEADING}>
              {top.title}
            </h2>
          </div>
        </div>
        {top.why.trim() && <Paras text={top.why} className="mt-4 text-[15px] leading-relaxed text-white/90" />}
        {more.length > 0 && (
          <div className="mt-5 space-y-2.5 border-t border-white/10 pt-4">
            <p className="text-[10px] font-black uppercase tracking-[0.2em] text-neutral-400">Also holding you back</p>
            {more.map((b, i) => (
              <div key={i} className="rounded-xl border border-white/10 bg-white/[0.04] px-4 py-3">
                <p className="text-sm font-bold text-white">{b.title}</p>
                {b.why.trim() && <p className="mt-1 text-sm leading-relaxed text-neutral-300">{b.why}</p>}
              </div>
            ))}
          </div>
        )}
      </ShimmerBox>
  ) : null;

  let n = 0;
  const next = () => ++n;

  // The two versions, side by side at the top (only with a voice note).
  const switcher = voice ? (
    <div className="lp-card grid grid-cols-2 gap-1.5 rounded-2xl border border-white/10 bg-white/[0.04] p-1.5" role="tablist" aria-label="How you'd like it">
      {(
        [
          ["listen", <Headphones key="i" className="h-4 w-4" />, "Listen", `Daniela · ${minutesLabel(voice.seconds)}`],
          ["read", <FileText key="i" className="h-4 w-4" />, "Read", "The full analysis"],
        ] as const
      ).map(([v, icon, title, sub]) => {
        const on = view === v || (v === "read" && !listening);
        const cls = `flex min-h-14 items-center justify-center gap-2.5 rounded-xl px-3 py-2 text-left transition ${
          on ? "bg-gradient-to-r from-blue-600 to-cyan-600 text-white shadow-lg shadow-cyan-500/20" : "text-neutral-300 hover:bg-white/[0.06] hover:text-white"
        }`;
        const inner = (
          <>
            <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${on ? "bg-white/20" : "bg-white/[0.06]"}`}>{icon}</span>
            <span className="min-w-0">
              <span className="block text-sm font-bold leading-tight">{title}</span>
              <span className={`block truncate text-[11px] ${on ? "text-white/80" : "text-neutral-500"}`}>{sub}</span>
            </span>
          </>
        );
        return viewHref ? (
          <a key={v} href={viewHref[v]} role="tab" aria-selected={on} className={cls}>
            {inner}
          </a>
        ) : (
          <button key={v} type="button" role="tab" aria-selected={on} onClick={() => onView?.(v)} className={cls}>
            {inner}
          </button>
        );
      })}
    </div>
  ) : null;

  if (listening && voice) {
    return (
      <DocShell badge="Bottleneck Analysis" icon={<ListChecks className="h-3.5 w-3.5 text-cyan-300" />} embedded={embedded} nav={nav} navLabel="Your analysis" hero={hero}>
        {switcher}
        {areas.length > 0 && scorecard(1)}
        {bottleneck}
        <section id="listen" className="lp-card rounded-2xl border border-cyan-400/25 bg-gradient-to-br from-blue-600/[0.12] via-white/[0.03] to-cyan-500/[0.08] p-5 sm:p-7" style={{ scrollMarginTop: 72 }}>
          <p className="text-[10px] font-black uppercase tracking-[0.2em] text-cyan-300">Your analysis, broken down</p>
          <h2 className="mt-1 text-2xl font-bold leading-tight text-white sm:text-[1.7rem]" style={DOC_HEADING}>
            Daniela walks you through every point
          </h2>
          <p className="mt-2 text-[15px] leading-relaxed text-neutral-300">
            The real numbers, your score, each area of your firm and the plan, in plain English. Follow along below as she talks.
          </p>
          <div className="mt-5">
            <VoicePlayer src={voice.src} seconds={voice.seconds} cues={voice.cues} firstName={first} />
          </div>
          {viewHref ? (
            <a
              href={viewHref.read}
              className="mt-5 flex min-h-14 items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/[0.04] px-4 py-3 text-sm font-bold text-white transition hover:bg-white/[0.08]"
            >
              <span className="flex items-center gap-2.5">
                <FileText className="h-4 w-4 text-cyan-300" /> Prefer to read it? The full written analysis
              </span>
              <ArrowRight className="h-4 w-4 text-cyan-300" />
            </a>
          ) : null}
        </section>
        {offer && <OfferSection areas={areas} />}
      </DocShell>
    );
  }

  return (
    <DocShell badge="Bottleneck Analysis" icon={<ListChecks className="h-3.5 w-3.5 text-cyan-300" />} embedded={embedded} nav={nav} navLabel="Your analysis" hero={hero}>
      {switcher}
      {/* A note from Marcel */}
      <section className="lp-card rounded-2xl border border-white/10 bg-white/[0.04] p-5 sm:p-6" style={{ animationDelay: "0.1s" }}>
        <p className="text-[10px] font-black uppercase tracking-[0.2em] text-neutral-400">A note before you read</p>
        <div className="mt-3 text-[15px] leading-relaxed text-neutral-200">
          <p className="mb-3 font-semibold text-white">Hi {first},</p>
          {a.intro.trim() ? <Paras text={a.intro} /> : null}
        </div>
      </section>

      {lead && (
        <section
          id="numbers"
          className="lp-card relative overflow-hidden rounded-2xl border border-amber-300/30 p-5 sm:p-7"
          style={{ background: "linear-gradient(135deg, rgba(245,158,11,0.16) 0%, rgba(244,63,94,0.08) 55%, rgba(2,6,23,0.4) 100%)", boxShadow: "0 0 40px -16px rgba(251,191,36,0.55)", scrollMarginTop: 72 }}
        >
          <div className="flex items-start gap-3">
            <div className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl ${TONE.amber.chip}`} style={{ filter: TONE.amber.glow }}>
              <TrendingDown className="h-[22px] w-[22px] text-amber-300" />
            </div>
            <div className="min-w-0">
              <p className="text-[10px] font-black uppercase tracking-[0.2em] text-amber-200/90">The real numbers</p>
              <h2 className="mt-1 text-xl font-bold leading-snug text-white sm:text-2xl" style={DOC_TITLE}>
                {lead.title}
              </h2>
            </div>
          </div>
          {lead.body.trim() && <Paras text={lead.body} className="mt-4 text-[15px] leading-relaxed text-neutral-100" />}
        </section>
      )}

      {a.goal.trim() && (
        <DocCard id="goal" eyebrow="Where you want to be" title={a.goal.trim()} icon={<Flag className="h-[22px] w-[22px] text-cyan-300" />} tone="cyan" index={next()} />
      )}

      {areas.length > 0 && scorecard(next())}

      {bottleneck}

      {discussed.map((x, i) => {
        const tone = STATUS_TONE[x.status].tone;
        const blocks = (
          [
            [methodArea(x.id)?.heardLabel ?? "What we heard", x.heard, "plain"],
            ["What it's costing you", x.impact, "rose"],
            ["What good looks like", x.fix, "cyan"],
          ] as const
        ).filter(([, v]) => v.trim());
        return (
          <DocCard
            key={x.id}
            id={`area-${x.id}`}
            eyebrow={`Area ${i + 1} of ${discussed.length}`}
            title={x.name}
            icon={icon(x.id, `h-[22px] w-[22px] ${TONE[tone].icon}`)}
            tone={tone}
            index={next()}
            right={<StatusChip status={x.status} />}
          >
            <div className="space-y-3">
              {blocks.map(([k, v, kind]) =>
                kind === "plain" ? (
                  <div key={k}>
                    <p className="text-[10px] font-black uppercase tracking-[0.2em] text-neutral-400">{k}</p>
                    <Paras text={v} className="mt-1 text-[15px] leading-relaxed text-neutral-200" />
                  </div>
                ) : (
                  <div key={k} className={`rounded-xl px-4 py-3 ${TONE[kind].strip}`}>
                    <p className={`mb-1 text-[10px] font-black uppercase tracking-[0.2em] ${TONE[kind].label}`}>{k}</p>
                    <Paras text={v} className="text-[15px] leading-relaxed text-white" />
                  </div>
                )
              )}
            </div>
          </DocCard>
        );
      })}

      {plan.length > 0 && (
        <DocCard id="plan" eyebrow="What to do next" title="Your plan of action" icon={<Target className="h-[22px] w-[22px] text-emerald-300" />} tone="emerald" index={next()}>
          <ol className="relative">
            {plan.map((s, i) => (
              <li key={i} className="relative flex gap-4 pb-6 last:pb-0">
                {i < plan.length - 1 && <span aria-hidden="true" className="absolute bottom-0 left-[15px] top-9 w-px bg-gradient-to-b from-cyan-400/50 to-blue-500/10" />}
                <span className="relative z-10 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-blue-500 to-cyan-500 text-xs font-black text-white shadow-lg shadow-cyan-500/20">
                  {i + 1}
                </span>
                <div className="min-w-0 pt-1">
                  <p className="font-bold leading-snug text-white">{s.step}</p>
                  {s.detail.trim() && <Paras text={s.detail} className="mt-1.5 text-[15px] leading-relaxed text-neutral-300" />}
                </div>
              </li>
            ))}
          </ol>
        </DocCard>
      )}

      <section id="next" className="lp-card rounded-2xl border border-white/10 bg-white/[0.04] p-5 sm:p-6" style={{ scrollMarginTop: 72 }}>
        <p className="text-[10px] font-black uppercase tracking-[0.2em] text-neutral-400">Next steps</p>
        {a.closing.trim() ? <Paras text={a.closing} className="mt-3 text-[15px] leading-relaxed text-neutral-200" /> : null}
        <div className="mt-6">
          <Signature />
        </div>
        {notesHref && (
          <a
            href={notesHref}
            className="mt-6 flex min-h-14 items-center justify-between gap-3 rounded-xl border border-cyan-400/30 bg-cyan-500/[0.07] px-4 py-3 text-sm font-bold text-white transition hover:bg-cyan-500/[0.12]"
          >
            <span className="flex items-center gap-2.5">
              <NotebookPen className="h-4 w-4 text-cyan-300" /> Your call notes, as I wrote them
            </span>
            <ArrowRight className="h-4 w-4 text-cyan-300" />
          </a>
        )}
      </section>

      {offer && <OfferSection areas={areas} />}
    </DocShell>
  );
}
