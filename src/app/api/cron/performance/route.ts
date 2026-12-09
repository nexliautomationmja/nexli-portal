import { NextRequest, NextResponse } from "next/server";
import { prepareStatements } from "@/lib/performance/service";
import { getNexliAdminId } from "@/lib/foundation-project";
import { syncAll } from "@/lib/partners/service";

// Reads each client's CRM and Meta: give it room.
export const maxDuration = 300;

// Daily (vercel.json → 11:00 UTC). Performance Pay on the Nov 19 2026
// pricing: for every client on it, refresh its ad leads, open a draft
// statement for each billing month that has ended, and tell Marcel when a
// month has money collected from ad-sourced clients to review. It never
// invoices anyone: he presses Send on the client's Client Tracker page.
export async function GET(req: NextRequest) {
  if (req.headers.get("authorization") !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const result = await prepareStatements(new Date());
  // Partner Program (Dec 9 2026): credit new partner leads and open any payouts
  // a client payment earned that the paid-invoice hook missed. Never fails the cron.
  let partners = "skipped";
  try {
    const adminId = await getNexliAdminId();
    if (adminId) {
      await syncAll(adminId);
      partners = "synced";
    }
  } catch (err) {
    console.error("[cron/performance] partner sync failed:", err);
    partners = "failed";
  }
  return NextResponse.json({ ok: true, ...result, partners });
}
