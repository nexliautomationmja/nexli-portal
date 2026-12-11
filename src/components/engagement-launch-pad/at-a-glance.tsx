// ─── "At a glance" cards ───────────────────────────────────
// The short version of the deal, shown above the letter. Convenience copy
// only; hidden for older stored revisions (showSummaries=false).

import { ACCENT, Icon, IconChip, LpCard, PATHS, SYNE, labelCls, type Accent } from "@/components/launch-pad";
import {
  ACCELERATOR,
  DRS_PRICING,
  TERM_MONTHS,
  launchDaysOfLetter,
  launchDaysText,
  type LaunchDays,
  type BillingPlan,
} from "@/lib/drs-pricing";
import { drsLetterTerms } from "@/lib/engagement-defaults";
import {
  acceleratorOfLetter,
  isPerformanceLetter,
  performanceLetterTerms,
  type AcceleratorTerms,
  type PerformanceLetterTerms,
} from "@/lib/drs-performance-letter";
import {
  ENTERPRISE,
  ENTERPRISE_TIERS,
  renewalCents,
  type EnterpriseTier,
} from "@/lib/enterprise-pricing";
import { LETTER_ICONS as X } from "./icons";
import { StatTile } from "./bodies";
import { usd } from "./parse";
import { agencyFigures, drsFigures, type LetterKind } from "./section-meta";

interface Tile {
  label: string;
  value: string;
  sub: string;
  accent: Accent;
}

interface Step {
  n: number;
  title: string;
  sub: string;
}

interface Bonus {
  eyebrow: string;
  value: string;
  rest: string;
  note: string;
}

const STAR = "M12 2.5l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.4l-5.9 3.1 1.2-6.5L2.5 9.4l6.6-.9z";

/** The first-month ad bonus (letter Section 3(e)), in gold like the nexli.net slide. */
function BonusBanner({ bonus }: { bonus: Bonus }) {
  return (
    <div className="mt-3 flex items-center gap-3 rounded-2xl border border-amber-300/40 bg-gradient-to-r from-amber-400/[0.14] to-amber-200/[0.03] px-4 py-3 shadow-[0_0_28px_-10px_rgba(251,191,36,0.55)]">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-amber-300/15 text-amber-300">
        <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true">
          <path d={STAR} />
        </svg>
      </span>
      <div className="min-w-0">
        <p className="text-[10px] font-black uppercase tracking-[0.18em] text-amber-200/90">{bonus.eyebrow}</p>
        <p className="text-base font-bold leading-tight text-white sm:text-lg" style={SYNE}>
          <span className="text-amber-300">{bonus.value}</span> {bonus.rest}
        </p>
        <p className="mt-0.5 text-[11px] leading-snug text-neutral-400">{bonus.note}</p>
      </div>
    </div>
  );
}

function GlanceCard({ tiles, steps, bonus }: { tiles: Tile[]; steps: Step[]; bonus?: Bonus }) {
  return (
    <LpCard className="lp-card" style={{ animationDelay: "0.1s" }}>
      <div className="flex items-center gap-3 mb-4">
        <IconChip accent="emerald">
          <Icon d={PATHS.circleDollar} size={22} className={ACCENT.emerald.icon} />
        </IconChip>
        <div>
          <p className="text-[10px] font-black uppercase tracking-[0.2em] text-neutral-400">The short version</p>
          <h2 className="text-lg sm:text-xl font-bold text-white tracking-tight" style={SYNE}>
            At a glance
          </h2>
        </div>
      </div>

      <div className="grid grid-cols-1 min-[440px]:grid-cols-2 gap-3">
        {tiles.map((t) => (
          <StatTile key={t.label} label={t.label} value={t.value} sub={t.sub} accent={t.accent} />
        ))}
      </div>

      {bonus && <BonusBanner bonus={bonus} />}

      <div className="mt-6">
        <p className={labelCls}>What happens after you sign</p>
        <ol className="flex flex-col sm:flex-row sm:items-stretch gap-2">
          {steps.map((s, i) => (
            <li key={s.n} className="flex sm:flex-1 items-center gap-2">
              <div className="flex-1 flex items-center gap-3 rounded-xl px-3 py-3 bg-white/[0.03] border border-white/10 h-full">
                <span className="w-7 h-7 rounded-full shrink-0 flex items-center justify-center text-xs font-black text-white bg-gradient-to-br from-blue-500 to-cyan-500">
                  {s.n}
                </span>
                <div className="min-w-0">
                  <p className="text-[13px] font-bold text-white leading-tight">{s.title}</p>
                  <p className="text-xs text-neutral-300 leading-snug">{s.sub}</p>
                </div>
              </div>
              {i < steps.length - 1 && (
                <Icon d={X.arrowRight} size={14} className="hidden sm:block text-neutral-600 shrink-0" />
              )}
            </li>
          ))}
        </ol>
      </div>
    </LpCard>
  );
}

export function DrsAtAGlance({
  plan,
  setupCents = DRS_PRICING.SETUP_FEE_CENTS,
  bonus: hasBonus = false,
  launch = launchDaysOfLetter(null),
}: {
  plan: BillingPlan;
  /** How soon the letter says launch comes (its own text). */
  launch?: LaunchDays;
  /** The letter's own Setup Fee ($40,000 now, $32,000 original). */
  setupCents?: number;
  /** The letter promises the first-month ad bonus (Section 3(e)). */
  bonus?: boolean;
}) {
  const { setup, upkeep, adBudget, totalMonthly, annualPrepaid, annualUpfront, bonus: bonusAmount } = drsFigures(setupCents);
  const steps: Step[] = [
    {
      n: 1,
      title: "Pay the setup invoice",
      sub: `${plan === "annual" ? annualUpfront : setup} at signing · ACH or wire`,
    },
    { n: 2, title: "Launch Pad opens, build begins", sub: "Opens once paid · submit your items within 5 days" },
    {
      n: 3,
      title: "Launch: first monthly invoice",
      sub: `Ads go live once it's paid · ${launchDaysText(launch)} after your materials`,
    },
  ];
  const tiles: Tile[] = [
    { label: "Setup fee", value: setup, sub: "one-time · due at signing · ACH or wire", accent: "blue" },
    plan === "annual"
      ? {
          label: "Due at signing",
          value: annualUpfront,
          sub: `setup + ${annualPrepaid} for 12 months of upkeep, one invoice · then ${adBudget}/mo ad budget from launch`,
          accent: "emerald",
        }
      : {
          label: "Monthly",
          value: `${totalMonthly}/mo`,
          sub: `from launch · ${upkeep} upkeep + ${adBudget} ad budget · autopay`,
          accent: "emerald",
        },
    {
      label: "Initial term",
      value: `${TERM_MONTHS[plan]} months`,
      sub: plan === "annual" ? "from launch · no automatic renewal" : "from launch · then month-to-month",
      accent: "violet",
    },
    {
      label: "Launch",
      value: `${launch.target} days`,
      sub: launch.latest ? `${launch.latest} at the latest · once we have your materials` : `within ${launch.target} days of receiving your materials`,
      accent: "cyan",
    },
  ];
  const note = "Nexli's own money, on top of your ad budget · no cash value, not refundable, doesn't carry over (Section 3(e))";
  const bonus: Bonus | undefined = hasBonus
    ? plan === "annual"
      ? { eyebrow: "Bonus · your first month of ads", value: `+${bonusAmount.annual}`, rest: "in ad credits", note }
      : { eyebrow: "Bonus · we match your first month of ads", value: `+${bonusAmount.monthly}`, rest: "in ad spend", note }
    : undefined;
  return <GlanceCard tiles={tiles} steps={steps} bonus={bonus} />;
}

/** The Nov 19 2026 pricing: Agency Fee (or the six months prepaid) + Performance Pay, ad budget paid to the platform. */
export function DrsPerformanceAtAGlance({
  terms,
  accelerator = null,
  launch = launchDaysOfLetter(null),
}: {
  terms: PerformanceLetterTerms;
  accelerator?: AcceleratorTerms | null;
  /** How soon the letter says launch comes (its own text). */
  launch?: LaunchDays;
}) {
  const f = agencyFigures(terms);
  const tiles: Tile[] = [
    f.prepay
      ? {
          label: "Six-month prepayment",
          value: f.prepay,
          sub: `due at signing · ACH or wire · covers your first ${f.term} months · no setup fee · later terms ${f.fee}/mo`,
          accent: "blue",
        }
      : { label: "Agency fee", value: `${f.fee}/mo`, sub: "first one at signing · then autopay · no setup fee", accent: "blue" },
    {
      label: "Performance pay",
      value: f.percent,
      sub: `of net attributed revenue · ${f.prepay ? `each prepaid month counts as ${f.fee}` : `your ${f.fee} for the month counts`} toward it`,
      accent: "emerald",
    },
    {
      label: "Your ad budget",
      value: `${f.minBudget}+/mo`,
      sub: "paid straight to the ad platform on your own card · never passes through Nexli",
      accent: "cyan",
    },
    {
      label: "Initial term",
      value: `${f.term} months`,
      sub: `from signing · renews ${f.term} months at a time · ${f.notice} days' notice to stop`,
      accent: "violet",
    },
  ];
  const steps: Step[] = [
    {
      n: 1,
      title: accelerator ? "Pay the first invoices" : "Pay the first invoice",
      sub: `${f.prepay ? `${f.prepay} at signing · ACH or wire` : `${f.fee} at signing · card or ACH`}${
        accelerator ? ` · + ${usd(accelerator.billing === "upfront" ? accelerator.upfrontCents ?? accelerator.totalCents : accelerator.monthlyCents)} Accelerator` : ""
      }`,
    },
    { n: 2, title: "Launch Pad opens, build begins", sub: "Opens once paid · submit your items within 5 days" },
    {
      n: 3,
      title: "Launch: your ads go live",
      sub: launch.latest ? `${launch.target} days after your materials · ${launch.latest} at the latest` : `About ${launch.target} days after your materials`,
    },
  ];
  // The Book of Business Accelerator add-on (Section 15), in the gold band.
  const addOn: Bonus | undefined = accelerator
    ? accelerator.billing === "upfront"
      ? {
          eyebrow: "Add-on · Book of Business Accelerator",
          value: usd(accelerator.upfrontCents ?? accelerator.totalCents),
          rest: "paid in full",
          note: `${ACCELERATOR.DAYS} days working your existing clients for tax planning and CFO services, booked onto your calendar · saves ${usd(Math.max(0, accelerator.monthlyCents * accelerator.months - (accelerator.upfrontCents ?? accelerator.totalCents)))} vs monthly`,
        }
      : {
          eyebrow: "Add-on · Book of Business Accelerator",
          value: `${usd(accelerator.monthlyCents)}/mo`,
          rest: `for ${accelerator.months} months`,
          note: `${ACCELERATOR.DAYS} days working your existing clients for tax planning and CFO services, booked onto your calendar · autopay, stops by itself`,
        }
    : undefined;
  return <GlanceCard tiles={tiles} steps={steps} bonus={addOn} />;
}

export function EnterpriseAtAGlance({ tier }: { tier: EnterpriseTier }) {
  const info = ENTERPRISE_TIERS[tier];
  const fee = usd(info.priceCents);
  const E = ENTERPRISE;
  const tiles: Tile[] = [
    { label: `${info.label} license fee`, value: fee, sub: "ACH or wire only, due at signing", accent: "blue" },
    {
      label: "Annual renewal",
      value: `${usd(renewalCents(tier))}/yr`,
      sub: `optional, after the first ${E.LICENSE_MONTHS} months · ${E.RENEWAL_PERCENT}% of the fee`,
      accent: "emerald",
    },
    {
      label: "Implementation",
      value: `${E.IMPLEMENTATION_MONTHS} months`,
      sub: `${E.IMPLEMENTATION_MONTHS}-month implementation inside a ${E.LICENSE_MONTHS}-month license`,
      accent: "violet",
    },
    {
      label: "Kickoff",
      value: `${E.KICKOFF_SCHEDULING_BUSINESS_DAYS} business days`,
      sub: `scheduled within ${E.KICKOFF_SCHEDULING_BUSINESS_DAYS} business days after funds clear`,
      accent: "cyan",
    },
  ];
  const steps: Step[] = [
    { n: 1, title: "Pay by ACH/wire", sub: `${fee} due at signing` },
    { n: 2, title: "Funds clear", sub: "Then the agreement takes effect" },
    { n: 3, title: "On-site kickoff week", sub: `Scheduled within ${E.KICKOFF_SCHEDULING_BUSINESS_DAYS} business days` },
  ];
  return <GlanceCard tiles={tiles} steps={steps} />;
}

/** The kind's at-a-glance card, or nothing (Foundation has none). */
export function LetterAtAGlance({
  kind,
  plan = "monthly",
  tier = "core",
  content,
}: {
  kind: LetterKind;
  plan?: BillingPlan;
  tier?: EnterpriseTier;
  /** DRS: the letter text, which decides its Setup Fee and bonus. */
  content?: string;
}) {
  if (kind === "drs") {
    if (isPerformanceLetter(content)) return <DrsPerformanceAtAGlance terms={performanceLetterTerms(content)} accelerator={acceleratorOfLetter(content)} launch={launchDaysOfLetter(content)} />;
    const terms = drsLetterTerms(content);
    return <DrsAtAGlance plan={plan} setupCents={terms.setupCents} bonus={terms.bonus} launch={launchDaysOfLetter(content)} />;
  }
  if (kind === "enterprise") return <EnterpriseAtAGlance tier={tier} />;
  return null;
}
