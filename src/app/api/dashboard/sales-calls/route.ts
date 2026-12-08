import { NextRequest, NextResponse } from "next/server";
import { callView, listCalls, requireSalesAdmin, startCall } from "@/lib/sales-calls/service";

/** GET → the calls' notes, newest first. POST { leadId } or { name } → start (or reopen) a call's notes. */
export async function GET() {
  const access = await requireSalesAdmin();
  if (!access.ok) return access.response;
  return NextResponse.json({ calls: await listCalls(access.ownerId) });
}

export async function POST(req: NextRequest) {
  const access = await requireSalesAdmin();
  if (!access.ok) return access.response;
  const body = (await req.json().catch(() => null)) as { leadId?: unknown; name?: unknown } | null;
  const r = await startCall(access.ownerId, {
    leadId: typeof body?.leadId === "string" ? body.leadId : null,
    name: typeof body?.name === "string" ? body.name : null,
  });
  if ("error" in r) return NextResponse.json({ error: r.error }, { status: 400 });
  return NextResponse.json({ call: callView(r) });
}
