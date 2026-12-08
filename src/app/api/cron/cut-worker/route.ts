import { after, NextRequest, NextResponse } from "next/server";
import { ensureCreativeStudioTables } from "@/lib/creative-studio/tables";
import { autoStartCuts, kickCutWorkers, runCutWorker } from "@/lib/creative-studio/cut-runner";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const authorized = (req: NextRequest) => Boolean(process.env.CRON_SECRET) && req.headers.get("authorization") === `Bearer ${process.env.CRON_SECRET}`;

/**
 * Every minute (Dec 8 2026): start the cut of any video whose clips all
 * finished while nobody had it open, and send workers for the clips waiting
 * to be cut (cut-runner.ts). Nothing waiting: a few quick queries.
 */
export async function GET(req: NextRequest) {
  if (!authorized(req)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  await ensureCreativeStudioTables();
  const started = await autoStartCuts().catch((err) => {
    console.error("[cron/cut-worker] auto-start failed:", err instanceof Error ? err.message : err);
    return 0;
  });
  const sent = await kickCutWorkers().catch((err) => {
    console.error("[cron/cut-worker] sending workers failed:", err instanceof Error ? err.message : err);
    return 0;
  });
  return NextResponse.json({ started, sent });
}

/**
 * One worker: answers right away and cuts in the background (after()), taking
 * clips until there are none, every cutter is busy, or ~2.5 minutes pass —
 * then sends a fresh worker if there's more to do.
 */
export async function POST(req: NextRequest) {
  if (!authorized(req)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  await ensureCreativeStudioTables();
  after(async () => {
    try {
      const r = await runCutWorker();
      if (r.stopped === "time") await kickCutWorkers(1);
    } catch (err) {
      console.error("[cron/cut-worker] worker failed:", err instanceof Error ? err.message : err);
    }
  });
  return NextResponse.json({ ok: true }, { status: 202 });
}
