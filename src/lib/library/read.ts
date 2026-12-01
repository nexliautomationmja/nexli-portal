import { sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { EMPTY_DETAIL, type CallPrep, type LibraryDetail, type OpenQuestion } from "@/lib/library/shared";
import { fixtureCallPrep, fixtureDetail, fixturesOn } from "@/lib/library/fixtures";

/**
 * Reads of the site's library tables, matched to the portal's Pipeline leads
 * through the site's `leads` row: by GHL contact id, else by email. The
 * tables belong to nexli.net and may not exist yet: a missing table reads as
 * "no activity", never an error.
 */

export interface LeadRef {
  id: string;
  email: string | null;
  ghlContactId: string | null;
}

export function rowsOf<T>(r: unknown): T[] {
  return (Array.isArray(r) ? r : ((r as { rows?: unknown[] }).rows ?? [])) as T[];
}

/** Postgres "undefined table" (42P01), however the driver wraps it. */
export function isMissingTable(err: unknown): boolean {
  const e = err as { code?: string; message?: string; cause?: { code?: string; message?: string } } | null;
  const code = e?.code ?? e?.cause?.code;
  const msg = `${e?.message ?? ""} ${e?.cause?.message ?? ""}`;
  return code === "42P01" || /relation "[^"]+" does not exist/i.test(msg);
}

const iso = (v: unknown): string | null => (v ? new Date(v as string).toISOString() : null);
const list = (vals: string[]): SQL => sql.join(vals.map((v) => sql`${v}`), sql`, `);

function whereLead(ids: string[], emails: string[]): SQL | null {
  const parts: SQL[] = [];
  if (ids.length) parts.push(sql`l.ghl_contact_id IN (${list(ids)})`);
  if (emails.length) parts.push(sql`lower(l.email) IN (${list(emails)})`);
  return parts.length ? sql.join(parts, sql` OR `) : null;
}

/** Each Pipeline lead's call prep ("Not opened" when there's no row, or no table yet). */
export async function callPrepFor(leads: LeadRef[]): Promise<Record<string, CallPrep>> {
  const out: Record<string, CallPrep> = {};
  if (fixturesOn()) {
    for (const l of leads) out[l.id] = fixtureCallPrep(l.id);
    return out;
  }
  const ids = [...new Set(leads.map((l) => l.ghlContactId).filter((x): x is string => Boolean(x)))];
  const emails = [...new Set(leads.map((l) => l.email?.trim().toLowerCase()).filter((x): x is string => Boolean(x)))];
  const where = whereLead(ids, emails);
  for (const l of leads) out[l.id] = { opened: false, progress: 0, lastSeenAt: null };
  if (!where) return out;
  let rows: { progress: number; last_seen_at: string; email: string | null; ghl_contact_id: string | null }[];
  try {
    rows = rowsOf(
      await db.execute(sql`
        SELECT p.progress, p.last_seen_at, l.email, l.ghl_contact_id
        FROM library_progress p JOIN leads l ON l.id = p.lead_id
        WHERE ${where}`)
    );
  } catch (err) {
    if (!isMissingTable(err)) console.error("[library] call prep read failed:", err instanceof Error ? err.message : err);
    return out;
  }
  for (const l of leads) {
    const email = l.email?.trim().toLowerCase();
    const mine = rows.filter((r) => (l.ghlContactId && r.ghl_contact_id === l.ghlContactId) || (email && r.email?.toLowerCase() === email));
    const byContact = mine.filter((r) => l.ghlContactId && r.ghl_contact_id === l.ghlContactId);
    const pick = (byContact.length ? byContact : mine).sort((a, b) => String(b.last_seen_at).localeCompare(String(a.last_seen_at)))[0];
    if (pick) out[l.id] = { opened: true, progress: Math.max(0, Math.min(100, Number(pick.progress) || 0)), lastSeenAt: iso(pick.last_seen_at) };
  }
  return out;
}

function questions(v: unknown): OpenQuestion[] {
  const arr = typeof v === "string" ? (JSON.parse(v) as unknown) : v;
  if (!Array.isArray(arr)) return [];
  return arr
    .map((q) => (q && typeof q === "object" ? { id: String((q as { id?: unknown }).id ?? ""), title: String((q as { title?: unknown }).title ?? "") } : null))
    .filter((q): q is OpenQuestion => Boolean(q && q.title));
}

/** One Pipeline lead's Library sheet. */
export async function libraryDetailFor(lead: LeadRef): Promise<LibraryDetail> {
  if (fixturesOn()) return fixtureDetail(lead.id);
  const email = lead.email?.trim().toLowerCase() || null;
  const where = whereLead(lead.ghlContactId ? [lead.ghlContactId] : [], email ? [email] : []);
  if (!where) return { ...EMPTY_DETAIL, available: true };
  try {
    const [p] = rowsOf<{
      lead_id: string;
      progress: number;
      answered: number;
      total: number;
      open_questions: unknown;
      angle: string | null;
      first_opened_at: string;
      last_seen_at: string;
      by_contact: boolean;
    }>(
      await db.execute(sql`
        SELECT p.*, (l.ghl_contact_id IS NOT DISTINCT FROM ${lead.ghlContactId}) AS by_contact
        FROM library_progress p JOIN leads l ON l.id = p.lead_id
        WHERE ${where}
        ORDER BY by_contact DESC, p.last_seen_at DESC
        LIMIT 1`)
    );
    if (!p) return { ...EMPTY_DETAIL, available: true };
    const events = rowsOf<{ type: string; label: string | null; topic: string | null; value: number | null; created_at: string }>(
      await db.execute(sql`
        SELECT type, label, topic, value, created_at FROM library_events
        WHERE lead_id = ${p.lead_id} ORDER BY created_at DESC LIMIT 200`)
    ).map((e) => ({ type: e.type, label: e.label, topic: e.topic, value: e.value === null ? null : Number(e.value), at: iso(e.created_at) as string }));
    return {
      available: true,
      found: true,
      progress: Math.max(0, Math.min(100, Number(p.progress) || 0)),
      answered: Number(p.answered) || 0,
      total: Number(p.total) || 0,
      openQuestions: questions(p.open_questions),
      angle: p.angle,
      firstOpenedAt: iso(p.first_opened_at),
      lastSeenAt: iso(p.last_seen_at),
      videos: events
        .filter((e) => e.type === "video_seen")
        .reverse()
        .map((e) => ({ label: e.label ?? "A video", topic: e.topic, at: e.at })),
      events,
    };
  } catch (err) {
    if (!isMissingTable(err)) console.error("[library] detail read failed:", err instanceof Error ? err.message : err);
    return { ...EMPTY_DETAIL, available: !isMissingTable(err) };
  }
}
