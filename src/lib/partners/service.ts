import { NextResponse } from "next/server";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { auth } from "@/auth";
import { db } from "@/db";
import { pipelineLeads } from "@/db/schema";
import { getSupabase } from "@/lib/supabase";
import { rowsOf } from "@/lib/library/read";
import { syncReferrals } from "@/lib/partners/attribution";
import { partnerSignInUrl, type Partner } from "@/lib/partners/auth";
import { sendPartnerInvite, sendPartnerPaid, sendPartnerSignIn } from "@/lib/partners/emails";
import { syncPayouts } from "@/lib/partners/payouts";
import {
  PARTNER_TERMS_VERSION,
  PORTAL_ORIGIN,
  cleanCode,
  codeFromName,
  firstNameOf,
  partnerLink,
  payBy,
  payoutLabel,
  shortName,
  type PartnerDashboard,
  type PartnerRow,
  type PayoutRow,
  type ReferralRow,
} from "@/lib/partners/shared";
import { ensurePartnerTables, partnerClicks, partnerPayouts, partnerReferrals, partners } from "@/lib/partners/tables";

/** Partners are Marcel's (admin, and his team logins, which share his id). */
export async function requirePartnersAdmin(): Promise<{ ok: true; ownerId: string; memberId: string | null } | { ok: false; response: NextResponse }> {
  const session = await auth();
  if (!session?.user?.id) return { ok: false, response: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  if (session.user.role !== "admin") return { ok: false, response: NextResponse.json({ error: "Forbidden" }, { status: 403 }) };
  await ensurePartnerTables();
  return { ok: true, ownerId: session.user.id, memberId: (session.user as { memberId?: string | null }).memberId ?? null };
}

export const W9_BUCKET = "documents";
const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);

/** Brings referrals and payouts up to date; a failure never blocks a page. */
export async function syncAll(ownerId: string) {
  let site: Awaited<ReturnType<typeof syncReferrals>> = [];
  try {
    site = await syncReferrals(ownerId);
  } catch (err) {
    console.error("[partners] referral sync failed:", err);
  }
  try {
    await syncPayouts(ownerId);
  } catch (err) {
    console.error("[partners] payout sync failed:", err);
  }
  return site;
}

function payoutRow(p: typeof partnerPayouts.$inferSelect, partnerName: string): PayoutRow {
  return {
    id: p.id,
    partnerId: p.partnerId,
    partnerName,
    leadId: p.leadId,
    clientName: p.clientName,
    kind: p.kind,
    slot: p.slot,
    amountCents: p.amountCents,
    clientPaidAt: iso(p.clientPaidAt),
    dueBy: p.clientPaidAt ? payBy(p.clientPaidAt).toISOString() : null,
    status: p.status,
    paidAt: iso(p.paidAt),
    paidNote: p.paidNote,
    createdAt: p.createdAt.toISOString(),
  };
}

/** Marcel's Partners page: every partner with their numbers, and every payout. */
export async function adminOverview(ownerId: string): Promise<{ partners: PartnerRow[]; payouts: PayoutRow[] }> {
  const site = await syncAll(ownerId);
  const ps = await db.select().from(partners).where(eq(partners.ownerId, ownerId)).orderBy(desc(partners.createdAt));
  if (ps.length === 0) return { partners: [], payouts: [] };
  const ids = ps.map((p) => p.id);

  const clicks = new Map(
    (
      await db
        .select({ id: partnerClicks.partnerId, n: sql<number>`count(*)::int` })
        .from(partnerClicks)
        .where(inArray(partnerClicks.partnerId, ids))
        .groupBy(partnerClicks.partnerId)
    ).map((r) => [r.id, Number(r.n)])
  );
  const refs = await db.select({ leadId: partnerReferrals.leadId, partnerId: partnerReferrals.partnerId }).from(partnerReferrals).where(inArray(partnerReferrals.partnerId, ids));
  const payouts = await db.select().from(partnerPayouts).where(inArray(partnerPayouts.partnerId, ids)).orderBy(desc(partnerPayouts.createdAt));
  const yearStart = new Date(Date.UTC(new Date().getUTCFullYear(), 0, 1));

  const rows: PartnerRow[] = ps.map((p) => {
    const mine = payouts.filter((x) => x.partnerId === p.id);
    const leadKeys = new Set([...site.filter((s) => s.partnerId === p.id).map((s) => s.leadId ?? `site:${s.id}`), ...refs.filter((r) => r.partnerId === p.id).map((r) => r.leadId)]);
    return {
      id: p.id,
      name: p.name,
      email: p.email,
      phone: p.phone,
      company: p.company,
      code: p.code,
      link: partnerLink(p.code),
      status: p.status,
      termsAcceptedAt: iso(p.termsAcceptedAt),
      termsVersion: p.termsVersion,
      hasW9: Boolean(p.w9Path),
      w9UploadedAt: iso(p.w9UploadedAt),
      lastLoginAt: iso(p.lastLoginAt),
      invitedAt: iso(p.invitedAt),
      notes: p.notes,
      createdAt: p.createdAt.toISOString(),
      clicks: clicks.get(p.id) ?? 0,
      leads: leadKeys.size,
      clients: new Set(mine.filter((x) => x.status !== "void").map((x) => x.engagementId)).size,
      owedCents: mine.filter((x) => x.status === "owed").reduce((s, x) => s + x.amountCents, 0),
      paidCents: mine.filter((x) => x.status === "paid").reduce((s, x) => s + x.amountCents, 0),
      paidThisYearCents: mine.filter((x) => x.status === "paid" && x.paidAt && x.paidAt >= yearStart).reduce((s, x) => s + x.amountCents, 0),
    };
  });
  const nameOf = new Map(ps.map((p) => [p.id, p.name]));
  return { partners: rows, payouts: payouts.map((x) => payoutRow(x, nameOf.get(x.partnerId) ?? "Partner")) };
}

/** Payouts waiting to be sent (the sidebar count). 0 on any error, including before the tables exist. */
export async function owedPayoutCount(ownerId: string): Promise<number> {
  try {
    const r = await db.execute(sql`
      SELECT count(*)::int AS n FROM partner_payouts p JOIN partners pa ON pa.id = p.partner_id
      WHERE pa.owner_id = ${ownerId} AND p.status = 'owed'
    `);
    return Number(rowsOf<{ n: number }>(r)[0]?.n ?? 0);
  } catch {
    return 0;
  }
}

// ── Partners: add, change, invite ───────────────────────

export interface PartnerInput {
  name?: unknown;
  email?: unknown;
  phone?: unknown;
  company?: unknown;
  code?: unknown;
  notes?: unknown;
}

const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

async function codeTaken(code: string, exceptId?: string): Promise<boolean> {
  const [row] = await db.select({ id: partners.id }).from(partners).where(eq(partners.code, code)).limit(1);
  return Boolean(row && row.id !== exceptId);
}

/** A free code from the name: janesmith, janesmith2, … */
async function freeCode(name: string): Promise<string> {
  const base = cleanCode(codeFromName(name)) ?? "partner";
  for (let i = 1; i < 100; i++) {
    const c = i === 1 ? base : `${base.slice(0, 21)}${i}`;
    if (!(await codeTaken(c))) return c;
  }
  return `${base.slice(0, 16)}${Date.now().toString(36).slice(-6)}`;
}

export async function createPartner(ownerId: string, input: PartnerInput): Promise<{ partner: Partner } | { error: string }> {
  const name = str(input.name, 120);
  const email = str(input.email, 200).toLowerCase();
  if (!name) return { error: "Add the partner's name." };
  if (!EMAIL_RE.test(email)) return { error: "Add a valid email: it's how they sign in." };
  const [dupe] = await db.select({ id: partners.id }).from(partners).where(sql`lower(${partners.email}) = ${email}`).limit(1);
  if (dupe) return { error: "There's already a partner with that email." };
  let code: string;
  if (str(input.code, 40)) {
    const c = cleanCode(str(input.code, 40));
    if (!c) return { error: "The link name needs 3–24 letters, numbers or dashes (and can't be a word like nexli or admin)." };
    if (await codeTaken(c)) return { error: `The link name "${c}" is taken.` };
    code = c;
  } else {
    code = await freeCode(name);
  }
  const [partner] = await db
    .insert(partners)
    .values({ ownerId, name, email, phone: str(input.phone, 40) || null, company: str(input.company, 160) || null, code, notes: str(input.notes, 2000) || null })
    .returning();
  return { partner };
}

export async function updatePartner(ownerId: string, id: string, input: PartnerInput & { status?: unknown }): Promise<{ partner: Partner } | { error: string }> {
  const [cur] = await db.select().from(partners).where(and(eq(partners.id, id), eq(partners.ownerId, ownerId))).limit(1);
  if (!cur) return { error: "Partner not found." };
  const patch: Partial<typeof partners.$inferInsert> = { updatedAt: new Date() };
  if (input.name !== undefined) {
    const name = str(input.name, 120);
    if (!name) return { error: "Add the partner's name." };
    patch.name = name;
  }
  if (input.email !== undefined) {
    const email = str(input.email, 200).toLowerCase();
    if (!EMAIL_RE.test(email)) return { error: "Add a valid email." };
    const [dupe] = await db.select({ id: partners.id }).from(partners).where(sql`lower(${partners.email}) = ${email}`).limit(1);
    if (dupe && dupe.id !== id) return { error: "There's already a partner with that email." };
    patch.email = email;
  }
  if (input.phone !== undefined) patch.phone = str(input.phone, 40) || null;
  if (input.company !== undefined) patch.company = str(input.company, 160) || null;
  if (input.notes !== undefined) patch.notes = str(input.notes, 2000) || null;
  if (input.code !== undefined) {
    const c = cleanCode(str(input.code, 40));
    if (!c) return { error: "The link name needs 3–24 letters, numbers or dashes." };
    if (c !== cur.code && (await codeTaken(c, id))) return { error: `The link name "${c}" is taken.` };
    patch.code = c;
  }
  if (input.status === "active" || input.status === "paused") patch.status = input.status;
  const [partner] = await db.update(partners).set(patch).where(eq(partners.id, id)).returning();
  return { partner };
}

/** Email the partner their link and a sign-in that lasts a week. */
export async function invitePartner(partner: Partner): Promise<void> {
  const signInUrl = await partnerSignInUrl(partner.id, true);
  await sendPartnerInvite({ to: partner.email, name: partner.name, link: partnerLink(partner.code), signInUrl, partnerId: partner.id });
  await db.update(partners).set({ invitedAt: new Date() }).where(eq(partners.id, partner.id));
}

/** The partner page's "email me a sign-in link". Says nothing about whether the email is a partner's. */
export async function emailSignInLink(email: string): Promise<void> {
  await ensurePartnerTables();
  const [p] = await db.select().from(partners).where(sql`lower(${partners.email}) = ${email.trim().toLowerCase()}`).limit(1);
  if (!p || p.status !== "active") return;
  await sendPartnerSignIn({ to: p.email, name: p.name, signInUrl: await partnerSignInUrl(p.id), partnerId: p.id });
}

// ── Payouts ─────────────────────────────────────────────

/** Mark a payout sent (emails the partner) or back to owed. */
export async function setPayoutStatus(
  ownerId: string,
  payoutId: string,
  action: "paid" | "owed",
  opts: { paidAt?: Date; note?: string | null; notify?: boolean } = {}
): Promise<{ payout: PayoutRow } | { error: string }> {
  const [row] = await db
    .select({ payout: partnerPayouts, partner: partners })
    .from(partnerPayouts)
    .innerJoin(partners, eq(partners.id, partnerPayouts.partnerId))
    .where(and(eq(partnerPayouts.id, payoutId), eq(partners.ownerId, ownerId)))
    .limit(1);
  if (!row) return { error: "Payout not found." };
  if (row.payout.status === "void") return { error: "This payout was voided: the client's payment no longer stands." };
  const [updated] = await db
    .update(partnerPayouts)
    .set(action === "paid" ? { status: "paid", paidAt: opts.paidAt ?? new Date(), paidNote: opts.note?.trim().slice(0, 300) || null } : { status: "owed", paidAt: null, paidNote: null })
    .where(eq(partnerPayouts.id, payoutId))
    .returning();
  if (action === "paid" && row.payout.status !== "paid" && opts.notify !== false) {
    try {
      await sendPartnerPaid({
        to: row.partner.email,
        name: row.partner.name,
        amountCents: updated.amountCents,
        clientName: updated.clientName,
        what: payoutLabel(updated.kind, updated.slot),
        pageUrl: `${PORTAL_ORIGIN}/partner`,
        payoutId: updated.id,
      });
    } catch (err) {
      console.error("[partners] payout email failed:", err);
    }
  }
  return { payout: payoutRow(updated, row.partner.name) };
}

/** Paid payouts in a calendar year, one row per partner (for 1099s). */
export async function yearTotalsCsv(ownerId: string, year: number): Promise<string> {
  const from = new Date(Date.UTC(year, 0, 1));
  const to = new Date(Date.UTC(year + 1, 0, 1));
  const rows = await db
    .select({ name: partners.name, email: partners.email, company: partners.company, cents: sql<number>`sum(${partnerPayouts.amountCents})::int`, n: sql<number>`count(*)::int` })
    .from(partnerPayouts)
    .innerJoin(partners, eq(partners.id, partnerPayouts.partnerId))
    .where(and(eq(partners.ownerId, ownerId), eq(partnerPayouts.status, "paid"), sql`${partnerPayouts.paidAt} >= ${from}`, sql`${partnerPayouts.paidAt} < ${to}`))
    .groupBy(partners.id, partners.name, partners.email, partners.company)
    .orderBy(partners.name);
  const q = (v: string | number | null) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  return [
    ["Partner", "Email", "Company", "Payouts", `Paid in ${year} (USD)`].map(q).join(","),
    ...rows.map((r) => [r.name, r.email, r.company, r.n, (Number(r.cents) / 100).toFixed(2)].map(q).join(",")),
  ].join("\n");
}

// ── Pipeline: who sent this lead ────────────────────────

/** Each lead's partner (for the Pipeline cards), plus the partner list for the picker. */
export async function pipelinePartners(ownerId: string, leadIds: string[]) {
  await ensurePartnerTables();
  const list = await db.select({ id: partners.id, name: partners.name, status: partners.status }).from(partners).where(eq(partners.ownerId, ownerId)).orderBy(partners.name);
  if (list.length === 0) return { list: [], byLead: {} as Record<string, { id: string; name: string; how: "link" | "manual" }> };
  const names = new Map(list.map((p) => [p.id, p.name]));
  const refs = leadIds.length
    ? await db.select().from(partnerReferrals).where(and(inArray(partnerReferrals.leadId, leadIds), inArray(partnerReferrals.partnerId, list.map((p) => p.id))))
    : [];
  const byLead: Record<string, { id: string; name: string; how: "link" | "manual" }> = {};
  for (const r of refs) byLead[r.leadId] = { id: r.partnerId, name: names.get(r.partnerId) ?? "Partner", how: r.how };
  return { list, byLead };
}

/** Set (or clear) a lead's partner by hand. Owed payouts follow the lead to its new partner; paid ones stay. */
export async function setLeadPartner(ownerId: string, leadId: string, partnerId: string | null): Promise<{ ok: true } | { error: string }> {
  const [lead] = await db.select({ id: pipelineLeads.id }).from(pipelineLeads).where(and(eq(pipelineLeads.id, leadId), eq(pipelineLeads.ownerId, ownerId))).limit(1);
  if (!lead) return { error: "Lead not found." };
  if (partnerId === null) {
    const [paid] = await db.select({ id: partnerPayouts.id }).from(partnerPayouts).where(and(eq(partnerPayouts.leadId, leadId), eq(partnerPayouts.status, "paid"))).limit(1);
    if (paid) return { error: "A partner was already paid for this client, so the partner can be changed but not removed." };
    await db.delete(partnerPayouts).where(and(eq(partnerPayouts.leadId, leadId), eq(partnerPayouts.status, "owed")));
    await db.delete(partnerReferrals).where(eq(partnerReferrals.leadId, leadId));
    return { ok: true };
  }
  const [p] = await db.select({ id: partners.id }).from(partners).where(and(eq(partners.id, partnerId), eq(partners.ownerId, ownerId))).limit(1);
  if (!p) return { error: "Partner not found." };
  await db
    .insert(partnerReferrals)
    .values({ leadId, partnerId, how: "manual" })
    .onConflictDoUpdate({ target: partnerReferrals.leadId, set: { partnerId, how: "manual", createdAt: new Date() } });
  await db.update(partnerPayouts).set({ partnerId }).where(and(eq(partnerPayouts.leadId, leadId), eq(partnerPayouts.status, "owed")));
  try {
    await syncPayouts(ownerId);
  } catch (err) {
    console.error("[partners] payout sync after setting a partner failed:", err);
  }
  return { ok: true };
}

// ── The partner's own page ──────────────────────────────

export async function partnerDashboard(partner: Partner): Promise<PartnerDashboard> {
  const site = (await syncAll(partner.ownerId)).filter((s) => s.partnerId === partner.id);
  const [clickRow] = await db.select({ n: sql<number>`count(*)::int` }).from(partnerClicks).where(eq(partnerClicks.partnerId, partner.id));
  const refs = await db
    .select({ leadId: partnerReferrals.leadId, name: pipelineLeads.name, company: pipelineLeads.company, stage: pipelineLeads.stage, createdAt: pipelineLeads.createdAt, deletedAt: pipelineLeads.deletedAt })
    .from(partnerReferrals)
    .innerJoin(pipelineLeads, eq(pipelineLeads.id, partnerReferrals.leadId))
    .where(eq(partnerReferrals.partnerId, partner.id));
  const payouts = await db.select().from(partnerPayouts).where(eq(partnerPayouts.partnerId, partner.id)).orderBy(desc(partnerPayouts.createdAt));
  const live = payouts.filter((p) => p.status !== "void");

  const referrals: ReferralRow[] = [];
  const seenLeads = new Set<string>();
  for (const r of refs) {
    seenLeads.add(r.leadId);
    const mine = live.filter((p) => p.leadId === r.leadId);
    const fromSite = site.find((s) => s.leadId === r.leadId);
    const isClient = mine.length > 0;
    referrals.push({
      key: r.leadId,
      name: shortName(fromSite?.firstName, fromSite?.lastName, r.name),
      firm: r.company || fromSite?.firm || null,
      stage: isClient ? "client" : r.stage === "lost" || r.deletedAt ? "lost" : r.stage === "won" ? "client" : "call",
      since: (fromSite?.createdAt ?? r.createdAt).toISOString(),
      earnedCents: mine.reduce((s, p) => s + p.amountCents, 0),
      paidCents: mine.filter((p) => p.status === "paid").reduce((s, p) => s + p.amountCents, 0),
      monthsCleared: mine.some((p) => p.kind === "prepay") ? 6 : mine.length,
      prepaid: mine.some((p) => p.kind === "prepay"),
    });
  }
  for (const s of site) {
    if (s.leadId && seenLeads.has(s.leadId)) continue;
    referrals.push({
      key: `site:${s.id}`,
      name: shortName(s.firstName, s.lastName, s.email ?? "Someone you sent"),
      firm: s.firm,
      stage: "lead",
      since: s.createdAt.toISOString(),
      earnedCents: 0,
      paidCents: 0,
      monthsCleared: 0,
      prepaid: false,
    });
  }
  referrals.sort((a, b) => b.since.localeCompare(a.since));

  const earnedCents = live.reduce((s, p) => s + p.amountCents, 0);
  const paidCents = live.filter((p) => p.status === "paid").reduce((s, p) => s + p.amountCents, 0);
  return {
    partner: {
      name: partner.name,
      firstName: firstNameOf(partner.name),
      email: partner.email,
      code: partner.code,
      link: partnerLink(partner.code),
      termsAccepted: partner.termsVersion === PARTNER_TERMS_VERSION && Boolean(partner.termsAcceptedAt),
      hasW9: Boolean(partner.w9Path),
      status: partner.status,
    },
    stats: {
      clicks: Number(clickRow?.n ?? 0),
      leads: referrals.length,
      calls: referrals.filter((r) => r.stage === "call" || r.stage === "client").length,
      clients: referrals.filter((r) => r.stage === "client").length,
      earnedCents,
      paidCents,
      comingCents: earnedCents - paidCents,
    },
    referrals,
    payouts: live.map((p) => ({
      id: p.id,
      clientName: p.clientName,
      label: payoutLabel(p.kind, p.slot),
      amountCents: p.amountCents,
      status: p.status,
      clientPaidAt: iso(p.clientPaidAt),
      dueBy: p.clientPaidAt ? payBy(p.clientPaidAt).toISOString() : null,
      paidAt: iso(p.paidAt),
    })),
  };
}

/** A signed link to a partner's W-9 (Marcel only). */
export async function w9Url(path: string): Promise<string | null> {
  const { data } = await getSupabase().storage.from(W9_BUCKET).createSignedUrl(path, 600);
  return data?.signedUrl ?? null;
}
