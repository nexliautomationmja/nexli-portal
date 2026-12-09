import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { callView, loadCall, newShareToken, requireSalesAdmin, salesCalls, shareUrlOf } from "@/lib/sales-calls/service";
import { analysisText, sendAnalysisEmail, sendAnalysisText } from "@/lib/sales-calls/send";

type Ctx = { params: Promise<{ callId: string }> };

/**
 * Send the prospect their call notes (and their Bottleneck Analysis when written): { via: "email", to? } or
 * { via: "sms", message? } (a text to their GHL contact). Only on Marcel's
 * tap. Gives the analysis its link the first time; { via: "link" } only
 * makes the link (to preview their page), sending nothing.
 */
export async function POST(req: NextRequest, { params }: Ctx) {
  const access = await requireSalesAdmin();
  if (!access.ok) return access.response;
  const row = await loadCall(access.ownerId, (await params).callId);
  if (!row) return NextResponse.json({ error: "Call notes not found" }, { status: 404 });
  const body = (await req.json().catch(() => null)) as { via?: unknown; to?: unknown; message?: unknown } | null;
  const token = row.shareToken ?? newShareToken();
  const url = shareUrlOf(token);
  // Just the link (to look at their page before sending): nothing goes out.
  if (body?.via === "link") {
    const [updated] = row.shareToken ? [row] : await db.update(salesCalls).set({ shareToken: token }).where(eq(salesCalls.id, row.id)).returning();
    return NextResponse.json({ call: callView(updated) });
  }
  let to = "";
  try {
    if (body?.via === "email") {
      to = (typeof body.to === "string" ? body.to : row.email ?? "").trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) return NextResponse.json({ error: "Add their email address first." }, { status: 400 });
      if (!row.shareToken) await db.update(salesCalls).set({ shareToken: token }).where(eq(salesCalls.id, row.id));
      await sendAnalysisEmail(to, row.analysis ?? null, row.name, row.firm, url, row.analysis ? (row.voiceNote?.seconds ?? null) : null);
    } else if (body?.via === "sms") {
      if (!row.ghlContactId) return NextResponse.json({ error: "Texts go through GHL: this prospect needs a GHL contact (pick them from the Pipeline)." }, { status: 400 });
      const message = (typeof body.message === "string" && body.message.trim() ? body.message.trim() : analysisText(row.name, url, Boolean(row.analysis), row.voiceNote?.seconds ?? null)).slice(0, 1200);
      if (!message.includes(url)) return NextResponse.json({ error: "Keep the link to their analysis in the text." }, { status: 400 });
      if (!row.shareToken) await db.update(salesCalls).set({ shareToken: token }).where(eq(salesCalls.id, row.id));
      await sendAnalysisText(row.ghlContactId, message);
      to = row.phone ?? "their GHL contact";
    } else {
      return NextResponse.json({ error: "Send by email or text." }, { status: 400 });
    }
  } catch (err) {
    console.error("[sales-calls] send failed:", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: `Couldn't send it: ${err instanceof Error ? err.message.slice(0, 200) : "try again"}` }, { status: 502 });
  }
  const [updated] = await db
    .update(salesCalls)
    .set({ shareToken: token, sent: [...(row.sent ?? []), { via: body.via, to, at: new Date().toISOString() }], updatedAt: new Date() })
    .where(eq(salesCalls.id, row.id))
    .returning();
  return NextResponse.json({ call: callView(updated) });
}
