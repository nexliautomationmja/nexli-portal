import crypto from "crypto";
import { cookies } from "next/headers";
import { and, eq, gt, isNull } from "drizzle-orm";
import { db } from "@/db";
import { ensurePartnerTables, partnerLoginLinks, partnerSessions, partners } from "@/lib/partners/tables";
import { PORTAL_ORIGIN } from "@/lib/partners/shared";

/**
 * Partner sign-in (Dec 9 2026): an emailed one-time link, then a session
 * cookie of its own — separate from the dashboard's login and the client
 * portal's, so a partner can never reach either.
 */

export const PARTNER_SESSION_COOKIE = "nexli-partner-session";
const SESSION_DAYS = 60;
/** A sign-in link from the page lasts this long; an invitation, a week. */
const LINK_MINUTES = 30;
const INVITE_MINUTES = 7 * 24 * 60;

export type Partner = typeof partners.$inferSelect;

/** A one-time sign-in link for this partner. */
export async function partnerSignInUrl(partnerId: string, invite = false): Promise<string> {
  await ensurePartnerTables();
  const token = crypto.randomBytes(32).toString("base64url");
  await db.insert(partnerLoginLinks).values({
    token,
    partnerId,
    expiresAt: new Date(Date.now() + (invite ? INVITE_MINUTES : LINK_MINUTES) * 60_000),
  });
  return `${PORTAL_ORIGIN}/api/partner/auth/verify?token=${token}`;
}

/** Uses up a sign-in link; the partner's id when it was valid and the partner is active. */
export async function redeemSignIn(token: string): Promise<string | null> {
  await ensurePartnerTables();
  const [used] = await db
    .update(partnerLoginLinks)
    .set({ usedAt: new Date() })
    .where(and(eq(partnerLoginLinks.token, token), gt(partnerLoginLinks.expiresAt, new Date()), isNull(partnerLoginLinks.usedAt)))
    .returning({ partnerId: partnerLoginLinks.partnerId });
  if (!used) return null;
  const [p] = await db.select({ id: partners.id, status: partners.status }).from(partners).where(eq(partners.id, used.partnerId)).limit(1);
  if (!p || p.status !== "active") return null;
  await db.update(partners).set({ lastLoginAt: new Date() }).where(eq(partners.id, p.id));
  return p.id;
}

export async function createPartnerSession(partnerId: string): Promise<{ token: string; maxAge: number }> {
  const token = crypto.randomBytes(32).toString("base64url");
  const maxAge = SESSION_DAYS * 24 * 60 * 60;
  await db.insert(partnerSessions).values({ token, partnerId, expiresAt: new Date(Date.now() + maxAge * 1000) });
  return { token, maxAge };
}

/** The signed-in partner (server components and route handlers), or null. Paused partners are signed out. */
export async function currentPartner(): Promise<Partner | null> {
  const token = (await cookies()).get(PARTNER_SESSION_COOKIE)?.value;
  if (!token) return null;
  await ensurePartnerTables();
  const [row] = await db
    .select({ partner: partners })
    .from(partnerSessions)
    .innerJoin(partners, eq(partners.id, partnerSessions.partnerId))
    .where(and(eq(partnerSessions.token, token), gt(partnerSessions.expiresAt, new Date())))
    .limit(1);
  if (!row || row.partner.status !== "active") return null;
  return row.partner;
}

export async function endPartnerSession(): Promise<void> {
  const token = (await cookies()).get(PARTNER_SESSION_COOKIE)?.value;
  if (!token) return;
  await ensurePartnerTables();
  await db.delete(partnerSessions).where(eq(partnerSessions.token, token));
}
