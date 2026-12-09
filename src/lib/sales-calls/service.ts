import { randomBytes } from "crypto";
import { NextResponse } from "next/server";
import { and, desc, eq, isNull, or, sql } from "drizzle-orm";
import { boolean, jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { auth } from "@/auth";
import { db } from "@/db";
import { pipelineLeads } from "@/db/schema";
import { leads as siteLeads } from "@/db/external-schema";
import { ensurePipelineTable } from "@/lib/pipeline-table";
import { creativePresenters } from "@/lib/creative-studio/tables";
import { sectionById } from "@/lib/sales-calls/template";
import {
  emptyNotes,
  PAD_MAX_HEIGHT,
  PAD_MIN_HEIGHT,
  PAD_WIDTH,
  type Analysis,
  type ApplicationInfo,
  type SalesCallSummary,
  type SalesCallView,
  type SectionNotes,
  type SentRecord,
  type Stroke,
  type VoiceNote,
} from "@/lib/sales-calls/types";

/**
 * Sales call notes (Dec 8 2026): one per prospect call, admin-only. Marcel
 * writes in each section with his Apple Pencil (or types), Claude turns the
 * notes into the prospect's Bottleneck Analysis, he edits it and sends it by
 * email or text (a link to their own page, /analysis/[token]).
 */

export const salesCalls = pgTable("sales_calls", {
  id: uuid("id").defaultRandom().primaryKey(),
  ownerId: uuid("owner_id").notNull(),
  leadId: uuid("lead_id"),
  name: text("name").notNull(),
  email: text("email"),
  phone: text("phone"),
  firm: text("firm"),
  ghlContactId: text("ghl_contact_id"),
  application: jsonb("application").$type<ApplicationInfo | null>(),
  notes: jsonb("notes").$type<Record<string, SectionNotes>>().notNull().default({}),
  analysis: jsonb("analysis").$type<Analysis | null>(),
  shareToken: text("share_token"),
  sent: jsonb("sent").$type<SentRecord[]>().notNull().default([]),
  /** Daniela's voice note (voice-note.ts); null until Marcel makes one. */
  voiceNote: jsonb("voice_note").$type<VoiceNote | null>(),
  archived: boolean("archived").notNull().default(false),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});
export type SalesCall = typeof salesCalls.$inferSelect;

let ensured: Promise<void> | null = null;
export function ensureSalesCallTables(): Promise<void> {
  if (!ensured) {
    ensured = (async () => {
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS "sales_calls" (
          "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          "owner_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
          "lead_id" uuid,
          "name" text NOT NULL,
          "email" text,
          "phone" text,
          "firm" text,
          "ghl_contact_id" text,
          "application" jsonb,
          "notes" jsonb NOT NULL DEFAULT '{}'::jsonb,
          "analysis" jsonb,
          "share_token" text,
          "sent" jsonb NOT NULL DEFAULT '[]'::jsonb,
          "archived" boolean NOT NULL DEFAULT false,
          "created_at" timestamp NOT NULL DEFAULT now(),
          "updated_at" timestamp NOT NULL DEFAULT now()
        )
      `);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS "sales_calls_owner_idx" ON "sales_calls" ("owner_id", "updated_at")`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS "sales_calls_lead_idx" ON "sales_calls" ("lead_id")`);
      await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS "sales_calls_token_idx" ON "sales_calls" ("share_token") WHERE "share_token" IS NOT NULL`);
      // Dec 8 2026: Daniela's voice note, and which ElevenLabs voice is hers.
      await db.execute(sql`ALTER TABLE "sales_calls" ADD COLUMN IF NOT EXISTS "voice_note" jsonb`);
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS "sales_call_settings" (
          "owner_id" uuid PRIMARY KEY REFERENCES "users"("id") ON DELETE CASCADE,
          "daniela_voice_id" text,
          "daniela_voice_name" text,
          "updated_at" timestamp NOT NULL DEFAULT now()
        )
      `);
    })().catch((err) => {
      ensured = null;
      throw err;
    });
  }
  return ensured;
}

/** Sales calls are admin-only (Marcel and team members). */
export async function requireSalesAdmin(): Promise<{ ok: true; ownerId: string } | { ok: false; response: NextResponse }> {
  const session = await auth();
  if (!session?.user?.id) return { ok: false, response: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  if (session.user.role !== "admin") return { ok: false, response: NextResponse.json({ error: "Forbidden" }, { status: 403 }) };
  await ensureSalesCallTables();
  return { ok: true, ownerId: session.user.id };
}

export async function loadCall(ownerId: string, callId: string): Promise<SalesCall | null> {
  if (!/^[0-9a-f-]{36}$/i.test(callId)) return null;
  const [row] = await db
    .select()
    .from(salesCalls)
    .where(and(eq(salesCalls.id, callId), eq(salesCalls.ownerId, ownerId)))
    .limit(1);
  return row ?? null;
}

export const PORTAL_URL = (process.env.NEXT_PUBLIC_PORTAL_URL || "https://portal.nexli.net").replace(/\/+$/, "");
export const shareUrlOf = (token: string) => `${PORTAL_URL}/analysis/${token}`;
export const newShareToken = () => randomBytes(18).toString("base64url");

export function callView(row: SalesCall): SalesCallView {
  return {
    id: row.id,
    leadId: row.leadId,
    name: row.name,
    email: row.email,
    phone: row.phone,
    firm: row.firm,
    ghlContactId: row.ghlContactId,
    application: row.application ?? null,
    notes: row.notes ?? {},
    analysis: row.analysis ?? null,
    voice: row.voiceNote
      ? {
          script: row.voiceNote.script,
          seconds: row.voiceNote.seconds,
          cues: row.voiceNote.cues,
          madeAt: row.voiceNote.madeAt,
          analysisKey: row.voiceNote.analysisKey,
          src: `/api/dashboard/sales-calls/${row.id}/voice?v=${encodeURIComponent(row.voiceNote.madeAt)}`,
        }
      : null,
    shareUrl: row.shareToken ? shareUrlOf(row.shareToken) : null,
    sent: row.sent ?? [],
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

const hasWriting = (n: SectionNotes | undefined) => Boolean(n && (n.text.trim() || n.ink.length));

export function callSummary(row: SalesCall): SalesCallSummary {
  const sent = row.sent ?? [];
  return {
    id: row.id,
    name: row.name,
    firm: row.firm,
    leadId: row.leadId,
    written: Object.values(row.notes ?? {}).filter(hasWriting).length,
    analysis: Boolean(row.analysis),
    sentAt: sent.length ? sent[sent.length - 1].at : null,
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function listCalls(ownerId: string): Promise<SalesCallSummary[]> {
  const rows = await db
    .select()
    .from(salesCalls)
    .where(and(eq(salesCalls.ownerId, ownerId), eq(salesCalls.archived, false)))
    .orderBy(desc(salesCalls.updatedAt))
    .limit(200);
  return rows.map(callSummary);
}

/**
 * What they put in their application on nexli.net, found by email or GHL
 * contact (the newest application wins). Null when the site's table can't be
 * read or there's no match.
 */
export async function applicationFor(email: string | null, ghlContactId: string | null): Promise<ApplicationInfo | null> {
  const byEmail = email?.trim() ? sql`lower(${siteLeads.email}) = ${email.trim().toLowerCase()}` : null;
  const byGhl = ghlContactId ? eq(siteLeads.ghlContactId, ghlContactId) : null;
  const where = byEmail && byGhl ? or(byEmail, byGhl) : (byEmail ?? byGhl);
  if (!where) return null;
  try {
    const [row] = await db.select().from(siteLeads).where(where).orderBy(desc(siteLeads.createdAt)).limit(1);
    if (!row) return null;
    return {
      firmName: row.firmName ?? null,
      firmType: row.firmType ?? null,
      website: row.websiteUrl ?? null,
      annualRevenue: row.annualRevenue ?? null,
      goal: row.goal ?? null,
      problemDuration: row.problemDuration ?? null,
      budgetRange: row.budgetRange ?? null,
      timeline: row.timeline ?? null,
      taxSavings: row.taxSavings ?? null,
    };
  } catch (err) {
    console.warn("[sales-calls] application lookup failed:", err instanceof Error ? err.message : err);
    return null;
  }
}

/** Start a call's notes: from a Pipeline lead (its newest open notes if there are any), or a name typed in. */
export async function startCall(ownerId: string, input: { leadId?: string | null; name?: string | null }): Promise<SalesCall | { error: string }> {
  if (input.leadId) {
    if (!/^[0-9a-f-]{36}$/i.test(input.leadId)) return { error: "Lead not found" };
    await ensurePipelineTable();
    const [lead] = await db
      .select()
      .from(pipelineLeads)
      .where(and(eq(pipelineLeads.id, input.leadId), eq(pipelineLeads.ownerId, ownerId), isNull(pipelineLeads.deletedAt)))
      .limit(1);
    if (!lead) return { error: "Lead not found" };
    // One set of notes per lead: opening it again carries on where it was.
    const [existing] = await db
      .select()
      .from(salesCalls)
      .where(and(eq(salesCalls.ownerId, ownerId), eq(salesCalls.leadId, lead.id), eq(salesCalls.archived, false)))
      .orderBy(desc(salesCalls.updatedAt))
      .limit(1);
    if (existing) return existing;
    const application = await applicationFor(lead.email, lead.ghlContactId);
    const [row] = await db
      .insert(salesCalls)
      .values({
        ownerId,
        leadId: lead.id,
        name: lead.name,
        email: lead.email,
        phone: lead.phone,
        firm: lead.company || application?.firmName || null,
        ghlContactId: lead.ghlContactId,
        application,
      })
      .returning();
    return row;
  }
  const name = (input.name ?? "").trim().slice(0, 120);
  if (!name) return { error: "Type the prospect's name, or pick them from the Pipeline." };
  const [row] = await db.insert(salesCalls).values({ ownerId, name }).returning();
  return row;
}

/** A section's notes from the page, checked: known section, sane strokes, a bounded pad. */
export function cleanSection(sectionId: string, raw: unknown): SectionNotes | null {
  if (!sectionById(sectionId)) return null;
  const n = (raw ?? {}) as { text?: unknown; ink?: unknown; height?: unknown };
  const text = typeof n.text === "string" ? n.text.slice(0, 20_000) : "";
  const height = typeof n.height === "number" && Number.isFinite(n.height) ? Math.round(Math.min(PAD_MAX_HEIGHT, Math.max(PAD_MIN_HEIGHT, n.height))) : PAD_MIN_HEIGHT;
  const ink: Stroke[] = [];
  if (Array.isArray(n.ink)) {
    for (const s of n.ink.slice(0, 4000) as { c?: unknown; w?: unknown; hl?: unknown; p?: unknown }[]) {
      if (!s || !Array.isArray(s.p) || s.p.length < 3 || s.p.length > 30_000) continue;
      // A tenth of a pad unit: whole units made the writing look jagged.
      const p = (s.p as unknown[]).map((v) => (typeof v === "number" && Number.isFinite(v) ? Math.round(v * 10) / 10 : 0));
      const c = typeof s.c === "string" && /^#[0-9a-f]{3,8}$/i.test(s.c) ? s.c : "#0b1f44";
      const w = typeof s.w === "number" && Number.isFinite(s.w) ? Math.min(60, Math.max(1, s.w)) : 4;
      // Keep every point inside the pad.
      for (let i = 0; i + 2 < p.length; i += 3) {
        p[i] = Math.min(PAD_WIDTH, Math.max(0, p[i]));
        p[i + 1] = Math.min(height, Math.max(0, p[i + 1]));
        p[i + 2] = Math.min(100, Math.max(0, Math.round(p[i + 2])));
      }
      ink.push({ c, w, ...(s.hl === true ? { hl: true } : {}), p: p.slice(0, p.length - (p.length % 3)) });
    }
  }
  return { text, ink, height };
}

export { emptyNotes };

export const salesCallSettings = pgTable("sales_call_settings", {
  ownerId: uuid("owner_id").primaryKey(),
  danielaVoiceId: text("daniela_voice_id"),
  danielaVoiceName: text("daniela_voice_name"),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

/**
 * Daniela's presenter in Creative Studio (Dec 8 2026, Marcel: "use the voice
 * for Daniela from the Creative Studio that's saved to her presenter"): the
 * newest one named Daniela, Nexli's studio first, one with a kept ElevenLabs
 * voice before one with only its voice sample.
 */
export async function danielaPresenter(ownerId: string): Promise<{ id: string; name: string; voiceId: string | null; voicePath: string | null } | null> {
  try {
    const [p] = await db
      .select({ id: creativePresenters.id, name: creativePresenters.name, voiceId: creativePresenters.voiceId, voicePath: creativePresenters.voicePath })
      .from(creativePresenters)
      .where(
        and(
          eq(creativePresenters.ownerId, ownerId),
          isNull(creativePresenters.archivedAt),
          sql`${creativePresenters.name} ILIKE 'daniela%'`,
          sql`(${creativePresenters.voiceId} IS NOT NULL OR ${creativePresenters.voicePath} IS NOT NULL)`
        )
      )
      .orderBy(sql`${creativePresenters.voiceId} IS NOT NULL DESC`, sql`${creativePresenters.studioId} IS NULL DESC`, desc(creativePresenters.updatedAt))
      .limit(1);
    return p ?? null;
  } catch (err) {
    console.warn("[sales-calls] Daniela's presenter lookup failed:", err instanceof Error ? err.message : err);
    return null;
  }
}

export interface DanielaVoice {
  id: string;
  name: string;
  /** presenter = her Creative Studio presenter's ElevenLabs voice; setting = one set up here. */
  source: "presenter" | "setting";
}

/** Daniela's ElevenLabs voice for voice notes: her Creative Studio presenter's, else the one set up here (null when neither). */
export async function danielaVoice(ownerId: string): Promise<DanielaVoice | null> {
  const p = await danielaPresenter(ownerId);
  if (p?.voiceId) return { id: p.voiceId, name: p.name, source: "presenter" };
  const [row] = await db.select().from(salesCallSettings).where(eq(salesCallSettings.ownerId, ownerId)).limit(1);
  return row?.danielaVoiceId ? { id: row.danielaVoiceId, name: row.danielaVoiceName || "Daniela", source: "setting" } : null;
}

export async function setDanielaVoice(ownerId: string, voice: { id: string; name: string } | null): Promise<void> {
  const values = { danielaVoiceId: voice?.id ?? null, danielaVoiceName: voice?.name ?? null, updatedAt: new Date() };
  await db
    .insert(salesCallSettings)
    .values({ ownerId, ...values })
    .onConflictDoUpdate({ target: salesCallSettings.ownerId, set: values });
}
