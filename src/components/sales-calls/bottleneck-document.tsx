import {
  DocCover,
  DocFooter,
  Page,
  DocSectionHead,
} from "@/components/sales-calls/doc";
import { BODY_FONT, DISPLAY_FONT, DOC } from "@/lib/sales-calls/doc-style";
import { STATUS_LABEL, type AreaStatus } from "@/lib/sales-calls/methodology";
import type { Analysis } from "@/lib/sales-calls/types";

/**
 * The prospect's Bottleneck Analysis as its own Nexli document (Dec 8 2026,
 * Marcel: "a Nexli-branded document with the true bottleneck analysis … based
 * off of our methodology and how we analyze a firm, whether or not they're
 * doing the actual things to close clients"): where they want to be, the
 * scorecard across Nexli's five areas, THE bottleneck, each area (what we
 * heard, what it's costing them, what good looks like), and the plan of
 * action. Their handwritten call notes are a link away.
 */

const TONE: Record<AreaStatus, { fg: string; bg: string; dot: string }> = {
  "in-place": { fg: "#6EE7B7", bg: "rgba(52,211,153,0.12)", dot: "#34D399" },
  "needs-work": { fg: "#FCD34D", bg: "rgba(245,158,11,0.13)", dot: "#F59E0B" },
  missing: { fg: "#FDA4AF", bg: "rgba(244,63,94,0.13)", dot: "#F43F5E" },
  "not-discussed": {
    fg: "#94A3B8",
    bg: "rgba(148,163,184,0.12)",
    dot: "#64748B",
  },
};

function StatusChip({ status }: { status: AreaStatus }) {
  const t = TONE[status];
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold uppercase tracking-[0.12em]"
      style={{ color: t.fg, background: t.bg }}
    >
      <span
        className="h-1.5 w-1.5 rounded-full"
        style={{ background: t.dot }}
      />
      {STATUS_LABEL[status]}
    </span>
  );
}

export function BottleneckDocument({
  name,
  firm,
  date: iso,
  analysis: a,
  notesHref,
  embedded = false,
}: {
  name: string;
  firm: string | null;
  date: string;
  analysis: Analysis;
  /** Their call notes; null on a preview inside the portal. */
  notesHref: string | null;
  /** Inside the portal (a live preview): the document alone, no page around it. */
  embedded?: boolean;
}) {
  const first = name.trim().split(/\s+/)[0];
  const made = new Date(iso);
  const date = (
    Number.isNaN(made.getTime()) ? new Date() : made
  ).toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
  });
  const paras = (s: string) =>
    s
      .split(/\n{2,}/)
      .filter((x) => x.trim())
      .map((x, i) => (
        <p key={i} className="mt-3 first:mt-0">
          {x}
        </p>
      ));
  const areas = a.areas ?? [];
  const discussed = areas.filter((x) => x.status !== "not-discussed");
  const [top, ...more] = a.bottlenecks;

  return (
    <Page embedded={embedded}>
      <article
        className={`mx-auto max-w-3xl overflow-hidden ${embedded ? "rounded-3xl border border-white/10" : "shadow-2xl shadow-black/60 sm:rounded-3xl"}`}
        style={{ background: DOC.page, color: DOC.body, fontFamily: BODY_FONT }}
      >
        <DocCover
          label="Bottleneck Analysis"
          title={firm || name}
          sub={`Prepared for ${name} · ${date}`}
        />

        <div className="space-y-14 px-6 py-10 sm:px-10">
          <section className="text-[15px] leading-relaxed">
            <p className="mb-3 text-white">Hi {first},</p>
            {a.intro.trim() ? paras(a.intro) : null}
          </section>

          {a.goal.trim() && (
            <section
              className="rounded-2xl border p-5 sm:p-6"
              style={{
                borderColor: "rgba(6,182,212,0.35)",
                background: "rgba(6,182,212,0.07)",
              }}
            >
              <p
                className="text-[11px] font-semibold uppercase tracking-[0.22em]"
                style={{ color: DOC.cyan }}
              >
                Where you want to be
              </p>
              <div className="mt-2 text-lg font-semibold leading-snug text-white">
                {paras(a.goal)}
              </div>
            </section>
          )}

          {areas.length > 0 && (
            <section>
              <DocSectionHead
                label="The scorecard"
                title="Where your firm stands"
              />
              <div
                className="mt-5 overflow-hidden rounded-2xl"
                style={{ background: DOC.card }}
              >
                {areas.map((x, i) => (
                  <div
                    key={x.id}
                    className="flex items-center justify-between gap-3 px-5 py-3.5"
                    style={
                      i ? { borderTop: `1px solid ${DOC.line}` } : undefined
                    }
                  >
                    <span className="text-[15px] font-semibold text-white">
                      {x.name}
                    </span>
                    <StatusChip status={x.status} />
                  </div>
                ))}
              </div>
            </section>
          )}

          {top && (
            <section
              className="rounded-2xl p-6 sm:p-7"
              style={{
                background:
                  "linear-gradient(135deg, rgba(37,99,235,0.28), rgba(6,182,212,0.18))",
                border: "1px solid rgba(6,182,212,0.35)",
              }}
            >
              <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-white/80">
                Your #1 bottleneck
              </p>
              <h2
                className="mt-2 text-2xl font-bold text-white"
                style={{ fontFamily: DISPLAY_FONT }}
              >
                {top.title}
              </h2>
              {top.why.trim() && (
                <div className="mt-2 text-[15px] leading-relaxed text-white/90">
                  {paras(top.why)}
                </div>
              )}
              {more.length > 0 && (
                <div
                  className="mt-5 space-y-3 border-t pt-4"
                  style={{ borderColor: "rgba(255,255,255,0.15)" }}
                >
                  {more.map((b, i) => (
                    <div key={i}>
                      <p className="text-sm font-semibold text-white">
                        Also holding you back: {b.title}
                      </p>
                      {b.why.trim() && (
                        <p className="mt-1 text-sm leading-relaxed text-white/75">
                          {b.why}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {discussed.length > 0 && (
            <section className="space-y-10">
              <DocSectionHead label="Area by area" title="What we found" />
              {discussed.map((x, i) => (
                <div key={x.id} className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3
                      className="text-xl font-bold text-white"
                      style={{ fontFamily: DISPLAY_FONT }}
                    >
                      <span style={{ color: DOC.cyan }}>
                        {String(i + 1).padStart(2, "0")}
                      </span>{" "}
                      {x.name}
                    </h3>
                    <StatusChip status={x.status} />
                  </div>
                  <div className="grid gap-3">
                    {(
                      [
                        ["What we heard", x.heard],
                        ["What it's costing you", x.impact],
                        ["What good looks like", x.fix],
                      ] as const
                    )
                      .filter(([, v]) => v.trim())
                      .map(([k, v]) => (
                        <div
                          key={k}
                          className="rounded-2xl p-5"
                          style={{ background: DOC.card }}
                        >
                          <p
                            className="text-[11px] font-semibold uppercase tracking-[0.18em]"
                            style={{
                              color:
                                k === "What good looks like"
                                  ? DOC.cyan
                                  : DOC.muted,
                            }}
                          >
                            {k}
                          </p>
                          <div className="mt-1.5 text-[15px] leading-relaxed text-white/90">
                            {paras(v)}
                          </div>
                        </div>
                      ))}
                  </div>
                </div>
              ))}
            </section>
          )}

          {a.plan.length > 0 && (
            <section>
              <DocSectionHead
                label="What to do next"
                title="Your plan of action"
              />
              <ol
                className="relative mt-6 border-l pl-6"
                style={{ borderColor: "rgba(6,182,212,0.35)" }}
              >
                {a.plan.map((s, i) => (
                  <li key={i} className="relative pb-7 last:pb-0">
                    <span
                      className="absolute -left-[37px] flex h-7 w-7 items-center justify-center rounded-full border text-xs font-bold text-white"
                      style={{ background: DOC.deep, borderColor: DOC.cyan }}
                    >
                      {i + 1}
                    </span>
                    <p className="font-semibold text-white">{s.step}</p>
                    {s.detail.trim() && (
                      <div
                        className="mt-1.5 text-[15px] leading-relaxed"
                        style={{ color: DOC.muted }}
                      >
                        {paras(s.detail)}
                      </div>
                    )}
                  </li>
                ))}
              </ol>
            </section>
          )}

          <section className="space-y-6 text-[15px] leading-relaxed">
            {a.closing.trim() ? <div>{paras(a.closing)}</div> : null}
            {notesHref && (
              <a
                href={notesHref}
                className="flex items-center justify-between gap-3 rounded-2xl border px-5 py-4 text-sm font-semibold text-white transition hover:brightness-110"
                style={{ borderColor: DOC.line, background: DOC.card }}
              >
                Your call notes, as I wrote them{" "}
                <span aria-hidden="true">→</span>
              </a>
            )}
            <p className="text-white">
              Marcel
              <span className="block text-sm" style={{ color: DOC.muted }}>
                Nexli
              </span>
            </p>
          </section>
        </div>
        <DocFooter />
      </article>
    </Page>
  );
}
