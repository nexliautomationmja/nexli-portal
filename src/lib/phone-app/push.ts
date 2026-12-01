import { sql } from "drizzle-orm";
import { generateVAPIDKeys, sendNotification, WebPushError } from "web-push";
import { db } from "@/db";
import { ensurePhoneAppTables, rowsOf } from "@/lib/phone-app/tables";
import { DEFAULT_MUTED, isPushKind, type PushKind } from "@/lib/phone-app/shared";

/**
 * Lock-screen notifications on Marcel's phone (Dec 1 2026): standard Web
 * Push, which iPhones deliver to home-screen apps (iOS 16.4+). The payload is
 * encrypted to the device; Apple's push service only sees the portal's URL as
 * the sender. Never throws: a notification that can't be sent is logged and
 * skipped, so it can't break what triggered it.
 */

const SUBJECT = process.env.NEXT_PUBLIC_PORTAL_URL || "https://portal.nexli.net";

export interface PushMessage {
  title: string;
  body: string;
  /** Where tapping it opens (a portal path). */
  url?: string;
  /** Same tag = the newer one replaces the older one on the lock screen. */
  tag?: string;
}

type Keys = { publicKey: string; privateKey: string };
let cached: Keys | null = null;

/** The VAPID key pair: from Vercel env when set, else made once and kept in app_settings. */
export async function vapidKeys(): Promise<Keys> {
  const envPublic = process.env.VAPID_PUBLIC_KEY;
  const envPrivate = process.env.VAPID_PRIVATE_KEY;
  if (envPublic && envPrivate) return { publicKey: envPublic, privateKey: envPrivate };
  if (cached) return cached;
  await ensurePhoneAppTables();
  const read = async () => rowsOf<{ value: Keys }>(await db.execute(sql`SELECT value FROM app_settings WHERE key = 'vapid' LIMIT 1`))[0]?.value ?? null;
  let keys = await read();
  if (!keys) {
    const fresh = generateVAPIDKeys();
    // Two first requests at once: the first insert wins and both read it back.
    await db.execute(sql`INSERT INTO app_settings (key, value) VALUES ('vapid', ${JSON.stringify(fresh)}::jsonb) ON CONFLICT (key) DO NOTHING`);
    keys = await read();
  }
  if (!keys) throw new Error("No VAPID keys");
  cached = keys;
  return keys;
}

export async function mutedKinds(userId: string): Promise<PushKind[]> {
  await ensurePhoneAppTables();
  const row = rowsOf<{ muted: unknown }>(await db.execute(sql`SELECT muted FROM app_push_prefs WHERE user_id = ${userId} LIMIT 1`))[0];
  if (!row) return DEFAULT_MUTED;
  return Array.isArray(row.muted) ? row.muted.filter(isPushKind) : DEFAULT_MUTED;
}

export async function setMutedKinds(userId: string, muted: PushKind[]): Promise<void> {
  await ensurePhoneAppTables();
  await db.execute(sql`
    INSERT INTO app_push_prefs (user_id, muted, updated_at) VALUES (${userId}, ${JSON.stringify(muted)}::jsonb, NOW())
    ON CONFLICT (user_id) DO UPDATE SET muted = EXCLUDED.muted, updated_at = NOW()`);
}

type Sub = { id: string; endpoint: string; p256dh: string; auth: string; failures: number };

/**
 * Send to every device this person turned notifications on for. `force`
 * skips the mute list (the Settings "Send a test" button). Returns how many
 * devices took it.
 */
export async function sendPush(userId: string | null | undefined, kind: PushKind | "test", msg: PushMessage, force = false): Promise<number> {
  if (!userId) return 0;
  try {
    await ensurePhoneAppTables();
    if (!force && kind !== "test" && (await mutedKinds(userId)).includes(kind)) return 0;
    const subs = rowsOf<Sub>(await db.execute(sql`SELECT id, endpoint, p256dh, auth, failures FROM app_push_subscriptions WHERE user_id = ${userId}`));
    if (subs.length === 0) return 0;
    const { publicKey, privateKey } = await vapidKeys();
    const payload = JSON.stringify({
      title: msg.title.slice(0, 120),
      body: msg.body.replace(/<[^>]+>/g, "").slice(0, 400),
      url: msg.url && msg.url.startsWith("/") ? msg.url : "/dashboard",
      tag: msg.tag,
    });
    let sent = 0;
    await Promise.all(
      subs.map(async (s) => {
        try {
          await sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, {
            vapidDetails: { subject: SUBJECT, publicKey, privateKey },
            TTL: 24 * 60 * 60,
            urgency: "high",
            timeout: 10_000,
          });
          sent++;
          await db.execute(sql`UPDATE app_push_subscriptions SET last_sent_at = NOW(), failures = 0 WHERE id = ${s.id}`);
        } catch (err) {
          const status = err instanceof WebPushError ? err.statusCode : 0;
          // Gone (the app was removed, or notifications turned off in iOS Settings): forget the device.
          if (status === 404 || status === 410 || s.failures >= 9) {
            await db.execute(sql`DELETE FROM app_push_subscriptions WHERE id = ${s.id}`);
          } else {
            await db.execute(sql`UPDATE app_push_subscriptions SET failures = failures + 1 WHERE id = ${s.id}`);
          }
          console.error("[push] send failed:", status || (err instanceof Error ? err.message : err));
        }
      })
    );
    return sent;
  } catch (err) {
    console.error("[push] skipped:", err instanceof Error ? err.message : err);
    return 0;
  }
}

/** To the Nexli admin (Marcel): the portal's notifications go to him, as their emails do. */
export async function pushToAdmin(kind: PushKind, msg: PushMessage): Promise<number> {
  try {
    const { getNexliAdminId } = await import("@/lib/foundation-project");
    return await sendPush(await getNexliAdminId(), kind, msg);
  } catch (err) {
    console.error("[push] admin lookup failed:", err instanceof Error ? err.message : err);
    return 0;
  }
}
