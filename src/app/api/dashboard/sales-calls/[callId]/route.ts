import { NextRequest, NextResponse } from "next/server";
import { eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { cleanAnalysis } from "@/lib/sales-calls/analysis";
import { callView, cleanSection, loadCall, requireSalesAdmin, salesCalls } from "@/lib/sales-calls/service";

type Ctx = { params: Promise<{ callId: string }> };

const notFound = () => NextResponse.json({ error: "Call notes not found" }, { status: 404 });

export async function GET(_req: NextRequest, { params }: Ctx) {
  const access = await requireSalesAdmin();
  if (!access.ok) return access.response;
  const row = await loadCall(access.ownerId, (await params).callId);
  return row ? NextResponse.json({ call: callView(row) }) : notFound();
}

/**
 * Save as Marcel writes: { section, notes } (one section's typed notes, ink
 * and pad height — only that section's key is written, so two sections saving
 * at once never undo each other), { prospect: { name, email, phone, firm } },
 * or { analysis } (his edits to the draft).
 */
export async function PATCH(req: NextRequest, { params }: Ctx) {
  const access = await requireSalesAdmin();
  if (!access.ok) return access.response;
  const row = await loadCall(access.ownerId, (await params).callId);
  if (!row) return notFound();
  const body = (await req.json().catch(() => null)) as {
    section?: unknown;
    notes?: unknown;
    prospect?: { name?: unknown; email?: unknown; phone?: unknown; firm?: unknown };
    analysis?: unknown;
  } | null;

  if (typeof body?.section === "string") {
    const notes = cleanSection(body.section, body.notes);
    if (!notes) return NextResponse.json({ error: "Unknown section" }, { status: 400 });
    await db.execute(sql`
      UPDATE "sales_calls"
      SET "notes" = jsonb_set(coalesce("notes", '{}'::jsonb), ${`{${body.section}}`}::text[], ${JSON.stringify(notes)}::jsonb, true),
          "updated_at" = now()
      WHERE "id" = ${row.id}
    `);
    return NextResponse.json({ ok: true });
  }
  if (body?.prospect) {
    const t = (v: unknown, n: number) => (typeof v === "string" ? v.trim().slice(0, n) || null : undefined);
    const name = t(body.prospect.name, 120);
    const [updated] = await db
      .update(salesCalls)
      .set({
        ...(name ? { name } : {}),
        ...(t(body.prospect.email, 200) !== undefined ? { email: t(body.prospect.email, 200) } : {}),
        ...(t(body.prospect.phone, 40) !== undefined ? { phone: t(body.prospect.phone, 40) } : {}),
        ...(t(body.prospect.firm, 160) !== undefined ? { firm: t(body.prospect.firm, 160) } : {}),
        updatedAt: new Date(),
      })
      .where(eq(salesCalls.id, row.id))
      .returning();
    return NextResponse.json({ call: callView(updated) });
  }
  // { analysis: null } takes it off (they get the notes document only).
  if (body?.analysis === null) {
    const [updated] = await db.update(salesCalls).set({ analysis: null, updatedAt: new Date() }).where(eq(salesCalls.id, row.id)).returning();
    return NextResponse.json({ call: callView(updated) });
  }
  if (body?.analysis !== undefined) {
    if (!row.analysis) return NextResponse.json({ error: "Write the analysis first." }, { status: 400 });
    const [updated] = await db
      .update(salesCalls)
      .set({ analysis: cleanAnalysis(body.analysis, row.analysis), updatedAt: new Date() })
      .where(eq(salesCalls.id, row.id))
      .returning();
    return NextResponse.json({ call: callView(updated) });
  }
  return NextResponse.json({ error: "Nothing to save" }, { status: 400 });
}

/** Take the notes off the list (kept, not deleted; the prospect's link keeps working). */
export async function DELETE(_req: NextRequest, { params }: Ctx) {
  const access = await requireSalesAdmin();
  if (!access.ok) return access.response;
  const row = await loadCall(access.ownerId, (await params).callId);
  if (!row) return notFound();
  await db.update(salesCalls).set({ archived: true, updatedAt: new Date() }).where(eq(salesCalls.id, row.id));
  return NextResponse.json({ ok: true });
}
