import type { Analysis } from "@/lib/sales-calls/types";

/** The prospect's Bottleneck Analysis as a Nexli document (the /analysis/[token] page). */
export function AnalysisDocument({ name, firm, date: iso, analysis: a }: { name: string; firm: string | null; date: string; analysis: Analysis }) {
  const row = { name, firm };
  const first = row.name.trim().split(/\s+/)[0];
  const date = new Date(iso).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
  const paras = (s: string) =>
    s
      .split(/\n{2,}/)
      .filter((x) => x.trim())
      .map((x, i) => (
        <p key={i} className="mt-3 first:mt-0">
          {x}
        </p>
      ));

  return (
    <main className="min-h-screen bg-[#050816] text-slate-200 [background-image:radial-gradient(ellipse_80%_50%_at_50%_-10%,rgba(56,189,248,0.14),transparent),radial-gradient(ellipse_60%_40%_at_100%_0%,rgba(99,102,241,0.12),transparent)]">
      <div className="mx-auto max-w-3xl px-4 pb-20 pt-10 sm:px-6 sm:pt-14">
        <header>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logos/nexli-logo-white-wordmark@2x.png" alt="Nexli" className="h-7 w-auto" />
          <p className="mt-10 text-xs font-bold uppercase tracking-[0.22em] text-cyan-300">Bottleneck Analysis</p>
          <h1 className="mt-3 text-3xl font-extrabold leading-tight tracking-tight text-white sm:text-4xl">{a.headline}</h1>
          <p className="mt-3 text-sm text-slate-400">
            Prepared for {row.name}
            {row.firm ? ` · ${row.firm}` : ""} · {date}
          </p>
        </header>

        {a.intro.trim() && (
          <section className="mt-8 text-[15px] leading-relaxed text-slate-300">
            <p className="mb-3 text-white">Hi {first},</p>
            {paras(a.intro)}
          </section>
        )}

        {a.goal.trim() && (
          <section className="mt-10 rounded-2xl border border-cyan-400/30 bg-cyan-400/[0.06] p-5 sm:p-6">
            <p className="text-xs font-bold uppercase tracking-[0.18em] text-cyan-300">Where you want to be</p>
            <div className="mt-2 text-lg font-semibold leading-snug text-white">{paras(a.goal)}</div>
          </section>
        )}

        {a.findings.length > 0 && (
          <section className="mt-12">
            <h2 className="text-xl font-bold text-white">What we heard</h2>
            <div className="mt-4 grid gap-3">
              {a.findings.map((f, i) => (
                <div key={i} className="rounded-2xl border border-white/10 bg-white/[0.03] p-5">
                  <p className="font-semibold text-white">{f.title}</p>
                  <div className="mt-2 text-[15px] leading-relaxed text-slate-300">{paras(f.summary)}</div>
                </div>
              ))}
            </div>
          </section>
        )}

        {a.bottlenecks.length > 0 && (
          <section className="mt-12">
            <h2 className="text-xl font-bold text-white">Your biggest bottlenecks</h2>
            <ol className="mt-4 grid gap-3">
              {a.bottlenecks.map((b, i) => (
                <li key={i} className="flex gap-4 rounded-2xl border border-amber-400/20 bg-amber-400/[0.05] p-5">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-amber-400/15 text-sm font-bold text-amber-200">{i + 1}</span>
                  <div>
                    <p className="font-semibold text-white">{b.title}</p>
                    {b.why.trim() && <div className="mt-1.5 text-[15px] leading-relaxed text-slate-300">{paras(b.why)}</div>}
                  </div>
                </li>
              ))}
            </ol>
          </section>
        )}

        {a.plan.length > 0 && (
          <section className="mt-12">
            <h2 className="text-xl font-bold text-white">Your plan of action</h2>
            <ol className="relative mt-5 border-l border-cyan-400/25 pl-6">
              {a.plan.map((s, i) => (
                <li key={i} className="relative pb-7 last:pb-0">
                  <span className="absolute -left-[37px] flex h-7 w-7 items-center justify-center rounded-full border border-cyan-400/40 bg-[#0b1330] text-xs font-bold text-cyan-200">{i + 1}</span>
                  <p className="font-semibold text-white">{s.step}</p>
                  {s.detail.trim() && <div className="mt-1.5 text-[15px] leading-relaxed text-slate-300">{paras(s.detail)}</div>}
                </li>
              ))}
            </ol>
          </section>
        )}

        {a.closing.trim() && <section className="mt-12 text-[15px] leading-relaxed text-slate-300">{paras(a.closing)}</section>}
        <p className="mt-8 text-[15px] text-white">
          Marcel
          <span className="block text-sm text-slate-400">Nexli</span>
        </p>

        <footer className="mt-16 border-t border-white/10 pt-6 text-xs text-slate-500">Prepared by Nexli for {row.firm || row.name}. Your notes from our call, yours to keep.</footer>
      </div>
    </main>
  );
}
