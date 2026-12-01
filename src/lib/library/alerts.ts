import { eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";
import { getAllCalendarEvents, isGhlId, sendSmsToContact } from "@/lib/ghl-client";
import { isMissingTable, rowsOf } from "@/lib/library/read";
import { fixturesOn } from "@/lib/library/fixtures";
import type { OpenQuestion } from "@/lib/library/shared";

/**
 * Library alert texts to Marcel (Dec 1 2026). Every 5 minutes the cron looks
 * at the site's library tables and his GHL calendar, and texts his "Nexli
 * Alerts" contact (LIBRARY_ALERT_CONTACT_ID) when:
 *   - first_open: a lead opens the library for the first time
 *   - price:      a lead watches the price video (topic 'price')
 *   - ready:      a lead reaches 100% call prep
 *   - no_show:    a lead's call is under 24 hours away and they never opened it
 * plus a 7 am Eastern digest of today's calls (each lead's % and open
 * questions). Quiet hours 9 pm–7 am Eastern: alerts are held and folded into
 * the digest (after noon, anything still held goes out on its own).
 *
 * Each text goes out once: library_alerts has one row per key
 * ("<kind>:<site lead id>", "digest:<date>"), claimed before sending. The
 * "baseline" row marks when alerts started, so older activity never texts.
 * LIBRARY_ALERTS_DRY_RUN=1 logs the texts instead of sending them. The only
 * recipient anywhere in this file is LIBRARY_ALERT_CONTACT_ID.
 */

const TZ = "America/New_York";
const QUIET_FROM = 21;
const QUIET_TO = 7;
const DIGEST_UNTIL = 12;
/** The library went live on nexli.net on Nov 30 2026: calls booked before that never got the link. */
const LIBRARY_SINCE = "2026-11-30T00:00:00-05:00";
const NO_SHOW_HOURS = 24;

export type AlertKind = "first_open" | "price" | "ready" | "no_show";

// ── The portal-owned table ──────────────────────────────

let ensured: Promise<void> | null = null;

/** library_alerts (src/db/schema.ts libraryAlerts). Keep the two in sync. */
export function ensureLibraryAlertsTable(): Promise<void> {
  if (!ensured) {
    ensured = (async () => {
      await db.execute(sql`CREATE TABLE IF NOT EXISTS library_alerts (
        id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        key        TEXT NOT NULL UNIQUE,
        lead_id    UUID,
        kind       TEXT NOT NULL,
        status     TEXT NOT NULL,
        message    TEXT,
        error      TEXT,
        attempts   INTEGER NOT NULL DEFAULT 1,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        sent_at    TIMESTAMPTZ
      )`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS library_alerts_status_idx ON library_alerts (status, created_at)`);
    })().catch((err) => {
      ensured = null;
      throw err;
    });
  }
  return ensured;
}

// ── Time, Eastern ───────────────────────────────────────

function et(d: Date) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "numeric", hourCycle: "h23", minute: "2-digit", weekday: "short" })
      .formatToParts(d)
      .map((p) => [p.type, p.value])
  );
  return { ymd: `${parts.year}-${parts.month}-${parts.day}`, hour: Number(parts.hour) % 24, minute: Number(parts.minute), weekday: parts.weekday as string };
}

function clock(d: Date): string {
  const t = d.toLocaleTimeString("en-US", { timeZone: TZ, hour: "numeric", minute: "2-digit" });
  return t.replace(":00", "").replace(" AM", "am").replace(" PM", "pm");
}

/** "today 2pm", "tomorrow 10:30am", "Tue 2pm", "Dec 9 2pm". */
export function callWhen(start: Date, now: Date): string {
  const s = et(start);
  const n = et(now);
  const tomorrow = et(new Date(now.getTime() + 24 * 3600_000)).ymd;
  const days = (start.getTime() - now.getTime()) / (24 * 3600_000);
  const day =
    s.ymd === n.ymd
      ? "today"
      : s.ymd === tomorrow
        ? "tomorrow"
        : days < 6
          ? s.weekday
          : start.toLocaleDateString("en-US", { timeZone: TZ, month: "short", day: "numeric" });
  return `${day} ${clock(start)}`;
}

export const isQuiet = (now: Date) => {
  const h = et(now).hour;
  return h >= QUIET_FROM || h < QUIET_TO;
};

/** Plain text a phone shows as a normal SMS (no curly quotes, emoji or accents: they double the cost). */
export function plain(s: string): string {
  return s
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/…/g, "...")
    .replace(/[–—]/g, "-")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^\x20-\x7E\n]/g, "")
    .replace(/[ \t]+/g, " ")
    .trim();
}

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 3).trimEnd()}...` : s);

// ── Site leads ──────────────────────────────────────────

interface SiteLead {
  id: string;
  first_name: string | null;
  last_name: string | null;
  firm_name: string | null;
  email: string | null;
  ghl_contact_id: string | null;
}

export function who(l: Pick<SiteLead, "first_name" | "last_name" | "firm_name" | "email">): string {
  const name = [l.first_name, l.last_name].filter((x) => x && x.trim()).join(" ").trim() || l.email || "A lead";
  return l.firm_name?.trim() ? `${name} (${l.firm_name.trim()})` : name;
}

const LEAD_COLS = sql`l.id, l.first_name, l.last_name, l.firm_name, l.email, l.ghl_contact_id`;

// ── Calls from GHL ──────────────────────────────────────

interface Call {
  contactId: string;
  start: Date;
}

/** Nexli's upcoming appointments (not cancelled), from the GHL calendars the Calendar page reads. */
async function upcomingCalls(now: Date): Promise<Call[]> {
  const { getNexliAdminId } = await import("@/lib/foundation-project");
  const adminId = await getNexliAdminId();
  if (!adminId) return [];
  const [admin] = await db.select({ loc: users.ghlLocationId }).from(users).where(eq(users.id, adminId)).limit(1);
  if (!admin?.loc) return [];
  const events = await getAllCalendarEvents(admin.loc, new Date(now.getTime() - 3600_000).toISOString(), new Date(now.getTime() + 8 * 24 * 3600_000).toISOString());
  return events
    .filter((e) => e.contactId && e.startTime && !["cancelled", "invalid"].includes(String(e.status ?? "").toLowerCase()))
    .map((e) => ({ contactId: e.contactId, start: new Date(e.startTime) }))
    .filter((c) => !Number.isNaN(c.start.getTime()))
    .sort((a, b) => a.start.getTime() - b.start.getTime());
}

function nextCall(calls: Call[], contactId: string | null, now: Date): Call | null {
  if (!contactId) return null;
  return calls.find((c) => c.contactId === contactId && c.start.getTime() > now.getTime() - 30 * 60_000) ?? null;
}

// ── What to text ────────────────────────────────────────

export interface Candidate {
  key: string;
  kind: AlertKind;
  leadId: string;
  message: string;
}

async function claimedKeys(keys: string[]): Promise<Set<string>> {
  if (!keys.length) return new Set();
  try {
    const rows = rowsOf<{ key: string }>(await db.execute(sql`SELECT key FROM library_alerts WHERE key IN (${sql.join(keys.map((k) => sql`${k}`), sql`, `)})`));
    return new Set(rows.map((r) => r.key));
  } catch (err) {
    if (isMissingTable(err)) return new Set();
    throw err;
  }
}

/** first_open / price / ready since the baseline (library tables missing → none). */
async function activityCandidates(baseline: Date, calls: Call[], now: Date): Promise<Candidate[]> {
  const callText = (l: SiteLead) => {
    const c = nextCall(calls, l.ghl_contact_id, now);
    return c ? ` Call ${callWhen(c.start, now)}.` : "";
  };
  try {
    const opened = rowsOf<SiteLead>(
      await db.execute(sql`SELECT ${LEAD_COLS} FROM library_progress p JOIN leads l ON l.id = p.lead_id WHERE p.first_opened_at > ${baseline.toISOString()} ORDER BY p.first_opened_at LIMIT 50`)
    );
    const price = rowsOf<SiteLead>(
      await db.execute(sql`SELECT DISTINCT ON (l.id) ${LEAD_COLS} FROM library_events e JOIN leads l ON l.id = e.lead_id
        WHERE e.type = 'video_seen' AND e.topic = 'price' AND e.created_at > ${baseline.toISOString()} ORDER BY l.id, e.created_at LIMIT 50`)
    );
    const ready = rowsOf<SiteLead>(
      await db.execute(sql`SELECT DISTINCT ON (l.id) ${LEAD_COLS} FROM library_events e JOIN leads l ON l.id = e.lead_id
        WHERE e.type = 'ready' AND e.created_at > ${baseline.toISOString()} ORDER BY l.id, e.created_at LIMIT 50`)
    );
    return [
      ...opened.map((l) => ({ key: `first_open:${l.id}`, kind: "first_open" as const, leadId: l.id, message: `${who(l)} just opened the library.${callText(l)}` })),
      ...price.map((l) => ({ key: `price:${l.id}`, kind: "price" as const, leadId: l.id, message: `${who(l)} watched the price video.${callText(l)}` })),
      ...ready.map((l) => ({ key: `ready:${l.id}`, kind: "ready" as const, leadId: l.id, message: `${who(l)} finished call prep: 100%.${callText(l)}` })),
    ];
  } catch (err) {
    if (isMissingTable(err)) return [];
    throw err;
  }
}

/** Calls under 24 hours away whose lead (booked since the library went live) never opened it. */
async function noShowCandidates(calls: Call[], now: Date): Promise<Candidate[]> {
  const soon = calls.filter((c) => c.start.getTime() > now.getTime() && c.start.getTime() - now.getTime() <= NO_SHOW_HOURS * 3600_000);
  const contacts = [...new Set(soon.map((c) => c.contactId).filter((id) => isGhlId(id)))];
  if (!contacts.length) return [];
  try {
    const leads = rowsOf<SiteLead>(
      await db.execute(sql`
        SELECT DISTINCT ON (l.ghl_contact_id) ${LEAD_COLS} FROM leads l
        WHERE l.ghl_contact_id IN (${sql.join(contacts.map((c) => sql`${c}`), sql`, `)})
          -- Only leads booked once the site was recording visits (its first event):
          -- anyone booked earlier may have opened the library untracked.
          AND EXISTS (SELECT 1 FROM library_events)
          AND l.booked_call_at >= GREATEST(${LIBRARY_SINCE}::timestamptz, (SELECT min(created_at) FROM library_events))
          AND NOT EXISTS (
            SELECT 1 FROM library_progress p JOIN leads l2 ON l2.id = p.lead_id
            WHERE l2.ghl_contact_id = l.ghl_contact_id OR (l.email IS NOT NULL AND lower(l2.email) = lower(l.email))
          )
        ORDER BY l.ghl_contact_id, l.created_at DESC`)
    );
    return leads.map((l) => {
      const c = nextCall(soon, l.ghl_contact_id, now)!;
      const hours = Math.max(1, Math.round((c.start.getTime() - now.getTime()) / 3600_000));
      return { key: `no_show:${l.id}`, kind: "no_show" as const, leadId: l.id, message: `${who(l)} hasn't opened the library yet. Call ${callWhen(c.start, now)} (in ${hours}h).` };
    });
  } catch (err) {
    if (isMissingTable(err)) return [];
    throw err;
  }
}

/** Today's calls (Eastern) with each lead's % and open questions, plus the alerts held overnight. */
async function digestText(calls: Call[], held: string[], now: Date): Promise<string | null> {
  const today = et(now).ymd;
  const todays = calls.filter((c) => et(c.start).ymd === today && c.start.getTime() > now.getTime() - 30 * 60_000);
  const lines: string[] = [];
  if (todays.length) {
    const contacts = [...new Set(todays.map((c) => c.contactId))];
    let leads: (SiteLead & { progress: number | null; open_questions: unknown })[] = [];
    try {
      leads = rowsOf(
        await db.execute(sql`
          SELECT DISTINCT ON (l.ghl_contact_id) ${LEAD_COLS}, p.progress, p.open_questions
          FROM leads l LEFT JOIN library_progress p ON p.lead_id = l.id
          WHERE l.ghl_contact_id IN (${sql.join(contacts.map((c) => sql`${c}`), sql`, `)}) AND l.booked_call_at IS NOT NULL
          ORDER BY l.ghl_contact_id, p.last_seen_at DESC NULLS LAST, l.created_at DESC`)
      );
    } catch (err) {
      if (!isMissingTable(err)) throw err;
      // No library tables yet: still list the calls, from the leads table alone.
      try {
        leads = rowsOf(
          await db.execute(sql`SELECT DISTINCT ON (l.ghl_contact_id) ${LEAD_COLS}, NULL::int AS progress, NULL::jsonb AS open_questions FROM leads l
            WHERE l.ghl_contact_id IN (${sql.join(contacts.map((c) => sql`${c}`), sql`, `)}) AND l.booked_call_at IS NOT NULL
            ORDER BY l.ghl_contact_id, l.created_at DESC`)
        );
      } catch (e2) {
        if (!isMissingTable(e2)) throw e2;
      }
    }
    const byContact = new Map(leads.map((l) => [l.ghl_contact_id, l]));
    // Only prospects (a site lead that booked): client calls and internal meetings stay out.
    const prospectCalls = todays.filter((c) => byContact.has(c.contactId));
    if (prospectCalls.length) {
      lines.push(`Today's calls (${prospectCalls.length}):`);
      for (const c of prospectCalls) {
        const l = byContact.get(c.contactId)!;
        const raw = typeof l.open_questions === "string" ? JSON.parse(l.open_questions) : l.open_questions;
        const open = (Array.isArray(raw) ? (raw as OpenQuestion[]) : []).map((q) => q?.title).filter(Boolean) as string[];
        const prep = l.progress === null || l.progress === undefined ? "not opened" : `${Number(l.progress)}%`;
        const openText = open.length ? `, open: ${open.slice(0, 2).map((t) => clip(t, 48)).join("; ")}${open.length > 2 ? ` +${open.length - 2} more` : ""}` : "";
        lines.push(`${clock(c.start)} ${who(l)}: ${prep}${openText}`);
      }
    }
  }
  if (held.length) {
    if (lines.length) lines.push("");
    lines.push("Overnight:", ...held.map((m) => `- ${m}`));
  }
  if (!lines.length) return null;
  return clip(plain(`Good morning.\n${lines.join("\n")}`), 1200);
}

// ── Claim, send, record ─────────────────────────────────

async function claim(key: string, kind: string, leadId: string | null, message: string, status: "sending" | "held"): Promise<boolean> {
  const inserted = rowsOf(
    await db.execute(sql`INSERT INTO library_alerts (key, kind, lead_id, status, message) VALUES (${key}, ${kind}, ${leadId}, ${status}, ${message})
      ON CONFLICT (key) DO NOTHING RETURNING id`)
  );
  if (inserted.length) return true;
  // A failed send (or one that crashed mid-send) gets up to 3 tries in all.
  const retried = rowsOf(
    await db.execute(sql`UPDATE library_alerts SET status = ${status}, attempts = attempts + 1, message = ${message}, error = NULL, created_at = NOW()
      WHERE key = ${key} AND attempts < 3 AND (status = 'failed' OR (status = 'sending' AND created_at < NOW() - interval '15 minutes'))
      RETURNING id`)
  );
  return retried.length > 0;
}

async function record(key: string, ok: boolean, dry: boolean, error?: string) {
  await db.execute(sql`UPDATE library_alerts SET status = ${ok ? (dry ? "dry_run" : "sent") : "failed"}, sent_at = NOW(), error = ${error ?? null} WHERE key = ${key}`);
}

/** The only send in this feature: to LIBRARY_ALERT_CONTACT_ID (or the log, in dry run). */
async function sendText(message: string): Promise<{ ok: boolean; dry: boolean; error?: string }> {
  const text = plain(message);
  if (process.env.LIBRARY_ALERTS_DRY_RUN === "1") {
    console.log(`[library-alerts] DRY RUN, not sent:\n${text}`);
    return { ok: true, dry: true };
  }
  const contactId = process.env.LIBRARY_ALERT_CONTACT_ID;
  if (!isGhlId(contactId)) return { ok: false, dry: false, error: "LIBRARY_ALERT_CONTACT_ID isn't set." };
  try {
    await sendSmsToContact(contactId, text, process.env.LIBRARY_ALERT_FROM_NUMBER?.trim() || null);
    return { ok: true, dry: false };
  } catch (err) {
    return { ok: false, dry: false, error: err instanceof Error ? err.message.slice(0, 400) : "Send failed" };
  }
}

async function claimAndSend(key: string, kind: string, leadId: string | null, message: string): Promise<"sent" | "dry_run" | "failed" | "taken"> {
  if (!(await claim(key, kind, leadId, message, "sending"))) return "taken";
  const r = await sendText(message);
  await record(key, r.ok, r.dry, r.error);
  if (!r.ok) console.error(`[library-alerts] ${key} failed:`, r.error);
  return r.ok ? (r.dry ? "dry_run" : "sent") : "failed";
}

/**
 * "Send me a test text" in Pipeline → Library texts: one REAL text to
 * LIBRARY_ALERT_CONTACT_ID, even in dry run (that is the point: it proves GHL,
 * the business number and his phone before alerts go live). Only on his tap,
 * at most one a minute, and recorded like any alert so it shows in Recent texts.
 */
export async function sendTestText(): Promise<{ ok: boolean; error?: string }> {
  if (fixturesOn()) return { ok: false, error: "This is the local dev server: the test text only works on the live portal." };
  const contactId = process.env.LIBRARY_ALERT_CONTACT_ID;
  if (!isGhlId(contactId)) return { ok: false, error: "Add LIBRARY_ALERT_CONTACT_ID in Vercel (and redeploy) first." };
  await ensureLibraryAlertsTable();
  const recent = rowsOf(await db.execute(sql`SELECT 1 FROM library_alerts WHERE kind = 'test' AND created_at > NOW() - interval '1 minute' LIMIT 1`));
  if (recent.length) return { ok: false, error: "One test a minute. Give it a moment and try again." };
  const key = `test:${Date.now()}`;
  const message = plain("Nexli library alerts test: if you got this, library texts reach this phone. (Sent from Pipeline > Library texts.)");
  const inserted = rowsOf(
    await db.execute(sql`INSERT INTO library_alerts (key, kind, status, message) VALUES (${key}, 'test', 'sending', ${message}) ON CONFLICT (key) DO NOTHING RETURNING id`)
  );
  if (!inserted.length) return { ok: false, error: "One test a minute. Give it a moment and try again." };
  try {
    await sendSmsToContact(contactId, message, process.env.LIBRARY_ALERT_FROM_NUMBER?.trim() || null);
    await record(key, true, false);
    return { ok: true };
  } catch (err) {
    const error = err instanceof Error ? err.message.slice(0, 400) : "Send failed";
    await record(key, false, false, error);
    console.error("[library-alerts] test text failed:", error);
    return { ok: false, error };
  }
}

// ── The run ─────────────────────────────────────────────

export interface RunResult {
  configured: boolean;
  dryRun: boolean;
  quiet: boolean;
  sent: number;
  held: number;
  failed: number;
  digest: "sent" | "skipped" | "not_due" | "failed";
  notes: string[];
}

export const alertsConfigured = () => process.env.LIBRARY_ALERTS_DRY_RUN === "1" || isGhlId(process.env.LIBRARY_ALERT_CONTACT_ID);

/** The cron's work. Never texts anyone but LIBRARY_ALERT_CONTACT_ID. */
export async function runLibraryAlerts(now = new Date()): Promise<RunResult> {
  const dry = process.env.LIBRARY_ALERTS_DRY_RUN === "1";
  const res: RunResult = { configured: alertsConfigured(), dryRun: dry, quiet: isQuiet(now), sent: 0, held: 0, failed: 0, digest: "not_due", notes: [] };
  // Not set up yet: do nothing at all (the baseline starts the first time it is).
  if (!res.configured) {
    res.notes.push("Set LIBRARY_ALERT_CONTACT_ID (or LIBRARY_ALERTS_DRY_RUN=1) to start.");
    return res;
  }
  if (fixturesOn()) {
    res.notes.push("Fixture mode: nothing is read from or written to the library tables.");
    return res;
  }
  await ensureLibraryAlertsTable();
  await db.execute(sql`INSERT INTO library_alerts (key, kind, status) VALUES ('baseline', 'baseline', 'skipped') ON CONFLICT (key) DO NOTHING`);
  const [b] = rowsOf<{ created_at: string }>(await db.execute(sql`SELECT created_at FROM library_alerts WHERE key = 'baseline'`));
  const baseline = new Date(b.created_at);

  const t = et(now);
  const digestKey = `digest:${t.ymd}`;
  const digestWindow = !res.quiet && t.hour < DIGEST_UNTIL;
  const digestDone = digestWindow ? (await claimedKeys([digestKey])).has(digestKey) : true;

  // GHL calls: needed for the call times in texts, the no-show check (every 15 minutes) and the digest.
  let activity = await activityCandidates(baseline, [], now);
  const needCalls = activity.length > 0 || t.minute % 15 < 5 || (digestWindow && !digestDone);
  let calls: Call[] = [];
  if (needCalls) {
    try {
      calls = await upcomingCalls(now);
      if (activity.length) activity = await activityCandidates(baseline, calls, now);
    } catch (err) {
      res.notes.push(`Calendar unavailable: ${err instanceof Error ? err.message.slice(0, 160) : err}`);
    }
  }
  const noShows = t.minute % 15 < 5 ? await noShowCandidates(calls, now) : [];
  const candidates = [...activity, ...noShows];
  const taken = await claimedKeys(candidates.map((c) => c.key));

  for (const c of candidates.filter((c) => !taken.has(c.key))) {
    if (res.quiet) {
      if (await claim(c.key, c.kind, c.leadId, c.message, "held")) res.held++;
      continue;
    }
    const r = await claimAndSend(c.key, c.kind, c.leadId, c.message);
    if (r === "sent" || r === "dry_run") res.sent++;
    if (r === "failed") res.failed++;
  }

  const heldRows = res.quiet
    ? []
    : rowsOf<{ key: string; message: string }>(await db.execute(sql`SELECT key, message FROM library_alerts WHERE status = 'held' ORDER BY created_at LIMIT 30`));

  // 7 am–noon Eastern: the digest, with the night's held alerts folded in.
  if (digestWindow && !digestDone) {
    const text = await digestText(calls, heldRows.map((h) => h.message), now);
    if (!text) {
      await db.execute(sql`INSERT INTO library_alerts (key, kind, status) VALUES (${digestKey}, 'digest', 'skipped') ON CONFLICT (key) DO NOTHING`);
      res.digest = "skipped";
    } else {
      const r = await claimAndSend(digestKey, "digest", null, text);
      res.digest = r === "sent" || r === "dry_run" ? "sent" : r === "failed" ? "failed" : "not_due";
      if (res.digest === "sent" && heldRows.length) {
        await db.execute(sql`UPDATE library_alerts SET status = 'folded', sent_at = NOW() WHERE status = 'held' AND key IN (${sql.join(heldRows.map((h) => sql`${h.key}`), sql`, `)})`);
      }
    }
  } else if (!res.quiet && heldRows.length && (t.hour >= DIGEST_UNTIL || digestDone)) {
    // Anything still held after the digest (or once its window passed) goes out on its own.
    for (const h of heldRows) {
      const claimed = rowsOf(await db.execute(sql`UPDATE library_alerts SET status = 'sending' WHERE key = ${h.key} AND status = 'held' RETURNING id`));
      if (!claimed.length) continue;
      const r = await sendText(h.message);
      await record(h.key, r.ok, r.dry, r.error);
      if (r.ok) res.sent++;
      else res.failed++;
    }
  }
  return res;
}

// ── Preview (Pipeline → "Library texts"), read-only ─────

export interface AlertsPreview {
  configured: boolean;
  dryRun: boolean;
  contactSet: boolean;
  fromNumber: boolean;
  quietNow: boolean;
  /** What the next run would text (nothing is claimed or sent). */
  alerts: { kind: AlertKind; message: string }[];
  /** The 7 am digest as it would read now. */
  digest: string | null;
  /** What already went out (or was logged in dry run, held, skipped), newest first. */
  recent: RecentAlert[];
  /** When the cron's first set-up run started the alerts (null until then). */
  startedAt: string | null;
  /** Whether the site's library tables exist yet (it records the visits). */
  siteTracking: boolean;
  fixture: boolean;
  notes: string[];
}

export interface RecentAlert {
  kind: string;
  status: string;
  message: string | null;
  error: string | null;
  at: string;
}

/** The site creates library_progress / library_events when its tracking ships (read-only check). */
async function siteTablesExist(): Promise<boolean> {
  const [r] = rowsOf<{ ok: boolean }>(
    await db.execute(sql`SELECT (to_regclass('library_progress') IS NOT NULL AND to_regclass('library_events') IS NOT NULL) AS ok`)
  );
  return Boolean(r?.ok);
}

export async function previewLibraryAlerts(now = new Date()): Promise<AlertsPreview> {
  const base = {
    configured: alertsConfigured(),
    dryRun: process.env.LIBRARY_ALERTS_DRY_RUN === "1",
    contactSet: isGhlId(process.env.LIBRARY_ALERT_CONTACT_ID),
    fromNumber: Boolean(process.env.LIBRARY_ALERT_FROM_NUMBER?.trim()),
    quietNow: isQuiet(now),
  };
  if (fixturesOn()) {
    const call = (h: number) => callWhen(new Date(now.getTime() + h * 3600_000), now);
    return {
      ...base,
      fixture: true,
      notes: ["Sample texts from made-up leads (local dev server only)."],
      alerts: [
        { kind: "first_open", message: `Dana Smith (Acme CPA) just opened the library. Call ${call(26)}.` },
        { kind: "price", message: `Dana Smith (Acme CPA) watched the price video. Call ${call(26)}.` },
        { kind: "ready", message: `Luis Ortega (Ortega & Co CPAs) finished call prep: 100%. Call ${call(5)}.` },
        { kind: "no_show", message: `Priya Raman (Raman Tax Group) hasn't opened the library yet. Call ${call(20)} (in 20h).` },
      ].map((a) => ({ ...a, kind: a.kind as AlertKind, message: plain(a.message) })),
      digest: plain(
        [
          "Good morning.",
          "Today's calls (3):",
          "10am Luis Ortega (Ortega & Co CPAs): 100%",
          "1pm Dana Smith (Acme CPA): 67%, open: What happens if results disappoint?; How much should we spend on Meta ads?",
          "3:30pm Priya Raman (Raman Tax Group): not opened",
          "",
          "Overnight:",
          "- Dana Smith (Acme CPA) watched the price video.",
        ].join("\n")
      ),
      recent: [
        { kind: "first_open", status: "dry_run", message: plain(`Luis Ortega (Ortega & Co CPAs) just opened the library. Call ${call(5)}.`), error: null, at: new Date(now.getTime() - 40 * 60_000).toISOString() },
        { kind: "digest", status: "skipped", message: null, error: null, at: new Date(now.getTime() - 3 * 3600_000).toISOString() },
      ],
      startedAt: new Date(now.getTime() - 3 * 3600_000).toISOString(),
      siteTracking: true,
    };
  }
  const notes: string[] = [];
  let baseline = new Date(now.getTime() - 24 * 3600_000);
  let startedAt: string | null = null;
  try {
    const [b] = rowsOf<{ created_at: string }>(await db.execute(sql`SELECT created_at FROM library_alerts WHERE key = 'baseline'`));
    if (b) {
      baseline = new Date(b.created_at);
      startedAt = baseline.toISOString();
    } else notes.push("Alerts haven't started yet: this shows the last 24 hours.");
  } catch (err) {
    if (!isMissingTable(err)) throw err;
    notes.push("Alerts haven't started yet: this shows the last 24 hours.");
  }
  let calls: Call[] = [];
  try {
    calls = await upcomingCalls(now);
  } catch (err) {
    notes.push(`Calendar unavailable: ${err instanceof Error ? err.message.slice(0, 160) : err}`);
  }
  const candidates = [...(await activityCandidates(baseline, calls, now)), ...(await noShowCandidates(calls, now))];
  const taken = await claimedKeys(candidates.map((c) => c.key));
  let held: string[] = [];
  let recent: RecentAlert[] = [];
  try {
    held = rowsOf<{ message: string }>(await db.execute(sql`SELECT message FROM library_alerts WHERE status = 'held' ORDER BY created_at LIMIT 30`)).map((r) => r.message);
    recent = rowsOf<{ kind: string; status: string; message: string | null; error: string | null; at: string }>(
      await db.execute(sql`SELECT kind, status, message, error, COALESCE(sent_at, created_at) AS at FROM library_alerts
        WHERE kind <> 'baseline' ORDER BY COALESCE(sent_at, created_at) DESC LIMIT 20`)
    ).map((r) => ({ kind: r.kind, status: r.status, message: r.message, error: r.error, at: new Date(r.at).toISOString() }));
  } catch (err) {
    if (!isMissingTable(err)) throw err;
  }
  return {
    ...base,
    fixture: false,
    notes,
    alerts: candidates.filter((c) => !taken.has(c.key)).map((c) => ({ kind: c.kind, message: plain(c.message) })),
    digest: await digestText(calls, held, now),
    recent,
    startedAt,
    siteTracking: await siteTablesExist(),
  };
}
