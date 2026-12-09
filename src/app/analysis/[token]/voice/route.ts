import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { ensureSalesCallTables, salesCalls } from "@/lib/sales-calls/service";
import { voiceNoteUrl } from "@/lib/sales-calls/voice-note";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ token: string }> };

/** Daniela's voice note on a prospect's link: a fresh signed link to the mp3 each time (public by the link, like the page). */
export async function GET(_req: NextRequest, { params }: Ctx) {
  const { token } = await params;
  const missing = () => new NextResponse("Not found", { status: 404 });
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(token)) return missing();
  await ensureSalesCallTables();
  const [row] = await db.select({ voiceNote: salesCalls.voiceNote, analysis: salesCalls.analysis }).from(salesCalls).where(eq(salesCalls.shareToken, token)).limit(1);
  if (!row?.voiceNote || !row.analysis) return missing();
  const url = await voiceNoteUrl(row.voiceNote);
  if (!url) return missing();
  return NextResponse.redirect(url, { status: 302, headers: { "Cache-Control": "no-store" } });
}
