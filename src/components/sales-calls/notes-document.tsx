import { DocCover, DocFooter, Page, DocQuestions, DocSectionHead, InkView } from "@/components/sales-calls/doc";
import { BODY_FONT, DOC } from "@/lib/sales-calls/doc-style";
import { SHARED_SECTIONS } from "@/lib/sales-calls/template";
import type { ApplicationInfo, SectionNotes } from "@/lib/sales-calls/types";

/**
 * The prospect's call notes (/analysis/[token]/notes, or the link itself when
 * there's no analysis), Dec 8 2026: the Nexli document with Marcel's
 * handwriting as he wrote it, section by section (no tie-down, coaching or
 * script; sections he didn't write in are left out).
 */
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
  const first = name.trim().split(/\s+/)[0];
  const made = new Date(iso);
  const date = (Number.isNaN(made.getTime()) ? new Date() : made).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
  const written = SHARED_SECTIONS.filter((s) => notes[s.id]?.ink.length || notes[s.id]?.text.trim());
  const facts = application
    ? ([
        ["Annual revenue", application.annualRevenue],
        ["Goal", application.goal],
        ["Timeline", application.timeline],
      ].filter((x) => Boolean(x[1])) as [string, string][])
    : [];

  return (
    <Page embedded={embedded}>
      <article
        className={`mx-auto max-w-3xl overflow-hidden ${embedded ? "rounded-3xl border border-white/10" : "shadow-2xl shadow-black/60 sm:rounded-3xl"}`}
        style={{ background: DOC.page, color: DOC.body, fontFamily: BODY_FONT }}
      >
        <DocCover label="Call notes" title={firm || name} sub={`Prepared for ${name} · ${date}`} />
        <div className="space-y-12 px-6 py-10 sm:px-10">
          <p className="text-[15px] leading-relaxed">
            <span className="text-white">Hi {first},</span> here are the notes from our call, as I wrote them. Yours to keep.
          </p>
          {analysisHref && (
            <a
              href={analysisHref}
              className="flex items-center justify-between gap-3 rounded-2xl border px-5 py-4 text-sm font-semibold text-white transition hover:brightness-110"
              style={{ borderColor: "rgba(6,182,212,0.4)", background: "rgba(6,182,212,0.08)" }}
            >
              Read your Bottleneck Analysis <span aria-hidden="true">→</span>
            </a>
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
          {written.length > 0 ? (
            <section className="space-y-10">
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
          ) : (
            <p className="text-sm" style={{ color: DOC.muted }}>
              No notes yet.
            </p>
          )}
          <p className="text-[15px] text-white">
            Marcel
            <span className="block text-sm" style={{ color: DOC.muted }}>
              Nexli
            </span>
          </p>
        </div>
        <DocFooter />
      </article>
    </Page>
  );
}
