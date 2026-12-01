import { sql } from "drizzle-orm";
import { db } from "@/db";

/**
 * The phone app's tables (Dec 1 2026), created at runtime like the rest of
 * the portal's later tables (no migration pipeline):
 * - app_push_subscriptions: one row per device that turned notifications on
 * - app_push_prefs: which kinds he muted
 * - app_settings: the VAPID key pair (unless VAPID_PUBLIC_KEY/VAPID_PRIVATE_KEY are set)
 * - app_passkeys: Face ID sign-ins (WebAuthn passkeys), per person
 * - app_webauthn_challenges: one-use challenges, 5 minutes
 */
let ensured: Promise<void> | null = null;

export function ensurePhoneAppTables(): Promise<void> {
  if (!ensured) {
    ensured = (async () => {
      const statements = [
        sql`CREATE TABLE IF NOT EXISTS app_push_subscriptions (
          id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          user_id      UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          endpoint     TEXT NOT NULL UNIQUE,
          p256dh       TEXT NOT NULL,
          auth         TEXT NOT NULL,
          device       TEXT,
          created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          last_sent_at TIMESTAMPTZ,
          failures     INT NOT NULL DEFAULT 0
        )`,
        sql`CREATE INDEX IF NOT EXISTS app_push_subscriptions_user_idx ON app_push_subscriptions (user_id)`,
        sql`CREATE TABLE IF NOT EXISTS app_push_prefs (
          user_id    UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
          muted      JSONB NOT NULL DEFAULT '[]'::jsonb,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )`,
        sql`CREATE TABLE IF NOT EXISTS app_settings (
          key        TEXT PRIMARY KEY,
          value      JSONB NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )`,
        sql`CREATE TABLE IF NOT EXISTS app_passkeys (
          id           TEXT PRIMARY KEY,
          user_id      UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          public_key   TEXT NOT NULL,
          counter      BIGINT NOT NULL DEFAULT 0,
          transports   JSONB,
          device_type  TEXT,
          backed_up    BOOLEAN,
          name         TEXT,
          rp_id        TEXT NOT NULL,
          created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          last_used_at TIMESTAMPTZ
        )`,
        sql`CREATE INDEX IF NOT EXISTS app_passkeys_user_idx ON app_passkeys (user_id)`,
        sql`CREATE TABLE IF NOT EXISTS app_webauthn_challenges (
          id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          challenge  TEXT NOT NULL,
          kind       TEXT NOT NULL,
          user_id    UUID,
          rp_id      TEXT NOT NULL,
          origin     TEXT NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )`,
      ];
      for (const s of statements) await db.execute(s);
    })().catch((err) => {
      ensured = null;
      throw err;
    });
  }
  return ensured;
}

/** Rows from db.execute (neon-http returns { rows }). */
export function rowsOf<T>(r: unknown): T[] {
  return (Array.isArray(r) ? r : ((r as { rows?: unknown[] }).rows ?? [])) as T[];
}
