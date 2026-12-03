import { oneTimeCentsOf } from "@/lib/recurring-copy";
import { db } from "@/db";
import { invoices, engagements, engagementSigners } from "@/db/schema";
import { eq, and, sql } from "drizzle-orm";
import { ACCELERATOR, AGENCY, DRS_PRICING } from "@/lib/drs-pricing";

/**
 * Book of business for any tenant: signed engagements + paid invoices owned
 * by `ownerId`. A person becomes a "client" once they have a signed engagement
 * AND at least one paid invoice. Used for Marcel's own Client Tracker and,
 * with a client's user id, for the drill-down into that client's dashboard.
 *
 * Revenue vs pass-through: DRS invoices carry `metadata.adSpendCents`, the
 * Managed Advertising Budget included in that invoice's total (set in
 * digital-rainmaker.ts, copied to recurring children by the invoice cron).
 * That portion is deployed on the client's ad accounts, so it is reported
 * separately as `adSpendCollected` and excluded from `revenue` and `mrr`.
 *
 * Annual DRS clients pay ONE non-recurring `setup_annual` invoice ($32,000
 * setup + $42,000 prepaid platform year). The whole amount counts as revenue
 * when paid, and while the prepaid year runs (paidAt + 12 months) the
 * platform portion contributes ANNUAL_CENTS / 12 to that client's MRR.
 * Each paid `platform_annual_renewal` invoice ($42,000, sent by the cron 30
 * days before the anniversary) does the same for its own renewed year
 * (metadata.periodStart → periodEnd).
 */

export interface BookRow {
  email: string;
  name: string;
  company: string | null;
  /**
   * DRS billing plan, or "enterprise" when the latest signed letter is a
   * Nexli Enterprise License. "prepaid" = the Nov 19 2026 pricing with the
   * six months paid up front.
   */
  billingPlan: "monthly" | "annual" | "prepaid" | "enterprise" | null;
  /** The latest letter is on the Nov 19 2026 pricing (Agency Fee + Performance Pay). */
  performancePay: boolean;
  /** Performance pricing: the term renews automatically (false once a non-renewal is recorded). */
  termRenews: boolean;
  signedAt: string | null;
  /** Day the client started: the DRS engagement's execution date (fallbacks: any signed engagement, first payment). */
  startDate: string | null;
  /** Initial contract term snapshotted on the DRS engagement (6 monthly / 12 annual); null for engagements signed before terms existed. */
  termMonths: number | null;
  /**
   * End of the initial term: metadata.termEndsAt stamped at Build complete;
   * otherwise (letters before Nov 9 2026, term from the effective date) the
   * first payment + termMonths. Null when unknown or not launched yet.
   */
  termEnd: string | null;
  /** The latest letter's term runs from Launch and Launch hasn't happened yet. */
  termStartsAtLaunch: boolean;
  dealsCount: number;
  /** Platform revenue actually collected — ad-budget pass-through excluded. */
  revenue: number;
  /** Managed Advertising Budget collected so far (pass-through, not revenue). */
  adSpendCollected: number;
  /** Monthly recurring platform revenue — ad budget excluded. */
  mrr: number;
  outstanding: number;
  lastPaymentAt: string | null;
  status: "active" | "signed";
}

export interface BookKpis {
  totalClients: number;
  totalDeals: number;
  totalRevenue: number;
  totalAdSpend: number;
  totalMrr: number;
  totalOutstanding: number;
}

/** `start` plus a whole number of months (end of the initial term). */
export function addMonths(start: Date, months: number): Date {
  const d = new Date(start);
  d.setMonth(d.getMonth() + months);
  return d;
}

// Monthly-equivalent revenue for a recurring invoice, in cents.
function monthlyEquivalent(total: number, interval: string | null): number {
  switch (interval) {
    case "weekly":
      return Math.round((total * 52) / 12);
    case "biweekly":
      return Math.round((total * 26) / 12);
    case "monthly":
      return total;
    case "quarterly":
      return Math.round(total / 3);
    case "yearly":
      return Math.round(total / 12);
    default:
      return 0;
  }
}

/** Pass-through ad budget carried in an invoice's metadata, clamped to [0, total]. */
export function adSpendOf(metadata: unknown, total: number): number {
  const raw = (metadata as { adSpendCents?: unknown } | null)?.adSpendCents;
  const n = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.min(Math.round(n), Math.max(total, 0));
}

function iso(d: Date | string | null | undefined): string | null {
  if (!d) return null;
  const t = new Date(d);
  return Number.isNaN(t.getTime()) ? null : t.toISOString();
}

interface InvoiceRollup {
  name: string | null;
  company: string | null;
  /** Collected net of ad budget. */
  netPaid: number;
  adSpendPaid: number;
  outstanding: number;
  lastPaymentAt: string | null;
  firstPaymentAt: string | null;
  mrr: number;
}

export async function getBookOfBusiness(
  ownerId: string
): Promise<{ kpis: BookKpis; clients: BookRow[] }> {
  const now = Date.now();

  // 1. Signed engagements (deals closed) by client email, with the plan and
  //    term from the most recently signed engagement.
  const signedRows = await db
    .select({
      // Lowercased: the same mailbox typed with different capitals is one client.
      email: sql<string>`LOWER(TRIM(${engagementSigners.email}))`,
      name: sql<string>`MAX(${engagementSigners.name})`,
      dealsCount: sql<number>`COUNT(DISTINCT ${engagementSigners.engagementId})::int`,
      firstSignedAt: sql<string | null>`MIN(${engagementSigners.signedAt})`,
      // Execution date of the Digital Rainmaker engagement specifically
      // (DRS letters snapshot metadata.billingPlan at compose time).
      drsSignedAt: sql<
        string | null
      >`MIN(${engagementSigners.signedAt}) FILTER (WHERE ${engagements.metadata}->>'billingPlan' IS NOT NULL)`,
      latestPlan: sql<
        string | null
      >`(ARRAY_AGG(${engagements.metadata}->>'billingPlan' ORDER BY ${engagementSigners.signedAt} DESC NULLS LAST))[1]`,
      latestTerm: sql<
        number | null
      >`(ARRAY_AGG((${engagements.metadata}->>'termMonths')::int ORDER BY ${engagementSigners.signedAt} DESC NULLS LAST))[1]`,
      // Stamped at Build complete (digital-rainmaker.ts triggerDrsLaunchBilling).
      latestTermEndsAt: sql<
        string | null
      >`(ARRAY_AGG(${engagements.metadata}->>'termEndsAt' ORDER BY ${engagementSigners.signedAt} DESC NULLS LAST))[1]`,
      // Letters from Nov 9 2026 count the term from Launch ("months from Launch").
      latestLaunchTerm: sql<
        boolean | null
      >`(ARRAY_AGG(position('months from Launch' in COALESCE(${engagements.content}, '')) > 0 ORDER BY ${engagementSigners.signedAt} DESC NULLS LAST))[1]`,
      // Nov 19 2026 pricing (Agency Fee + Performance Pay): term from signing,
      // renewing; a recorded non-renewal carries the date the agreement ends.
      latestPricing: sql<
        string | null
      >`(ARRAY_AGG(${engagements.metadata}->>'drsPricing' ORDER BY ${engagementSigners.signedAt} DESC NULLS LAST))[1]`,
      latestAgencyBilling: sql<
        string | null
      >`(ARRAY_AGG(${engagements.metadata}->>'agencyBilling' ORDER BY ${engagementSigners.signedAt} DESC NULLS LAST))[1]`,
      latestTermStartsAt: sql<
        string | null
      >`(ARRAY_AGG(${engagements.metadata}->>'termStartsAt' ORDER BY ${engagementSigners.signedAt} DESC NULLS LAST))[1]`,
      latestCancelEndsAt: sql<
        string | null
      >`(ARRAY_AGG(${engagements.metadata}->'cancellation'->>'endsAt' ORDER BY ${engagementSigners.signedAt} DESC NULLS LAST))[1]`,
      // Offer of the most recently signed engagement ("enterprise" for the
      // Nexli Enterprise License; DRS letters leave it unset).
      latestOffer: sql<
        string | null
      >`(ARRAY_AGG(${engagements.metadata}->>'offer' ORDER BY ${engagementSigners.signedAt} DESC NULLS LAST))[1]`,
    })
    .from(engagementSigners)
    .innerJoin(engagements, eq(engagementSigners.engagementId, engagements.id))
    .where(
      and(
        eq(engagements.ownerId, ownerId),
        sql`${engagementSigners.order} > 0`, // exclude the sender (order 0)
        eq(engagementSigners.status, "signed")
      )
    )
    .groupBy(sql`LOWER(TRIM(${engagementSigners.email}))`);

  // 2. Every invoice for this owner, rolled up per client email in JS so the
  //    ad-budget portion of each invoice can be split out pro rata.
  const invoiceRows = await db
    .select({
      email: invoices.clientEmail,
      name: invoices.clientName,
      company: invoices.clientCompany,
      total: invoices.total,
      amountPaid: invoices.amountPaid,
      balanceDue: invoices.balanceDue,
      paidAt: invoices.paidAt,
      metadata: invoices.metadata,
      isRecurring: invoices.isRecurring,
      recurringInterval: invoices.recurringInterval,
      recurringEndDate: invoices.recurringEndDate,
      status: invoices.status,
    })
    .from(invoices)
    .where(eq(invoices.ownerId, ownerId));

  const invoiceMap = new Map<string, InvoiceRollup>();
  for (const r of invoiceRows) {
    const key = (r.email || "").trim().toLowerCase();
    const roll =
      invoiceMap.get(key) ??
      ({
        name: null,
        company: null,
        netPaid: 0,
        adSpendPaid: 0,
        outstanding: 0,
        lastPaymentAt: null,
        firstPaymentAt: null,
        mrr: 0,
      } as InvoiceRollup);
    roll.name = roll.name || r.name || null;
    roll.company = roll.company || r.company || null;

    const total = r.total || 0;
    const adSpend = adSpendOf(r.metadata, total);
    const paidRatio = total > 0 ? Math.min((r.amountPaid || 0) / total, 1) : 0;
    const adPaid = Math.round(adSpend * paidRatio);
    roll.adSpendPaid += adPaid;
    roll.netPaid += (r.amountPaid || 0) - adPaid;
    // Only what's still open (same statuses as the Overview's Outstanding):
    // voided or canceled invoices keep their balanceDue but aren't owed.
    if (r.status === "sent" || r.status === "viewed" || r.status === "overdue" || r.status === "partial") {
      roll.outstanding += r.balanceDue || 0;
    }

    const paidAt = iso(r.paidAt);
    if (paidAt) {
      if (!roll.lastPaymentAt || paidAt > roll.lastPaymentAt) roll.lastPaymentAt = paidAt;
      if (!roll.firstPaymentAt || paidAt < roll.firstPaymentAt) roll.firstPaymentAt = paidAt;
    }

    // MRR: active recurring parents only, platform portion only.
    if (
      r.isRecurring &&
      r.status !== "canceled" &&
      r.status !== "void" &&
      r.status !== "draft" &&
      !(r.recurringEndDate && new Date(r.recurringEndDate).getTime() < now)
    ) {
      // Leave out one-time charges on the parent (the AI avatar fee).
      roll.mrr += monthlyEquivalent(Math.max(0, total - adSpend - oneTimeCentsOf(r.metadata)), r.recurringInterval);
    }

    // Annual DRS: the prepaid platform year (inside the one-time
    // setup_annual invoice) counts toward MRR for the 12 months after payment.
    const drsRole = (r.metadata as { drsRole?: unknown } | null)?.drsRole;
    if (drsRole === "setup_annual" && r.status === "paid" && r.paidAt) {
      const prepaidEnd = addMonths(new Date(r.paidAt), 12).getTime();
      if (now < prepaidEnd) {
        roll.mrr += Math.round(DRS_PRICING.ANNUAL_CENTS / 12);
      }
    }
    // Annual DRS renewal: a paid platform_annual_renewal covers its own
    // platform year (metadata.periodStart → periodEnd). An unpaid (sent)
    // renewal adds nothing.
    if (drsRole === "platform_annual_renewal" && r.status === "paid") {
      const period = r.metadata as { periodStart?: unknown; periodEnd?: unknown } | null;
      const start = typeof period?.periodStart === "string" ? Date.parse(period.periodStart) : NaN;
      const end = typeof period?.periodEnd === "string" ? Date.parse(period.periodEnd) : NaN;
      if (Number.isFinite(start) && Number.isFinite(end) && now >= start && now < end) {
        roll.mrr += Math.round(DRS_PRICING.ANNUAL_CENTS / 12);
      }
    }
    // Nov 19 2026 pricing, prepaid: the six-month prepayment counts toward
    // MRR for the months it covers.
    if (drsRole === "agency_prepay" && r.status === "paid" && r.paidAt) {
      const prepaidEnd = addMonths(new Date(r.paidAt), AGENCY.TERM_MONTHS).getTime();
      if (now < prepaidEnd) {
        roll.mrr += Math.round(total / AGENCY.TERM_MONTHS);
      }
    }
    // The Book of Business Accelerator paid up front (Dec 3 2026) counts like
    // its monthly version would: spread over its three months. (Paid monthly,
    // its recurring parent already counts until its recurringEndDate.)
    if (drsRole === "accelerator_upfront" && r.status === "paid" && r.paidAt) {
      if (now < addMonths(new Date(r.paidAt), ACCELERATOR.MONTHS).getTime()) {
        roll.mrr += Math.round(total / ACCELERATOR.MONTHS);
      }
    }
    invoiceMap.set(key, roll);
  }

  // A client = has a signed engagement AND at least one paid invoice.
  const clients: BookRow[] = signedRows
    .map((sg) => {
      const inv = invoiceMap.get(sg.email);
      const mrr = inv?.mrr || 0;
      const startDate =
        sg.drsSignedAt || sg.firstSignedAt || inv?.firstPaymentAt || null;
      const termMonths =
        typeof sg.latestTerm === "number" && sg.latestTerm > 0 ? sg.latestTerm : null;
      const termStartsAtLaunch = Boolean(sg.latestLaunchTerm) && !sg.latestTermEndsAt;
      const legacyTermStart = inv?.firstPaymentAt || startDate;
      const performancePay = sg.latestPricing === "performance";
      // Performance pricing: terms run back to back from signing. Show the
      // end of the term running today, or the end date of a recorded non-renewal.
      let rollingEnd: string | null = null;
      if (performancePay && sg.latestTermStartsAt && termMonths) {
        if (sg.latestCancelEndsAt) rollingEnd = sg.latestCancelEndsAt;
        else {
          const start = new Date(sg.latestTermStartsAt);
          let end = addMonths(start, termMonths);
          for (let k = 2; end.getTime() <= now && k < 200; k++) end = addMonths(start, termMonths * k);
          rollingEnd = end.toISOString();
        }
      }
      const termEnd = rollingEnd
        ? rollingEnd
        : sg.latestTermEndsAt
          ? sg.latestTermEndsAt
          : !termStartsAtLaunch && legacyTermStart && termMonths
            ? addMonths(new Date(legacyTermStart), termMonths).toISOString()
            : null;
      const billingPlan: BookRow["billingPlan"] =
        sg.latestOffer === "enterprise"
          ? "enterprise"
          : performancePay && sg.latestAgencyBilling === "prepay"
            ? "prepaid"
            : (sg.latestPlan as "monthly" | "annual" | null) || null;
      return {
        email: sg.email,
        name: inv?.name || sg.name || sg.email.split("@")[0],
        company: inv?.company || null,
        billingPlan,
        performancePay,
        termRenews: performancePay && !sg.latestCancelEndsAt,
        signedAt: sg.firstSignedAt,
        startDate,
        termMonths,
        termEnd,
        termStartsAtLaunch,
        dealsCount: sg.dealsCount,
        revenue: inv?.netPaid || 0,
        adSpendCollected: inv?.adSpendPaid || 0,
        mrr,
        outstanding: inv?.outstanding || 0,
        lastPaymentAt: inv?.lastPaymentAt || null,
        status: (mrr > 0 ? "active" : "signed") as "active" | "signed",
      };
    })
    .filter((c) => c.revenue > 0 || c.adSpendCollected > 0);

  clients.sort((a, b) => b.revenue - a.revenue);

  const kpis: BookKpis = {
    totalClients: clients.length,
    totalDeals: clients.reduce((s, c) => s + c.dealsCount, 0),
    totalRevenue: clients.reduce((s, c) => s + c.revenue, 0),
    totalAdSpend: clients.reduce((s, c) => s + c.adSpendCollected, 0),
    totalMrr: clients.reduce((s, c) => s + c.mrr, 0),
    totalOutstanding: clients.reduce((s, c) => s + c.outstanding, 0),
  };

  return { kpis, clients };
}
