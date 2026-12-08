import { AGENCY } from "@/lib/drs-pricing";
import { NEXLI_LEGAL } from "@/lib/nexli-legal";

/**
 * What working with Nexli includes and costs, at the bottom of a prospect's
 * Bottleneck Analysis (Dec 8 2026, Marcel: "at the bottom … show our services
 * and the pricing, like the pricing thing … on nexli.net/booking-confirmed-b
 * … everything that's included if they decide to work with us that fixes all
 * of those problems … the price, my phone number, and a link for them to
 * rebook onto our calendar"). The prices come from AGENCY (drs-pricing.ts,
 * the $10,000/month pricing); the words follow nexli.net's PricingBlock and
 * lib/agency-offer.ts so the two never read as different prices. Client-safe.
 */

/** The follow-up call: they book it to go over their engagement with Marcel. */
export const FOLLOW_UP_CALL_URL = "https://cal.com/nexli-automation-6fgn8j/follow-up-call";
export const OFFER_PHONE = { display: NEXLI_LEGAL.phoneDisplay, tel: NEXLI_LEGAL.phoneE164 };

const dollars = (cents: number) => `$${Math.round(cents / 100).toLocaleString("en-US")}`;
const k = (cents: number) => `$${Math.round(cents / 100_000)}K`;

export const OFFER = {
  monthly: dollars(AGENCY.FEE_MONTHLY_CENTS), // $10,000
  percent: `${AGENCY.PERFORMANCE_PERCENT}%`, // 10%
  /** The net attributed revenue the monthly minimum covers: $10,000 ÷ 10% = $100,000. */
  threshold: dollars((AGENCY.FEE_MONTHLY_CENTS * 100) / AGENCY.PERFORMANCE_PERCENT),
  adMin: dollars(AGENCY.MIN_AD_BUDGET_CENTS), // $5,000
  /** nexli.net shows the ad budget as $5K–$15K+ (AGENCY_MAX_AD_BUDGET there; $15K is not a cap). */
  adRange: `${k(AGENCY.MIN_AD_BUDGET_CENTS)}–${k(1_500_000)}+`,
  termMonths: AGENCY.TERM_MONTHS, // 6
} as const;

/**
 * One worked month of the performance fee, in whole dollars: what the clients
 * the system brought in paid, minus the agreed ad spend and commissions; 10%
 * of that, with the month's $10,000 credited against it.
 */
export function workedMonth(collected: number, adSpend: number, commissions: number) {
  const net = collected - adSpend - commissions;
  const share = Math.max(0, Math.round(net * (AGENCY.PERFORMANCE_PERCENT / 100)));
  const credit = AGENCY.FEE_MONTHLY_CENTS / 100;
  const threshold = (credit * 100) / AGENCY.PERFORMANCE_PERCENT;
  return { collected, adSpend, commissions, net, share, credit, above: Math.max(0, net - threshold), more: Math.max(0, share - credit) };
}

/** nexli.net's two example months (lib/agency-offer.ts QUIET_MONTH and BIG_MONTH). */
export const QUIET_MONTH = workedMonth(90_000, AGENCY.MIN_AD_BUDGET_CENTS / 100, 5_000);
export const GROWTH_MONTH = workedMonth(165_000, AGENCY.MIN_AD_BUDGET_CENTS / 100, 10_000);

/**
 * The system, piece by piece, in Marcel's words, each tied to the areas of
 * the method it fixes (methodology.ts ids): the analysis shows "Fixes" on a
 * piece when one of its areas needs work or is missing.
 */
export const SYSTEM_PIECES: { id: string; title: string; body: string; fixes: string[] }[] = [
  {
    id: "website",
    title: "A brand-new website that attracts the clients you want",
    body: "On your own domain, with your brand and messaging written for business owners who pay for planning, so the first impression says your firm serves high-value clients.",
    fixes: ["presence"],
  },
  {
    id: "portal",
    title: "Your own branded client portal",
    body: "Send engagement letters with legally binding e-signature, collect payment on invoices, and collect documents securely instead of on paper. It's your firm's own portal, separate from Nexli's systems.",
    fixes: ["sales", "presence"],
  },
  {
    id: "avatar",
    title: "Your own AI avatar, the face of your firm",
    body: "It fronts your ads and teaches your training, so the brand doesn't depend on you being on camera. A firm that runs on its owner's face is hard to scale and hard to sell; a firm with its own face is one someone can buy.",
    fixes: ["capacity"],
  },
  {
    id: "ads",
    title: "Video ads that speak to six- and seven-figure taxpayers",
    body: "Creatives made for you from real ideas, not just photo or carousel ads: videos that move people and bring them to the next step, refreshed every 7 to 14 days, on Meta campaigns we build, run and report on.",
    fixes: ["acquisition", "growth"],
  },
  {
    id: "funnel",
    title: "A funnel that teaches, qualifies and books",
    body: "Prospects watch a training on how it all works, taught by your AI avatar instead of you, then qualify and book straight onto your calendar.",
    fixes: ["education", "acquisition"],
  },
  {
    id: "library",
    title: "An education library that answers every question",
    body: "Videos that answer their questions and doubts before the call, so whoever takes the sales call meets a prospect who is primed and ready to sign.",
    fixes: ["education", "sales"],
  },
];

/** Everything in the engagement: nexli.net's AGENCY_INCLUDED, word for word (keep the two in step). */
export const INCLUDED = [
  "A custom website on your own domain",
  "Your branded client portal",
  "Engagement letters with legally binding e-signature",
  "Tax organizers that ask by entity type and chase the documents",
  "Invoicing with online payments",
  "Secure client messaging and document collection",
  "AI automations for intake, follow-up and reminders",
  "Your own AI avatar, cast for your firm",
  "Ad creative made by us, refreshed typically every 7 to 14 days",
  "Meta campaigns — built, run and reported on",
] as const;
