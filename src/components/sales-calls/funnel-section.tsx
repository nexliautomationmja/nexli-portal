import { ArrowRight, CalendarCheck, Funnel, Magnet, Presentation, Star, Zap } from "lucide-react";
import { LAUNCH_LATEST_DAYS, LAUNCH_TARGET_DAYS } from "@/lib/drs-pricing";
import { DOC_TITLE } from "@/lib/sales-calls/doc-style";
import { DocCard } from "@/components/sales-calls/doc-page";
import { funnelById, shownPicks, type FunnelId, type FunnelPick } from "@/lib/sales-calls/funnels";

/**
 * "The funnel we recommend" on the prospect's Bottleneck Analysis (Dec 11
 * 2026, Marcel: "this is the type of funnel or funnels that we recommend.
 * We'll have one that's starred that would work best"): the starred one, any
 * worth testing, and the ones not for now with the reason (their team). Under
 * the plan of action when they read, under Daniela's voice note when they
 * listen; she only points to it. With the offer on, the starred card says how
 * fast Nexli launches it (Dec 11 2026, Marcel: "we can get you up and running
 * within 7 days, 7 to 14 days, depending on how well you respond").
 */

const ICON: Record<FunnelId, typeof Funnel> = { call: CalendarCheck, webinar: Presentation, magnet: Magnet };

function Flow({ steps, small = false }: { steps: string[]; small?: boolean }) {
  return (
    <ol className={`flex flex-wrap items-center gap-x-1.5 gap-y-1.5 ${small ? "text-[11px]" : "text-xs"}`} aria-label="How it works">
      {steps.map((s, i) => (
        <li key={s} className="flex items-center gap-1.5">
          {i > 0 && <ArrowRight aria-hidden="true" className="h-3 w-3 shrink-0 text-neutral-500" />}
          <span className={`rounded-full border border-white/10 bg-white/[0.05] font-semibold text-neutral-200 ${small ? "px-2 py-0.5" : "px-2.5 py-1"}`}>{s}</span>
        </li>
      ))}
    </ol>
  );
}

export function FunnelSection({ picks, index = 0, fast = false }: { picks: FunnelPick[] | null | undefined; index?: number; fast?: boolean }) {
  const shown = shownPicks(picks ?? undefined);
  const best = shown.find((p) => p.fit === "best");
  if (!best) return null;
  const tests = shown.filter((p) => p.fit === "test");
  const skips = shown.filter((p) => p.fit === "skip");
  const f = funnelById(best.id)!;
  const BestIcon = ICON[best.id];

  return (
    <DocCard id="funnel" eyebrow="If you run ads" title={tests.length ? "The funnels we recommend" : "The funnel we recommend"} icon={<Funnel className="h-[22px] w-[22px] text-violet-300" />} tone="violet" index={index}>
      <p className="text-[15px] leading-relaxed text-neutral-300">
        Based on your team, {tests.length ? "these are the funnels" : "this is the funnel"} we&apos;d run your ads into.{tests.length ? " The starred one is the best fit for your firm." : ""}
      </p>

      <div className="mt-4 rounded-2xl border border-amber-400/35 bg-gradient-to-br from-amber-500/[0.12] via-white/[0.03] to-violet-500/[0.08] p-4 sm:p-5">
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-500/15 ring-1 ring-amber-400/30">
            <BestIcon className="h-5 w-5 text-amber-200" />
          </span>
          <div className="min-w-0 flex-1">
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-400/15 px-2 py-0.5 text-[10px] font-black uppercase tracking-[0.16em] text-amber-200 ring-1 ring-amber-400/30">
              <Star aria-hidden="true" className="h-3 w-3 fill-current" /> Best fit for your firm
            </span>
            <h3 className="mt-1.5 text-lg font-bold leading-tight text-white" style={DOC_TITLE}>
              {f.name}
            </h3>
          </div>
        </div>
        <div className="mt-3">
          <Flow steps={f.flow} />
        </div>
        {best.why.trim() && <p className="mt-3 text-sm leading-relaxed text-white">{best.why}</p>}
        <p className="mt-2 text-xs leading-relaxed text-neutral-400">
          <span className="font-semibold text-neutral-300">What it takes:</span> {f.needs}
        </p>
        {fast && (
          <p className="mt-3 flex items-start gap-2 rounded-xl bg-emerald-500/10 px-3 py-2.5 text-sm leading-snug text-emerald-100 ring-1 ring-emerald-400/25">
            <Zap aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-emerald-300" />
            <span>
              We already have this funnel dialed in: <span className="font-bold text-white">up and running within {LAUNCH_TARGET_DAYS} days</span> of getting everything from you, {LAUNCH_LATEST_DAYS} at the latest.
            </span>
          </p>
        )}
      </div>

      {tests.length > 0 && (
        <div className="mt-3 space-y-2">
          {tests.map((p) => {
            const t = funnelById(p.id)!;
            const I = ICON[p.id];
            return (
              <div key={p.id} className="rounded-xl border border-white/10 bg-white/[0.03] p-3.5">
                <div className="flex items-center gap-2.5">
                  <I className="h-4 w-4 shrink-0 text-violet-300" />
                  <span className="text-sm font-bold text-white">{t.name}</span>
                  <span className="rounded-full bg-violet-500/15 px-2 py-0.5 text-[10px] font-black uppercase tracking-[0.14em] text-violet-200 ring-1 ring-violet-400/25">Worth testing</span>
                </div>
                <div className="mt-2">
                  <Flow steps={t.flow} small />
                </div>
                {p.why.trim() && <p className="mt-2 text-sm leading-relaxed text-neutral-300">{p.why}</p>}
              </div>
            );
          })}
        </div>
      )}

      {skips.length > 0 && (
        <div className="mt-3 space-y-1.5">
          {skips.map((p) => {
            const t = funnelById(p.id)!;
            return (
              <p key={p.id} className="rounded-xl border border-white/[0.06] bg-white/[0.02] px-3.5 py-2.5 text-[13px] leading-snug text-neutral-400">
                <span className="font-bold text-neutral-300">{t.name}</span>
                <span className="mx-1.5 text-[10px] font-black uppercase tracking-[0.14em] text-neutral-500">Not for now</span>
                {p.why}
              </p>
            );
          })}
        </div>
      )}
    </DocCard>
  );
}
