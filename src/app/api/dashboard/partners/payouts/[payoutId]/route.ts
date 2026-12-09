import { NextRequest, NextResponse } from "next/server";
import { requirePartnersAdmin, setPayoutStatus } from "@/lib/partners/service";

/** POST { action: "paid", paidAt?, note?, notify? } → sent (emails the partner unless notify is false) · { action: "owed" } → undo. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ payoutId: string }> }) {
  const access = await requirePartnersAdmin();
  if (!access.ok) return access.response;
  const { payoutId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(payoutId)) return NextResponse.json({ error: "Payout not found." }, { status: 404 });
  const body = (await req.json().catch(() => ({}))) as { action?: unknown; paidAt?: unknown; note?: unknown; notify?: unknown };
  if (body.action !== "paid" && body.action !== "owed") return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  let paidAt: Date | undefined;
  if (typeof body.paidAt === "string" && body.paidAt) {
    const d = new Date(body.paidAt);
    if (Number.isNaN(d.getTime()) || d.getTime() > Date.now() + 86_400_000) return NextResponse.json({ error: "Pick the date you sent it." }, { status: 400 });
    paidAt = d;
  }
  const r = await setPayoutStatus(access.ownerId, payoutId, body.action, {
    paidAt,
    note: typeof body.note === "string" ? body.note : null,
    notify: body.notify !== false,
  });
  if ("error" in r) return NextResponse.json({ error: r.error }, { status: 400 });
  return NextResponse.json(r);
}
