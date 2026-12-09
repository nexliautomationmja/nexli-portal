// The Nexli Partner Program (Dec 9 2026, Marcel): a partner shares a link to
// nexli.net; a firm that comes through it and signs the $10,000/month Digital
// Rainmaker System earns the partner $6,000 — $1,000 after each of the
// client's first six monthly payments clears, or all $6,000 once a $50,000
// six-month prepayment clears. If the client stops paying, the payouts stop:
// the partner shares the retention risk. Partners log in to their own page;
// Marcel pays them from Mercury and taps Paid.
//
// Client-safe: constants, types, the partner terms and small pure helpers.

import { AGENCY } from "@/lib/drs-pricing";

export const PARTNER = {
  /** Paid after each of the client's first MONTHS monthly Agency Fee payments clears. */
  MONTHLY_CENTS: 100_000,
  MONTHS: AGENCY.TERM_MONTHS,
  /** $6,000 a client, and all of it at once when the client prepays. */
  TOTAL_CENTS: 100_000 * AGENCY.TERM_MONTHS,
  /** Nexli pays by this day of the month after the client's payment cleared. */
  PAY_BY_DAY: 15,
  /** The partner's link is remembered this long on nexli.net (once the site keeps it). */
  LINK_DAYS: 90,
} as const;

/** Bump when the terms below change; partners accept the new version on their next visit. */
export const PARTNER_TERMS_VERSION = "2026-12-09";

const usd0 = (cents: number) => `$${Math.round(cents / 100).toLocaleString("en-US")}`;

/** The partner terms a partner accepts on their page (clickwrap). */
export const PARTNER_TERMS: { heading: string; body: string }[] = [
  {
    heading: "What you earn",
    body: `For each Referred Client, Nexli Automation LLC ("Nexli") pays you ${usd0(PARTNER.TOTAL_CENTS)}: ${usd0(PARTNER.MONTHLY_CENTS)} after each of the client's first ${PARTNER.MONTHS} monthly Agency Fee payments has cleared, or the full ${usd0(PARTNER.TOTAL_CENTS)} once the client's six-month prepayment has cleared. Nexli pays each amount by bank transfer by the ${PARTNER.PAY_BY_DAY}th of the month after the client's payment cleared. Nothing is owed on renewals, performance pay or any other fee, or for any month after the first ${PARTNER.MONTHS}.`,
  },
  {
    heading: "You share the retention risk",
    body: "You are paid only after Nexli is paid. If a Referred Client stops paying, ends its agreement or is let go, the payouts for the months it has not paid stop, and no further amount is owed for that client. If a client's payment is refunded or reversed after you were paid for it, Nexli may deduct that payout from your next ones.",
  },
  {
    heading: "Who counts as your Referred Client",
    body: `A CPA or accounting firm whose first contact with Nexli came through your partner link (Nexli's tracking remembers your link for up to ${PARTNER.LINK_DAYS} days on the device used), or that Nexli records as introduced by you, and that signs Nexli's Digital Rainmaker System agreement at the $10,000 monthly Agency Fee, billed monthly or prepaid. A firm already in conversation with Nexli, or already a client, before your introduction is not a Referred Client. When more than one partner introduces the same firm, the first recorded introduction counts. Nexli's records decide.`,
  },
  {
    heading: "How you promote Nexli",
    body: "Be honest and accurate. Say that you are paid when someone you send becomes a client, wherever you share your link (the FTC's endorsement rules require it). Don't promise results, prices or terms that Nexli hasn't published, don't present yourself as Nexli, don't spam (follow CAN-SPAM and the TCPA), and don't buy ads that bid on the Nexli name. Nexli may hold payouts for, and remove, any referral that breaks these rules.",
  },
  {
    heading: "Taxes and payment details",
    body: "You are an independent contractor, not Nexli's employee or agent, and you are responsible for your own taxes. Nexli needs your W-9 before it can pay you and issues a 1099 where the law requires. Nexli sends you a secure form from its bank for your bank details; it never asks for them by email or text.",
  },
  {
    heading: "Changes and ending",
    body: "Either side may end this partnership at any time by email. Payouts already earned for clients who signed before it ended keep being paid as those clients pay, unless it ended because these terms were broken. Nexli may change these terms with 30 days' notice; a change never reduces what you earn for a client who signed before it. Florida law governs these terms.",
  },
];

export type PartnerStatus = "active" | "paused";

/** One partner, as Marcel's Partners page lists them. */
export interface PartnerRow {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  company: string | null;
  code: string;
  link: string;
  status: PartnerStatus;
  termsAcceptedAt: string | null;
  termsVersion: string | null;
  hasW9: boolean;
  w9UploadedAt: string | null;
  lastLoginAt: string | null;
  invitedAt: string | null;
  notes: string | null;
  createdAt: string;
  clicks: number;
  leads: number;
  clients: number;
  owedCents: number;
  paidCents: number;
  /** Paid this calendar year (the 1099 number). */
  paidThisYearCents: number;
}

export type PayoutStatus = "owed" | "paid" | "void";

export interface PayoutRow {
  id: string;
  partnerId: string;
  partnerName: string;
  leadId: string;
  clientName: string;
  kind: "monthly" | "prepay";
  /** 1–6 for a month, 0 for a prepayment. */
  slot: number;
  amountCents: number;
  clientPaidAt: string | null;
  /** When Nexli should have paid it by (the PAY_BY_DAY of the following month). */
  dueBy: string | null;
  status: PayoutStatus;
  paidAt: string | null;
  paidNote: string | null;
  createdAt: string;
}

/** A firm a partner sent, as the partner (and Marcel) see it. */
export interface ReferralRow {
  key: string;
  name: string;
  firm: string | null;
  /** "lead" filled in a form · "call" booked a call · "client" paying client · "lost" not a fit. */
  stage: "lead" | "call" | "client" | "lost";
  since: string;
  earnedCents: number;
  paidCents: number;
  /** How many of the six months (or the prepayment) have cleared. */
  monthsCleared: number;
  prepaid: boolean;
}

export interface PartnerDashboard {
  partner: {
    name: string;
    firstName: string;
    email: string;
    code: string;
    link: string;
    termsAccepted: boolean;
    hasW9: boolean;
    status: PartnerStatus;
  };
  stats: { clicks: number; leads: number; calls: number; clients: number; earnedCents: number; paidCents: number; comingCents: number };
  referrals: ReferralRow[];
  payouts: { id: string; clientName: string; label: string; amountCents: number; status: PayoutStatus; clientPaidAt: string | null; dueBy: string | null; paidAt: string | null }[];
}

// ── Codes and links ─────────────────────────────────────

/** Codes that would read as Nexli's own pages or look official. */
const RESERVED = new Set(["nexli", "admin", "partner", "partners", "portal", "login", "api", "www", "support", "billing", "help", "team", "staff"]);

/** "Jane O'Neil" → "janeoneil" (letters and digits, 3–24 long). */
export function codeFromName(name: string): string {
  const base = name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "")
    .slice(0, 24);
  return base.length >= 3 ? base : `${base}partner`.slice(0, 24);
}

/** Lower-case letters, digits and dashes, 3–24 characters, not reserved. */
export function cleanCode(raw: string): string | null {
  const code = raw.trim().toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 24);
  if (code.length < 3 || RESERVED.has(code)) return null;
  return code;
}

export const PORTAL_ORIGIN = (process.env.NEXT_PUBLIC_PORTAL_URL || "https://portal.nexli.net").replace(/\/+$/, "");

/** What partners share: a short link that counts the click, then lands on nexli.net. */
export const partnerLink = (code: string) => `${PORTAL_ORIGIN}/p/${code}`;

/**
 * Where the short link lands: nexli.net with the partner's code twice over —
 * `ref` (for the site's partner tracking) and partner UTMs (which the site
 * already saves on every lead and passes to GoHighLevel).
 */
export function landingUrl(code: string): string {
  const u = new URL("https://www.nexli.net/");
  u.searchParams.set("ref", code);
  u.searchParams.set("utm_source", "partner");
  u.searchParams.set("utm_medium", "referral");
  u.searchParams.set("utm_campaign", code);
  return u.toString();
}

/**
 * The partner code a visitor's saved attribution carries, if any:
 * partner UTMs, else a `ref` on the landing page, else the site's own
 * partner field (once it has one).
 */
export function codeFromAttribution(a: {
  utmSource?: string | null;
  utmCampaign?: string | null;
  landingPage?: string | null;
  partnerRef?: string | null;
}): string | null {
  const direct = a.partnerRef?.trim();
  if (direct) return cleanCode(direct);
  if (a.utmSource?.trim().toLowerCase() === "partner" && a.utmCampaign?.trim()) return cleanCode(a.utmCampaign);
  if (a.landingPage) {
    try {
      const ref = new URL(a.landingPage).searchParams.get("ref");
      if (ref) return cleanCode(ref);
    } catch {
      // not a URL
    }
  }
  return null;
}

// ── Money and dates ─────────────────────────────────────

export const money = (cents: number) => `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;

/** The PAY_BY_DAY of the month after `clientPaidAt`, at noon UTC (so it reads as the 15th in every US time zone). */
export function payBy(clientPaidAt: Date): Date {
  return new Date(Date.UTC(clientPaidAt.getUTCFullYear(), clientPaidAt.getUTCMonth() + 1, PARTNER.PAY_BY_DAY, 12));
}

/** "Month 2 of 6" / "Prepaid six months". */
export function payoutLabel(kind: "monthly" | "prepay", slot: number): string {
  return kind === "prepay" ? `Prepaid ${PARTNER.MONTHS === 6 ? "six" : PARTNER.MONTHS} months` : `Month ${slot} of ${PARTNER.MONTHS}`;
}

export const firstNameOf = (name: string) => name.trim().split(/\s+/)[0] || name;

/** "Jane Smith" → "Jane S." (what a partner sees for someone who came through their link). */
export function shortName(first: string | null | undefined, last: string | null | undefined, fallback: string): string {
  const f = first?.trim();
  const l = last?.trim();
  if (f && l) return `${f} ${l[0].toUpperCase()}.`;
  if (f) return f;
  const parts = fallback.trim().split(/\s+/);
  if (parts.length > 1 && !fallback.includes("@")) return `${parts[0]} ${parts[parts.length - 1][0].toUpperCase()}.`;
  return fallback.includes("@") ? "Someone you sent" : fallback;
}
