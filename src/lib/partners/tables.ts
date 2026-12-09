import { sql } from "drizzle-orm";
import { integer, pgTable, primaryKey, text, timestamp, uuid, bigserial } from "drizzle-orm/pg-core";
import { db } from "@/db";
import { ensurePipelineTable } from "@/lib/pipeline-table";
import type { PartnerStatus, PayoutStatus } from "@/lib/partners/shared";

/**
 * The Partner Program's tables (Dec 9 2026). Runtime DDL like the rest of
 * the portal (no migration pipeline): created the first time a partner
 * route runs. A pipeline lead's partner lives in partner_referrals, keyed by
 * the lead, so pipeline_leads itself is never altered.
 */

export const partners = pgTable("partners", {
  id: uuid("id").primaryKey().defaultRandom(),
  ownerId: uuid("owner_id").notNull(),
  name: text("name").notNull(),
  email: text("email").notNull(),
  phone: text("phone"),
  company: text("company"),
  code: text("code").notNull(),
  status: text("status").$type<PartnerStatus>().notNull().default("active"),
  notes: text("notes"),
  termsVersion: text("terms_version"),
  termsAcceptedAt: timestamp("terms_accepted_at"),
  termsIp: text("terms_ip"),
  termsName: text("terms_name"),
  w9Path: text("w9_path"),
  w9UploadedAt: timestamp("w9_uploaded_at"),
  invitedAt: timestamp("invited_at"),
  lastLoginAt: timestamp("last_login_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const partnerSessions = pgTable("partner_sessions", {
  token: text("token").primaryKey(),
  partnerId: uuid("partner_id").notNull(),
  expiresAt: timestamp("expires_at").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const partnerLoginLinks = pgTable("partner_login_links", {
  token: text("token").primaryKey(),
  partnerId: uuid("partner_id").notNull(),
  expiresAt: timestamp("expires_at").notNull(),
  usedAt: timestamp("used_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const partnerClicks = pgTable("partner_clicks", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  partnerId: uuid("partner_id").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

/** Which partner sent a pipeline lead: by their link, or set by hand. First partner wins. */
export const partnerReferrals = pgTable("partner_referrals", {
  leadId: uuid("lead_id").primaryKey(),
  partnerId: uuid("partner_id").notNull(),
  how: text("how").$type<"link" | "manual">().notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

/** One per client payment that earns the partner money: slot 1–6 (a month) or 0 (the prepayment). */
export const partnerPayouts = pgTable(
  "partner_payouts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    partnerId: uuid("partner_id").notNull(),
    leadId: uuid("lead_id").notNull(),
    engagementId: uuid("engagement_id").notNull(),
    invoiceId: uuid("invoice_id").notNull(),
    kind: text("kind").$type<"monthly" | "prepay">().notNull(),
    slot: integer("slot").notNull(),
    amountCents: integer("amount_cents").notNull(),
    clientName: text("client_name").notNull(),
    clientPaidAt: timestamp("client_paid_at"),
    status: text("status").$type<PayoutStatus>().notNull().default("owed"),
    paidAt: timestamp("paid_at"),
    paidNote: text("paid_note"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [primaryKey({ name: "partner_payouts_slot", columns: [t.engagementId, t.slot] })]
);

let ensured: Promise<void> | null = null;

export function ensurePartnerTables(): Promise<void> {
  if (!ensured) {
    ensured = (async () => {
      await ensurePipelineTable();
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS "partners" (
          "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          "owner_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
          "name" text NOT NULL,
          "email" text NOT NULL,
          "phone" text,
          "company" text,
          "code" text NOT NULL,
          "status" text NOT NULL DEFAULT 'active',
          "notes" text,
          "terms_version" text,
          "terms_accepted_at" timestamp,
          "terms_ip" text,
          "terms_name" text,
          "w9_path" text,
          "w9_uploaded_at" timestamp,
          "invited_at" timestamp,
          "last_login_at" timestamp,
          "created_at" timestamp NOT NULL DEFAULT now(),
          "updated_at" timestamp NOT NULL DEFAULT now()
        )
      `);
      await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS "partners_code_idx" ON "partners" ("code")`);
      await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS "partners_email_idx" ON "partners" (lower("email"))`);
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS "partner_sessions" (
          "token" text PRIMARY KEY,
          "partner_id" uuid NOT NULL REFERENCES "partners"("id") ON DELETE CASCADE,
          "expires_at" timestamp NOT NULL,
          "created_at" timestamp NOT NULL DEFAULT now()
        )
      `);
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS "partner_login_links" (
          "token" text PRIMARY KEY,
          "partner_id" uuid NOT NULL REFERENCES "partners"("id") ON DELETE CASCADE,
          "expires_at" timestamp NOT NULL,
          "used_at" timestamp,
          "created_at" timestamp NOT NULL DEFAULT now()
        )
      `);
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS "partner_clicks" (
          "id" bigserial PRIMARY KEY,
          "partner_id" uuid NOT NULL REFERENCES "partners"("id") ON DELETE CASCADE,
          "created_at" timestamp NOT NULL DEFAULT now()
        )
      `);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS "partner_clicks_partner_idx" ON "partner_clicks" ("partner_id")`);
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS "partner_referrals" (
          "lead_id" uuid PRIMARY KEY REFERENCES "pipeline_leads"("id") ON DELETE CASCADE,
          "partner_id" uuid NOT NULL REFERENCES "partners"("id") ON DELETE CASCADE,
          "how" text NOT NULL,
          "created_at" timestamp NOT NULL DEFAULT now()
        )
      `);
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS "partner_payouts" (
          "id" uuid NOT NULL DEFAULT gen_random_uuid() UNIQUE,
          "partner_id" uuid NOT NULL REFERENCES "partners"("id") ON DELETE CASCADE,
          "lead_id" uuid NOT NULL,
          "engagement_id" uuid NOT NULL,
          "invoice_id" uuid NOT NULL UNIQUE,
          "kind" text NOT NULL,
          "slot" integer NOT NULL,
          "amount_cents" integer NOT NULL,
          "client_name" text NOT NULL,
          "client_paid_at" timestamp,
          "status" text NOT NULL DEFAULT 'owed',
          "paid_at" timestamp,
          "paid_note" text,
          "created_at" timestamp NOT NULL DEFAULT now(),
          CONSTRAINT "partner_payouts_slot" PRIMARY KEY ("engagement_id", "slot")
        )
      `);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS "partner_payouts_partner_idx" ON "partner_payouts" ("partner_id")`);
    })().catch((err) => {
      ensured = null;
      throw err;
    });
  }
  return ensured;
}
