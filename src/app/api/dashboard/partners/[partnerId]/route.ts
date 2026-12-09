import { NextRequest, NextResponse } from "next/server";
import { invitePartner, requirePartnersAdmin, updatePartner } from "@/lib/partners/service";

/** PATCH { name?, email?, phone?, company?, code?, notes?, status?, invite? } → change a partner; invite: true (re)sends their link + a week-long sign-in. */
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ partnerId: string }> }) {
  const access = await requirePartnersAdmin();
  if (!access.ok) return access.response;
  const { partnerId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(partnerId)) return NextResponse.json({ error: "Partner not found." }, { status: 404 });
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const { invite, ...fields } = body;
  const r = await updatePartner(access.ownerId, partnerId, fields);
  if ("error" in r) return NextResponse.json({ error: r.error }, { status: 400 });
  if (invite === true) {
    if (r.partner.status !== "active") return NextResponse.json({ error: "Resume the partner before sending an invite." }, { status: 400 });
    try {
      await invitePartner(r.partner);
    } catch (err) {
      console.error("[partners] invite failed:", err);
      return NextResponse.json({ error: "The invite email didn't send. Try again in a minute." }, { status: 502 });
    }
  }
  return NextResponse.json({ ok: true });
}
