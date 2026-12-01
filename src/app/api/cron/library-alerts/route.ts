import { NextRequest, NextResponse } from "next/server";
import { runLibraryAlerts } from "@/lib/library/alerts";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Every 5 minutes: texts Marcel about leads' educational-library activity
 * (lib/library/alerts.ts). Does nothing until LIBRARY_ALERT_CONTACT_ID or
 * LIBRARY_ALERTS_DRY_RUN=1 is set.
 */
export async function GET(req: NextRequest) {
  if (req.headers.get("authorization") !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  try {
    return NextResponse.json(await runLibraryAlerts());
  } catch (err) {
    console.error("[library-alerts] run failed:", err);
    return NextResponse.json({ error: err instanceof Error ? err.message.slice(0, 300) : "Run failed" }, { status: 500 });
  }
}
