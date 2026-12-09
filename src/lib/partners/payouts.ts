import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { engagements, engagementSigners, invoices, pipelineLeads } from "@/db/schema";
import { isPerformanceEngagement } from "@/lib/digital-rainmaker";
import { performanceLetterTerms } from "@/lib/drs-performance-letter";
import { createNotification } from "@/lib/notifications";
import { PARTNER, money, payoutLabel } from "@/lib/partners/shared";
import { ensurePartnerTables, partnerPayouts, partnerReferrals, partners } from "@/lib/partners/tables";

/**
 * Partner payouts (Dec 9 2026), worked out from what the client has actually
 * paid — nothing is typed in by hand:
 *   - a referred lead's engagement on the $10,000/month letter (the signed
 *     letter decides, as billing does);
 *   - monthly: each of the first six PAID "agency_monthly" invoices earns
 *     $1,000 (slots 1–6), in the order they were paid — autopay receipts
 *     count, renewal months (7+) don't;
 *   - prepaid: the paid "agency_prepay" invoice earns all $6,000 (slot 0).
 * One row per (engagement, slot) and per invoice, so re-running is harmless.
 * A payout still owed whose client invoice is no longer paid (voided,
 * refunded) turns "void"; a paid one is left for Marcel to settle.
 *
 * Runs after every paid DRS invoice (onDrsInvoicePaid), when the Partners
 * page or a partner's page opens, and from the daily performance cron.
 */

type EngagementRow = { id: string; content: string; metadata: unknown; leadId: string };

const AGENCY_ROLES = ["agency_monthly", "agency_prepay"];

/** Engagements (Nexli's own) that belong to these referred leads: linked in the composer, or signed by the lead's email. */
async function engagementsForLeads(ownerId: string, leadIds: string[]): Promise<EngagementRow[]> {
  if (leadIds.length === 0) return [];
  const linked = await db
    .select({ id: engagements.id, content: engagements.content, metadata: engagements.metadata, leadId: sql<string>`${engagements.metadata}->>'pipelineLeadId'` })
    .from(engagements)
    .where(and(eq(engagements.ownerId, ownerId), inArray(sql<string>`${engagements.metadata}->>'pipelineLeadId'`, leadIds)));

  // Letters sent before leads were linked: a client signer with the lead's email.
  const leadEmails = await db
    .select({ id: pipelineLeads.id, email: sql<string>`lower(${pipelineLeads.email})` })
    .from(pipelineLeads)
    .where(and(inArray(pipelineLeads.id, leadIds), sql`${pipelineLeads.email} IS NOT NULL`));
  const byEmail = new Map(leadEmails.map((l) => [l.email, l.id]));
  let bySigner: EngagementRow[] = [];
  if (byEmail.size > 0) {
    const rows = await db
      .select({ id: engagements.id, content: engagements.content, metadata: engagements.metadata, email: sql<string>`lower(${engagementSigners.email})` })
      .from(engagementSigners)
      .innerJoin(engagements, eq(engagements.id, engagementSigners.engagementId))
      .where(
        and(
          eq(engagements.ownerId, ownerId),
          sql`${engagementSigners.order} > 0`,
          sql`(${engagements.metadata}->>'pipelineLeadId') IS NULL`,
          inArray(sql<string>`lower(${engagementSigners.email})`, [...byEmail.keys()])
        )
      );
    bySigner = rows.map((r) => ({ id: r.id, content: r.content, metadata: r.metadata, leadId: byEmail.get(r.email)! }));
  }
  const seen = new Set<string>();
  return [...linked, ...bySigner].filter((e) => (seen.has(e.id) ? false : (seen.add(e.id), true)));
}

/** Creates any payouts the client payments now earn. Returns the new ones. */
export async function syncPayouts(ownerId: string): Promise<(typeof partnerPayouts.$inferSelect)[]> {
  await ensurePartnerTables();
  const refs = await db
    .select({ leadId: partnerReferrals.leadId, partnerId: partnerReferrals.partnerId })
    .from(partnerReferrals)
    .innerJoin(partners, eq(partners.id, partnerReferrals.partnerId))
    .where(eq(partners.ownerId, ownerId));
  if (refs.length === 0) return [];
  const partnerOf = new Map(refs.map((r) => [r.leadId, r.partnerId]));

  const engs = (await engagementsForLeads(ownerId, [...partnerOf.keys()])).filter((e) => isPerformanceEngagement(e));
  const created: (typeof partnerPayouts.$inferSelect)[] = [];

  for (const e of engs) {
    const partnerId = partnerOf.get(e.leadId);
    if (!partnerId) continue;
    const prepaid = performanceLetterTerms(e.content).billing === "prepay";
    const paid = await db
      .select({ id: invoices.id, role: sql<string>`${invoices.metadata}->>'drsRole'`, paidAt: invoices.paidAt, updatedAt: invoices.updatedAt, clientName: invoices.clientName })
      .from(invoices)
      .where(
        and(
          eq(invoices.ownerId, ownerId),
          eq(invoices.status, "paid"),
          sql`${invoices.metadata}->>'engagementId' = ${e.id}`,
          inArray(sql<string>`${invoices.metadata}->>'drsRole'`, AGENCY_ROLES)
        )
      )
      .orderBy(asc(sql`coalesce(${invoices.paidAt}, ${invoices.updatedAt})`), asc(invoices.createdAt));

    const meta = (e.metadata ?? {}) as { clientCompany?: unknown };
    const earning = prepaid
      ? paid.filter((i) => i.role === "agency_prepay").slice(0, 1).map((i) => ({ i, slot: 0, kind: "prepay" as const, cents: PARTNER.TOTAL_CENTS }))
      : paid.filter((i) => i.role === "agency_monthly").slice(0, PARTNER.MONTHS).map((i, k) => ({ i, slot: k + 1, kind: "monthly" as const, cents: PARTNER.MONTHLY_CENTS }));

    for (const { i, slot, kind, cents } of earning) {
      const clientName = (typeof meta.clientCompany === "string" && meta.clientCompany.trim()) || i.clientName;
      const rows = await db
        .insert(partnerPayouts)
        .values({
          partnerId,
          leadId: e.leadId,
          engagementId: e.id,
          invoiceId: i.id,
          kind,
          slot,
          amountCents: cents,
          clientName,
          clientPaidAt: i.paidAt ?? i.updatedAt,
        })
        .onConflictDoNothing()
        .returning();
      created.push(...rows);
    }
  }

  // An owed payout whose client invoice is no longer paid doesn't stand.
  await db.execute(sql`
    UPDATE partner_payouts p SET status = 'void'
    FROM invoices i
    WHERE p.invoice_id = i.id AND p.status = 'owed' AND i.status <> 'paid'
      AND p.partner_id IN (SELECT id FROM partners WHERE owner_id = ${ownerId})
  `);

  if (created.length > 0) await tellMarcel(ownerId, created);
  return created;
}

/** One bell (+ email + phone) per sync that found new payouts to make. */
async function tellMarcel(ownerId: string, created: (typeof partnerPayouts.$inferSelect)[]) {
  try {
    const names = new Map(
      (await db.select({ id: partners.id, name: partners.name }).from(partners).where(inArray(partners.id, [...new Set(created.map((c) => c.partnerId))]))).map((p) => [p.id, p.name])
    );
    const total = created.reduce((s, c) => s + c.amountCents, 0);
    const one = created.length === 1 ? created[0] : null;
    await createNotification({
      userId: ownerId,
      type: "partner_payout",
      title: one ? `Pay ${names.get(one.partnerId) ?? "a partner"} ${money(one.amountCents)}` : `${created.length} partner payouts to make (${money(total)})`,
      message: one
        ? `${one.clientName}'s payment cleared (${payoutLabel(one.kind, one.slot).toLowerCase()}). Send it from Mercury, then tap Paid on the Partners page.`
        : `${created.map((c) => `${names.get(c.partnerId) ?? "Partner"}: ${money(c.amountCents)} for ${c.clientName}`).join("; ")}. Send them from Mercury, then tap Paid on the Partners page.`,
      metadata: { payoutIds: created.map((c) => c.id) },
    });
  } catch (err) {
    console.error("[partners] payout notification failed:", err);
  }
}

/** After a paid invoice: any new payouts it earns. Never throws (billing must not fail on this). */
export async function syncPayoutsAfterPayment(invoiceId: string): Promise<void> {
  try {
    const [inv] = await db
      .select({ ownerId: invoices.ownerId, role: sql<string>`${invoices.metadata}->>'drsRole'` })
      .from(invoices)
      .where(eq(invoices.id, invoiceId))
      .limit(1);
    if (!inv || !AGENCY_ROLES.includes(inv.role)) return;
    await syncPayouts(inv.ownerId);
  } catch (err) {
    console.error("[partners] payout sync after payment failed:", err);
  }
}
