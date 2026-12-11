import { ArrowRight, BookUser, ChevronDown, CircleAlert, FileText, Flag, Gauge, Globe, GraduationCap, Handshake, Headphones, ListChecks, Magnet, NotebookPen, Target, TrendingDown, TrendingUp } from "lucide-react";
import { DOC_HEADING } from "@/lib/sales-calls/doc-style";
import { DocCard, DocHero, DocShell, ScoreRing, Signature, STATUS_TONE, StatusChip, TONE, docDate } from "@/components/sales-calls/doc-page";
import type { DocNavItem } from "@/components/sales-calls/doc-nav";
import { OfferSection } from "@/components/sales-calls/offer-section";
import { FunnelSection } from "@/components/sales-calls/funnel-section";
import { shownPicks } from "@/lib/sales-calls/funnels";
import { methodArea, type AreaStatus } from "@/lib/sales-calls/methodology";
import { VoicePlayer } from "@/components/sales-calls/voice-player";
import { minutesLabel, type Analysis, type AnalysisArea, type VoicePlayback } from "@/lib/sales-calls/types";

/**
 * The prospect's Bottleneck Analysis (Dec 8 2026, Marcel: "a Nexli-branded
 * document with the true bottleneck analysis … based off of our methodology";
 * then "look pretty sick … kind of how when we send off engagements it takes
 * them to an engagement page. Of course I still want it to be a document").
 * On the engagement letter page's design, two ways to take it:
 *
 * Listen (with Daniela's voice note; Marcel: "Make the voice version just the
 * score and goes straight to Daniela's voice note … get rid of the read
 * along"): the score, her voice note, then what working with Nexli includes.
 *
 * Read (Marcel: "compress how long it is but still give the prospect the brief
 * synopsis … without being a long document with word vomit [that] prevents
 * them from getting to the offer below it"): the score, an at-a-glance box
 * (the real numbers, the #1 bottleneck, where they want to be), one line per
 * area and the plan's steps, each opening to the full detail on a tap, then
 * the offer. Their call notes are a link away.
 *
 * Both show the funnel we recommend for their team (Dec 11 2026,
 * funnel-section.tsx): under the plan when they read, under Daniela's voice
 * note when they listen.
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

/** The first sentence of a passage (for a one-line version). */
function firstSentence(text: string, max = 200): string {
  const t = text.replace(/\s+/g, " ").trim();
  const m = /^.*?[.!?](?=\s|$)/.exec(t);
  const s = (m ? m[0] : t).trim();
  return s.length > max ? `${s.slice(0, max - 1).replace(/\s+\S*$/, "")}…` : s;
}

/** An area in one line: Claude's takeaway, else the first sentence of what it's costing them (analyses from before the takeaway). */
const oneLine = (x: AnalysisArea) => x.brief?.trim() || firstSentence(x.impact || x.fix || x.heard, 170);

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
  /** Which version: Daniela's (listen) or the short written one (read). Listen only shows with a voice note. */
  view?: DocView;
  /** The prospect's page: links to each version. */
  viewHref?: { listen: string; read: string } | null;
  /** The portal's preview: switches versions in place. */
  onView?: (v: DocView) => void;
}) {
  const first = name.trim().split(/\s+/)[0] || name;
  const date = docDate(iso);
  const areas = a.areas ?? [];
  const [top, ...more] = a.bottlenecks.filter((b) => b.title.trim());
  const lead = a.lead?.title.trim() ? a.lead : null;
  const plan = a.plan.filter((s) => s.step.trim());
  // What working with Nexli includes, the price and the follow-up call (Marcel's per-analysis switch; on unless he turns it off).
  const offer = a.offer !== false;
  // The funnel to run their ads into, one starred (absent on older analyses or taken off).
  const funnel = shownPicks(a.funnels ?? undefined).some((p) => p.fit === "best");
  const funnelNav: DocNavItem[] = funnel ? [{ id: "funnel", label: "Your funnel" }] : [];
  const offerNav: DocNavItem[] = offer
    ? [
        { id: "included", label: "What's included" },
        { id: "pricing", label: "What it costs" },
        { id: "book", label: "Book a call" },
      ]
    : [];
  const icon = (id: string, cls: string) => {
    const I = AREA_ICON[id] ?? ListChecks;
    return <I className={cls} />;
  };

  const listening = Boolean(voice) && view === "listen";

  const nav: DocNavItem[] = listening
    ? [{ id: "overview", label: "Your score" }, { id: "listen", label: "Daniela's breakdown" }, ...funnelNav, ...offerNav]
    : [
        { id: "overview", label: "Your score" },
        ...(lead || top || a.goal.trim() ? [{ id: "glance", label: "At a glance" }] : []),
        ...(areas.length ? [{ id: "scorecard", label: "Area by area" }] : []),
        ...(plan.length ? [{ id: "plan", label: "Plan of action" }] : []),
        ...funnelNav,
        ...offerNav,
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
            ? `Daniela, Nexli's AI avatar, walks you through all of it in ${minutesLabel(voice.seconds)}.`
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

  // The two versions, side by side at the top (only with a voice note).
  const switcher = voice ? (
    <div className="lp-card grid grid-cols-2 gap-1.5 rounded-2xl border border-white/10 bg-white/[0.04] p-1.5" role="tablist" aria-label="How you'd like it">
      {(
        [
          ["listen", <Headphones key="i" className="h-4 w-4" />, "Listen", `Daniela · ${minutesLabel(voice.seconds)}`],
          ["read", <FileText key="i" className="h-4 w-4" />, "Read", "The short version"],
        ] as const
      ).map(([v, ic, title, sub]) => {
        const on = view === v || (v === "read" && !listening);
        const cls = `flex min-h-14 items-center justify-center gap-2.5 rounded-xl px-3 py-2 text-left transition ${
          on ? "bg-gradient-to-r from-blue-600 to-cyan-600 text-white shadow-lg shadow-cyan-500/20" : "text-neutral-300 hover:bg-white/[0.06] hover:text-white"
        }`;
        const inner = (
          <>
            <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${on ? "bg-white/20" : "bg-white/[0.06]"}`}>{ic}</span>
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

  const shell = (children: React.ReactNode) => (
    <DocShell badge="Bottleneck Analysis" icon={<ListChecks className="h-3.5 w-3.5 text-cyan-300" />} embedded={embedded} nav={nav} navLabel="Your analysis" hero={hero}>
      {children}
    </DocShell>
  );

  // ── Listen: the score (the hero), then straight to Daniela ──
  if (listening && voice) {
    return shell(
      <>
        {switcher}
        <section id="listen" className="lp-card rounded-2xl border border-cyan-400/25 bg-gradient-to-br from-blue-600/[0.12] via-white/[0.03] to-cyan-500/[0.08] p-5 sm:p-7" style={{ scrollMarginTop: 72 }}>
          <p className="text-[10px] font-black uppercase tracking-[0.2em] text-cyan-300">Your analysis, broken down</p>
          <h2 className="mt-1 text-2xl font-bold leading-tight text-white sm:text-[1.7rem]" style={DOC_HEADING}>
            Daniela walks you through every point
          </h2>
          <p className="mt-2 text-[15px] leading-relaxed text-neutral-300">The real numbers, your #1 bottleneck, each area of your firm and the plan, in plain English.</p>
          <div className="mt-5">
            <VoicePlayer src={voice.src} seconds={voice.seconds} firstName={first} />
          </div>
        </section>
        {funnel && <FunnelSection picks={a.funnels} index={1} />}
        {offer && <OfferSection areas={areas} />}
      </>
    );
  }

  // ── Read: the short version ──
  const glance = [
    lead && { key: "numbers", label: "The real numbers", tone: "amber" as const, Icon: TrendingDown, title: lead.title, body: firstSentence(lead.body) },
    top && {
      key: "bottleneck",
      label: "Your #1 bottleneck",
      tone: "rose" as const,
      Icon: CircleAlert,
      title: top.title,
      body: [firstSentence(top.why), more.length ? `Also holding you back: ${more.map((b) => b.title).join(" · ")}.` : ""].filter(Boolean).join(" "),
    },
    a.goal.trim() && { key: "goal", label: "Where you want to be", tone: "cyan" as const, Icon: Flag, title: firstSentence(a.goal, 220), body: "" },
  ].filter(Boolean) as { key: string; label: string; tone: "amber" | "rose" | "cyan"; Icon: typeof Flag; title: string; body: string }[];

  const chevron = <ChevronDown aria-hidden="true" className="h-4 w-4 shrink-0 text-neutral-500 transition group-open:rotate-180" />;
  let n = 0;
  const next = () => ++n;

  return shell(
    <>
      {switcher}

      {glance.length > 0 && (
        <section id="glance" className="lp-card rounded-2xl border border-white/10 bg-white/[0.04] p-5 sm:p-6" style={{ scrollMarginTop: 72 }}>
          <p className="text-[15px] leading-relaxed text-neutral-200">
            <span className="font-semibold text-white">Hi {first},</span> here&apos;s the short version of what we found.
          </p>
          <div className="mt-4 space-y-2.5">
            {glance.map((g) => (
              <div key={g.key} className={`flex items-start gap-3 rounded-xl px-3.5 py-3 ${TONE[g.tone].strip}`}>
                <span className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${TONE[g.tone].chip}`}>
                  <g.Icon className={`h-4 w-4 ${TONE[g.tone].icon}`} />
                </span>
                <span className="min-w-0">
                  <span className={`block text-[10px] font-black uppercase tracking-[0.18em] ${TONE[g.tone].label}`}>{g.label}</span>
                  <span className="mt-0.5 block font-bold leading-snug text-white">{g.title}</span>
                  {g.body && <span className="mt-1 block text-sm leading-relaxed text-neutral-300">{g.body}</span>}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}

      {areas.length > 0 && (
        <DocCard id="scorecard" eyebrow="Area by area" title="Where your firm stands" icon={<ListChecks className="h-[22px] w-[22px] text-blue-300" />} tone="blue" index={next()}>
          <div className="space-y-2">
            {areas.map((x) => {
              const head = (
                <>
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl" style={{ background: STATUS_TONE[x.status].bg, color: STATUS_TONE[x.status].fg }}>
                    {icon(x.id, "h-4 w-4")}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span className="text-sm font-bold leading-tight text-white">{x.name}</span>
                      <StatusChip status={x.status} />
                    </span>
                    {x.status !== "not-discussed" && <span className="mt-1 block text-[13.5px] leading-snug text-neutral-300">{oneLine(x)}</span>}
                  </span>
                </>
              );
              if (x.status === "not-discussed") {
                return (
                  <div key={x.id} id={`area-${x.id}`} className="flex items-center gap-3 rounded-xl border border-white/[0.06] bg-white/[0.02] px-3 py-2.5 opacity-70">
                    {head}
                  </div>
                );
              }
              const blocks = (
                [
                  [methodArea(x.id)?.heardLabel ?? "What we heard", x.heard, "plain"],
                  ["What it's costing you", x.impact, "rose"],
                  ["What good looks like", x.fix, "cyan"],
                ] as const
              ).filter(([, v]) => v.trim());
              return (
                <details key={x.id} id={`area-${x.id}`} className="group rounded-xl border border-white/10 bg-white/[0.03] open:bg-white/[0.05]" style={{ scrollMarginTop: 72 }}>
                  <summary className="flex cursor-pointer list-none items-start gap-3 px-3 py-2.5 [&::-webkit-details-marker]:hidden">
                    {head}
                    <span className="mt-2.5">{chevron}</span>
                  </summary>
                  <div className="space-y-2.5 px-3 pb-3 pt-0.5 sm:pl-[3.75rem]">
                    {blocks.map(([k, v, kind]) =>
                      kind === "plain" ? (
                        <div key={k}>
                          <p className="text-[10px] font-black uppercase tracking-[0.18em] text-neutral-400">{k}</p>
                          <p className="mt-0.5 text-sm leading-relaxed text-neutral-200">{v}</p>
                        </div>
                      ) : (
                        <div key={k} className={`rounded-lg px-3 py-2 ${TONE[kind].strip}`}>
                          <p className={`text-[10px] font-black uppercase tracking-[0.18em] ${TONE[kind].label}`}>{k}</p>
                          <p className="mt-0.5 text-sm leading-relaxed text-white">{v}</p>
                        </div>
                      )
                    )}
                  </div>
                </details>
              );
            })}
          </div>
          <p className="mt-3 text-[11px] text-neutral-500">Tap an area for what we heard, what it&apos;s costing you and what good looks like.</p>
        </DocCard>
      )}

      {plan.length > 0 && (
        <DocCard id="plan" eyebrow="What to do next" title="Your plan of action" icon={<Target className="h-[22px] w-[22px] text-emerald-300" />} tone="emerald" index={next()}>
          <ol className="space-y-1.5">
            {plan.map((s, i) => {
              const num = (
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-blue-500 to-cyan-500 text-xs font-black text-white shadow-lg shadow-cyan-500/20">{i + 1}</span>
              );
              return (
                <li key={i}>
                  {s.detail.trim() ? (
                    <details className="group rounded-xl border border-white/10 bg-white/[0.03] open:bg-white/[0.05]">
                      <summary className="flex cursor-pointer list-none items-center gap-3 px-3 py-2.5 [&::-webkit-details-marker]:hidden">
                        {num}
                        <span className="min-w-0 flex-1 text-sm font-bold leading-snug text-white">{s.step}</span>
                        {chevron}
                      </summary>
                      <p className="px-3 pb-3 text-sm leading-relaxed text-neutral-300 sm:pl-[3.25rem]">{s.detail}</p>
                    </details>
                  ) : (
                    <div className="flex items-center gap-3 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2.5">
                      {num}
                      <span className="text-sm font-bold leading-snug text-white">{s.step}</span>
                    </div>
                  )}
                </li>
              );
            })}
          </ol>
        </DocCard>
      )}

      {funnel && <FunnelSection picks={a.funnels} index={next()} />}

      <section id="next" className="lp-card flex flex-col gap-4 rounded-2xl border border-white/10 bg-white/[0.04] p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6" style={{ scrollMarginTop: 72 }}>
        <div className="min-w-0">
          {a.closing.trim() && <p className="mb-3 text-[15px] leading-relaxed text-neutral-200">{firstSentence(a.closing, 260)}</p>}
          <Signature />
        </div>
        {notesHref && (
          <a
            href={notesHref}
            className="flex min-h-12 shrink-0 items-center justify-between gap-3 rounded-xl border border-cyan-400/30 bg-cyan-500/[0.07] px-4 py-2.5 text-sm font-bold text-white transition hover:bg-cyan-500/[0.12]"
          >
            <span className="flex items-center gap-2.5">
              <NotebookPen className="h-4 w-4 text-cyan-300" /> Your call notes
            </span>
            <ArrowRight className="h-4 w-4 text-cyan-300" />
          </a>
        )}
      </section>

      {offer && <OfferSection areas={areas} />}
    </>
  );
}
