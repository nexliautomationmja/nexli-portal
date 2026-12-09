import { NextRequest, NextResponse } from "next/server";
import { requirePartnersAdmin, setLeadPartner } from "@/lib/partners/service";

/** PUT { partnerId: string | null } → who referred this lead, set by hand (admin). */
export async function PUT(req: NextRequest, { params }: { params: Promise<{ leadId: string }> }) {
  const access = await requirePartnersAdmin();
  if (!access.ok) return access.response;
  const { leadId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(leadId)) return NextResponse.json({ error: "Lead not found." }, { status: 404 });
  const body = (await req.json().catch(() => ({}))) as { partnerId?: unknown };
  const partnerId = typeof body.partnerId === "string" && /^[0-9a-f-]{36}$/i.test(body.partnerId) ? body.partnerId : body.partnerId === null ? null : undefined;
  if (partnerId === undefined) return NextResponse.json({ error: "Pick a partner." }, { status: 400 });
  const r = await setLeadPartner(access.ownerId, leadId, partnerId);
  if ("error" in r) return NextResponse.json({ error: r.error }, { status: 400 });
  return NextResponse.json({ ok: true });
}
