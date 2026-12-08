import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { draftAnalysis } from "@/lib/sales-calls/analysis";
import { callView, loadCall, requireSalesAdmin, salesCalls } from "@/lib/sales-calls/service";
import { claudeError } from "@/lib/creative-studio/script";

export const maxDuration = 300;

type Ctx = { params: Promise<{ callId: string }> };

/** Claude reads the notes (handwriting and typing) and writes the prospect's Bottleneck Analysis; it replaces the draft. */
export async function POST(_req: NextRequest, { params }: Ctx) {
  const access = await requireSalesAdmin();
  if (!access.ok) return access.response;
  const row = await loadCall(access.ownerId, (await params).callId);
  if (!row) return NextResponse.json({ error: "Call notes not found" }, { status: 404 });
  try {
    const analysis = await draftAnalysis({ name: row.name, firm: row.firm, application: row.application ?? null, notes: row.notes ?? {} });
    const [updated] = await db.update(salesCalls).set({ analysis, updatedAt: new Date() }).where(eq(salesCalls.id, row.id)).returning();
    return NextResponse.json({ call: callView(updated) });
  } catch (err) {
    console.error("[sales-calls] analysis failed:", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: claudeError(err, "Writing the analysis failed. Try again.") }, { status: 500 });
  }
}
