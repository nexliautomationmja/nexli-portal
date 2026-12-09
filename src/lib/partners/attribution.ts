import { and, eq, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { pipelineLeads } from "@/db/schema";
import { extractUtm } from "@/lib/ghl-attribution";
import type { GHLContact } from "@/lib/ghl-client";
import { isMissingTable, rowsOf } from "@/lib/library/read";
import { cleanCode, codeFromAttribution } from "@/lib/partners/shared";
import { ensurePartnerTables, partnerReferrals, partners } from "@/lib/partners/tables";

/**
 * Which partner sent whom (Dec 9 2026).
 *
 * A partner's short link lands on nexli.net with ?ref=<code> and partner
 * UTMs (utm_source=partner, utm_campaign=<code>). The site already saves the
 * visitor's first-touch UTMs and landing page on every lead it records (its
 * `leads` table — the same database as the portal's in production) and
 * passes them to GoHighLevel. So a site lead carries the code; it's matched
 * to the Pipeline lead by GHL contact id, email or phone; and the Pipeline
 * sync also reads the code off a booked GHL contact's attribution.
 *
 * First partner wins: a lead's partner, once recorded, is never replaced by
 * the link (Marcel can change it by hand). A Pipeline lead created well
 * before the partner's lead (already talking to Nexli) isn't credited
 * automatically.
 */

export interface SiteLead {
  id: string;
  code: string;
  email: string | null;
  phone: string | null;
  firstName: string | null;
  lastName: string | null;
  firm: string | null;
  ghlContactId: string | null;
  createdAt: Date;
}

const digits = (v: string | null | undefined) => (v ?? "").replace(/\D/g, "").slice(-10);
const lower = (v: string | null | undefined) => (v ?? "").trim().toLowerCase();

/** A Pipeline lead this much older than the partner's lead was already talking to Nexli. */
const ALREADY_TALKING_MS = 24 * 60 * 60 * 1000;

/**
 * Every site lead that came through a partner link, oldest first, one per
 * person (their first). Reads the site's own `partner_ref` column too, if
 * the site adds one (to_jsonb never fails on a missing column). A missing
 * `leads` table reads as none.
 */
export async function partnerSiteLeads(): Promise<SiteLead[]> {
  let rows: Record<string, unknown>[];
  try {
    const r = await db.execute(sql`
      SELECT l.id, l.email, l.phone, l.first_name, l.last_name, l.firm_name, l.ghl_contact_id, l.created_at,
             l.utm_source, l.utm_campaign, l.landing_page, to_jsonb(l) ->> 'partner_ref' AS partner_ref
      FROM leads l
      WHERE lower(coalesce(l.utm_source, '')) = 'partner'
         OR l.landing_page ILIKE '%ref=%'
         OR (to_jsonb(l) ->> 'partner_ref') IS NOT NULL
      ORDER BY l.created_at ASC
      LIMIT 5000
    `);
    rows = rowsOf<Record<string, unknown>>(r);
  } catch (err) {
    if (isMissingTable(err)) return [];
    throw err;
  }
  const seen = new Set<string>();
  const out: SiteLead[] = [];
  for (const row of rows) {
    const s = (k: string) => (typeof row[k] === "string" && (row[k] as string).trim() ? (row[k] as string).trim() : null);
    const code = codeFromAttribution({ utmSource: s("utm_source"), utmCampaign: s("utm_campaign"), landingPage: s("landing_page"), partnerRef: s("partner_ref") });
    if (!code) continue;
    const key = lower(s("email")) || digits(s("phone")) || s("ghl_contact_id") || String(row.id);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      id: String(row.id),
      code,
      email: s("email"),
      phone: s("phone"),
      firstName: s("first_name"),
      lastName: s("last_name"),
      firm: s("firm_name"),
      ghlContactId: s("ghl_contact_id"),
      createdAt: new Date(row.created_at as string),
    });
  }
  return out;
}

/** The partner code on a GoHighLevel contact's attribution (partner UTMs, or ?ref= on the page they landed on). */
export function partnerCodeOfContact(contact: GHLContact): string | null {
  const utm = extractUtm(contact, new Map());
  if (!utm) return null;
  return codeFromAttribution({ utmSource: utm.source, utmCampaign: utm.campaign, landingPage: utm.url });
}

/** Credit a Pipeline lead to the partner with this code (first partner wins). Never throws. */
export async function creditLeadToCode(ownerId: string, leadId: string, rawCode: string): Promise<void> {
  try {
    const code = cleanCode(rawCode);
    if (!code) return;
    await ensurePartnerTables();
    const [p] = await db
      .select({ id: partners.id })
      .from(partners)
      .where(and(eq(partners.ownerId, ownerId), eq(partners.code, code)))
      .limit(1);
    if (!p) return;
    await db.insert(partnerReferrals).values({ leadId, partnerId: p.id, how: "link" }).onConflictDoNothing();
  } catch (err) {
    console.error("[partners] crediting a lead failed:", err);
  }
}

/**
 * Match the site's partner leads to this owner's Pipeline leads and record
 * each new match. Returns the site leads that belong to this owner's
 * partners (for the partner pages), with the partner id.
 */
export async function syncReferrals(ownerId: string): Promise<(SiteLead & { partnerId: string; leadId: string | null })[]> {
  await ensurePartnerTables();
  const ps = await db.select({ id: partners.id, code: partners.code }).from(partners).where(eq(partners.ownerId, ownerId));
  if (ps.length === 0) return [];
  const byCode = new Map(ps.map((p) => [p.code, p.id]));
  const site = (await partnerSiteLeads()).filter((l) => byCode.has(l.code));
  if (site.length === 0) return [];

  const leads = await db
    .select({ id: pipelineLeads.id, email: pipelineLeads.email, phone: pipelineLeads.phone, ghlContactId: pipelineLeads.ghlContactId, createdAt: pipelineLeads.createdAt })
    .from(pipelineLeads)
    .where(and(eq(pipelineLeads.ownerId, ownerId), isNull(pipelineLeads.deletedAt)));
  const credited = new Map(
    (
      await db
        .select({ leadId: partnerReferrals.leadId, partnerId: partnerReferrals.partnerId })
        .from(partnerReferrals)
        .innerJoin(partners, eq(partners.id, partnerReferrals.partnerId))
        .where(eq(partners.ownerId, ownerId))
    ).map((r) => [r.leadId, r.partnerId])
  );

  const out: (SiteLead & { partnerId: string; leadId: string | null })[] = [];
  for (const s of site) {
    const partnerId = byCode.get(s.code)!;
    const match = leads.find(
      (l) =>
        (s.ghlContactId && l.ghlContactId === s.ghlContactId) ||
        (s.email && lower(l.email) === lower(s.email)) ||
        (digits(s.phone).length === 10 && digits(l.phone) === digits(s.phone))
    );
    let leadId: string | null = null;
    if (match) {
      const owner = credited.get(match.id);
      // Credited to another partner first, or already talking to Nexli before
      // this partner's link: not this partner's referral, so not on their page.
      if (owner && owner !== partnerId) continue;
      if (!owner && match.createdAt.getTime() < s.createdAt.getTime() - ALREADY_TALKING_MS) continue;
      if (!owner) {
        await db.insert(partnerReferrals).values({ leadId: match.id, partnerId, how: "link" }).onConflictDoNothing();
        credited.set(match.id, partnerId);
      }
      leadId = match.id;
    }
    out.push({ ...s, partnerId, leadId });
  }
  return out;
}
