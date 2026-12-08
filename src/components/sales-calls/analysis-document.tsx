import { DocCover, DocFooter, DocQuestions, DocSectionHead, InkView } from "@/components/sales-calls/doc";
import { BODY_FONT, DISPLAY_FONT, DOC } from "@/lib/sales-calls/doc-style";
import { SHARED_SECTIONS } from "@/lib/sales-calls/template";
import type { Analysis, ApplicationInfo, SectionNotes } from "@/lib/sales-calls/types";

/**
 * What the prospect gets (/analysis/[token]), Dec 8 2026: the Nexli call-notes
 * document with Marcel's handwriting as he wrote it, section by section (no
 * tie-down, coaching or script), and, when he had Claude write one, their
 * Bottleneck Analysis and plan of action on top.
 */
export function AnalysisDocument({
  name,
  firm,
  date: iso,
  notes,
  application,
  analysis: a,
}: {
  name: string;
  firm: string | null;
  date: string;
  notes: Record<string, SectionNotes>;
  application: ApplicationInfo | null;
  analysis: Analysis | null;
}) {
  const first = name.trim().split(/\s+/)[0];
  const made = new Date(iso);
  const date = (Number.isNaN(made.getTime()) ? new Date() : made).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
  const paras = (s: string) =>
    s
      .split(/\n{2,}/)
      .filter((x) => x.trim())
      .map((x, i) => (
        <p key={i} className="mt-3 first:mt-0">
          {x}
        </p>
      ));
  const written = SHARED_SECTIONS.filter((s) => notes[s.id]?.ink.length || notes[s.id]?.text.trim());
  const facts = application
    ? ([
        ["Annual revenue", application.annualRevenue],
        ["Goal", application.goal],
        ["Timeline", application.timeline],
      ].filter((x) => Boolean(x[1])) as [string, string][])
    : [];

  return (
    <main className="min-h-screen bg-[#060b18] px-0 py-0 sm:px-4 sm:py-10" style={{ fontFamily: BODY_FONT }}>
      <article className="mx-auto max-w-3xl overflow-hidden shadow-2xl shadow-black/60 sm:rounded-3xl" style={{ background: DOC.page, color: DOC.body }}>
        <DocCover label="Bottleneck Analysis · Call notes" title={firm || name} sub={`Prepared for ${name} · ${date}`} />

        <div className="space-y-12 px-6 py-10 sm:px-10">
          {a ? (
            <>
              <section className="text-[15px] leading-relaxed">
                <p className="mb-3 text-white">Hi {first},</p>
                {a.intro.trim() ? paras(a.intro) : null}
              </section>
              {a.goal.trim() && (
                <section className="rounded-2xl border p-5 sm:p-6" style={{ borderColor: "rgba(6,182,212,0.35)", background: "rgba(6,182,212,0.07)" }}>
                  <p className="text-[11px] font-semibold uppercase tracking-[0.22em]" style={{ color: DOC.cyan }}>
                    Where you want to be
                  </p>
                  <div className="mt-2 text-lg font-semibold leading-snug text-white">{paras(a.goal)}</div>
                </section>
              )}
              {a.bottlenecks.length > 0 && (
                <section>
                  <DocSectionHead label="The analysis" title="Your biggest bottlenecks" />
                  <ol className="mt-5 grid gap-3">
                    {a.bottlenecks.map((b, i) => (
                      <li key={i} className="flex gap-4 rounded-2xl p-5" style={{ background: DOC.card }}>
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-bold text-white" style={{ background: DOC.blue }}>
                          {i + 1}
                        </span>
                        <div>
                          <p className="font-semibold text-white">{b.title}</p>
                          {b.why.trim() && <div className="mt-1.5 text-[15px] leading-relaxed" style={{ color: DOC.muted }}>{paras(b.why)}</div>}
                        </div>
                      </li>
                    ))}
                  </ol>
                </section>
              )}
              {a.plan.length > 0 && (
                <section>
                  <DocSectionHead label="What to do next" title="Your plan of action" />
                  <ol className="relative mt-6 border-l pl-6" style={{ borderColor: "rgba(6,182,212,0.35)" }}>
                    {a.plan.map((s, i) => (
                      <li key={i} className="relative pb-7 last:pb-0">
                        <span
                          className="absolute -left-[37px] flex h-7 w-7 items-center justify-center rounded-full border text-xs font-bold text-white"
                          style={{ background: DOC.deep, borderColor: DOC.cyan }}
                        >
                          {i + 1}
                        </span>
                        <p className="font-semibold text-white">{s.step}</p>
                        {s.detail.trim() && <div className="mt-1.5 text-[15px] leading-relaxed" style={{ color: DOC.muted }}>{paras(s.detail)}</div>}
                      </li>
                    ))}
                  </ol>
                </section>
              )}
            </>
          ) : (
            <p className="text-[15px] leading-relaxed">
              <span className="text-white">Hi {first},</span> here are the notes from our call, as I wrote them. Yours to keep.
            </p>
          )}

          {facts.length > 0 && (
            <section className="grid gap-3 sm:grid-cols-3">
              {facts.map(([k, v]) => (
                <div key={k} className="rounded-2xl p-4" style={{ background: DOC.card }}>
                  <p className="text-[11px] font-semibold uppercase tracking-[0.18em]" style={{ color: DOC.cyan }}>
                    {k}
                  </p>
                  <p className="mt-1 text-sm font-semibold text-white">{v}</p>
                </div>
              ))}
            </section>
          )}

          {written.length > 0 && (
            <section className="space-y-10">
              {a && (
                <h2 className="text-2xl font-bold text-white" style={{ fontFamily: DISPLAY_FONT }}>
                  Notes from our call
                </h2>
              )}
              {written.map((s) => {
                const n = notes[s.id];
                return (
                  <div key={s.id}>
                    <DocSectionHead label={s.part} title={s.title} />
                    <DocQuestions questions={s.questions} />
                    <div className="mt-4">
                      <InkView ink={n.ink} />
                    </div>
                    {n.text.trim() && <p className="mt-3 whitespace-pre-wrap text-[15px] leading-relaxed text-white">{n.text}</p>}
                  </div>
                );
              })}
            </section>
          )}

          {a?.closing.trim() && <section className="text-[15px] leading-relaxed">{paras(a.closing)}</section>}
          <p className="text-[15px] text-white">
            Marcel
            <span className="block text-sm" style={{ color: DOC.muted }}>
              Nexli
            </span>
          </p>
        </div>
        <DocFooter />
      </article>
    </main>
  );
}
