import { ArrowRight, BookOpenText, NotebookPen } from "lucide-react";
import { SYNE } from "@/components/launch-pad/primitives";
import { InkView } from "@/components/sales-calls/doc";
import { DocCard, DocHero, DocShell, ShimmerBox, Signature, docDate, type Tone } from "@/components/sales-calls/doc-page";
import type { DocNavItem } from "@/components/sales-calls/doc-nav";
import { DOC } from "@/lib/sales-calls/doc-style";
import { SHARED_SECTIONS } from "@/lib/sales-calls/template";
import type { ApplicationInfo, SectionNotes } from "@/lib/sales-calls/types";

/**
 * The prospect's call notes (/analysis/[token]/notes, or the link itself when
 * there's no analysis), Dec 8 2026: Marcel's handwriting as he wrote it,
 * section by section (no pre-call look, tie-down, coaching or script; sections
 * he didn't write in are left out), on the engagement letter page's design:
 * the hero, the link to their Bottleneck Analysis, what they put in their
 * application, then a numbered card per section with the questions and his
 * writing in white on the document's navy page.
 */

const TONES: Tone[] = ["blue", "cyan", "violet", "emerald", "amber"];

export function NotesDocument({
  name,
  firm,
  date: iso,
  notes,
  application,
  analysisHref,
  embedded = false,
}: {
  name: string;
  firm: string | null;
  date: string;
  notes: Record<string, SectionNotes>;
  application: ApplicationInfo | null;
  /** Their Bottleneck Analysis, when there is one. */
  analysisHref?: string | null;
  /** Inside the portal (a preview): the document alone, no page around it. */
  embedded?: boolean;
}) {
  const first = name.trim().split(/\s+/)[0] || name;
  const date = docDate(iso);
  const written = SHARED_SECTIONS.filter((s) => notes[s.id]?.ink.length || notes[s.id]?.text.trim());
  const facts = application
    ? ([
        ["Annual revenue", application.annualRevenue],
        ["Goal", application.goal],
        ["Timeline", application.timeline],
      ].filter((x) => Boolean(x[1])) as [string, string][])
    : [];

  const nav: DocNavItem[] = [
    { id: "overview", label: "Overview" },
    ...written.map((s, i) => ({ id: `notes-${s.id}`, label: s.title, num: i + 1 })),
    { id: "signed", label: "From Marcel" },
  ];

  const hero = (
    <DocHero
      id="overview"
      compact={embedded}
      eyebrow={firm ? `${firm} · prepared for ${name}` : `Prepared for ${name}`}
      lead="Your"
      accent="Call Notes"
      sub={
        <>
          Hi {first}, here are the notes from our call on <span className="font-semibold text-white">{date}</span>, as I wrote them. Yours to keep.
        </>
      }
      meta={written.length ? `${written.length} section${written.length === 1 ? "" : "s"} · handwritten on the call` : undefined}
      aside={
        <div
          className="hidden h-[132px] w-[132px] shrink-0 items-center justify-center rounded-[2rem] border border-cyan-400/25 bg-gradient-to-br from-blue-600/25 to-cyan-500/15 sm:flex"
          style={{ boxShadow: "0 0 50px -18px rgba(6,182,212,0.7)", animation: "lp-float 4s ease-in-out infinite" }}
        >
          <NotebookPen className="h-12 w-12 text-cyan-200" strokeWidth={1.5} />
        </div>
      }
    />
  );

  return (
    <DocShell badge="Call notes" icon={<NotebookPen className="h-3.5 w-3.5 text-cyan-300" />} embedded={embedded} nav={nav} navLabel="Your notes" hero={hero}>
      {analysisHref && (
        <ShimmerBox>
          <a href={analysisHref} className="flex items-center justify-between gap-4">
            <span className="min-w-0">
              <span className="block text-[10px] font-black uppercase tracking-[0.2em] text-cyan-200/90">Ready for you</span>
              <span className="mt-1 block text-lg font-bold text-white sm:text-xl" style={SYNE}>
                Read your Bottleneck Analysis
              </span>
              <span className="mt-1 block text-sm text-neutral-300">Your scorecard, your #1 bottleneck and a plan of action.</span>
            </span>
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-blue-600 shadow-xl shadow-blue-600/30">
              <ArrowRight className="h-5 w-5 text-white" />
            </span>
          </a>
        </ShimmerBox>
      )}

      {facts.length > 0 && (
        <DocCard eyebrow="From your application" title="Where you told us you are" icon={<BookOpenText className="h-[22px] w-[22px] text-blue-300" />} tone="blue">
          <div className="grid gap-2.5 sm:grid-cols-3">
            {facts.map(([k, v]) => (
              <div key={k} className="rounded-xl border border-white/10 bg-white/[0.03] px-4 py-3">
                <p className="text-[10px] font-black uppercase tracking-[0.2em] text-cyan-300">{k}</p>
                <p className="mt-1 text-sm font-bold text-white">{v}</p>
              </div>
            ))}
          </div>
        </DocCard>
      )}

      {written.length > 0 ? (
        written.map((s, i) => {
          const n = notes[s.id];
          const tone = TONES[i % TONES.length];
          return (
            <DocCard key={s.id} id={`notes-${s.id}`} eyebrow={s.part} title={s.title} icon={<span className="text-base font-black text-white">{i + 1}</span>} tone={tone} index={i + 1}>
              {s.questions.length > 0 && (
                <ul className="space-y-1">
                  {s.questions.map((q, j) => (
                    <li key={j} className="flex gap-2.5 text-[13px] leading-snug text-neutral-400">
                      <span className="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-cyan-400" />
                      <span>{q}</span>
                    </li>
                  ))}
                </ul>
              )}
              {n.ink.length > 0 && (
                <div className="mt-4 rounded-xl border border-white/10 p-2 sm:p-4" style={{ background: DOC.page, boxShadow: "inset 0 1px 0 rgba(255,255,255,0.04)" }}>
                  <InkView ink={n.ink} />
                </div>
              )}
              {n.text.trim() && <p className="mt-3 whitespace-pre-wrap text-[15px] leading-relaxed text-white">{n.text}</p>}
            </DocCard>
          );
        })
      ) : (
        <section className="lp-card rounded-2xl border border-white/10 bg-white/[0.04] p-6 text-sm text-neutral-400">No notes yet.</section>
      )}

      <section id="signed" className="lp-card rounded-2xl border border-white/10 bg-white/[0.04] p-5 sm:p-6" style={{ scrollMarginTop: 72 }}>
        <p className="text-[10px] font-black uppercase tracking-[0.2em] text-neutral-400">From Marcel</p>
        <p className="mt-3 text-[15px] leading-relaxed text-neutral-200">Thank you for your time and for being so open on the call. Anything here you want to talk through, just reach out.</p>
        <div className="mt-6">
          <Signature />
        </div>
      </section>
    </DocShell>
  );
}
