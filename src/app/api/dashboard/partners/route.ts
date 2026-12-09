import { NextRequest, NextResponse } from "next/server";
import { adminOverview, createPartner, invitePartner, requirePartnersAdmin } from "@/lib/partners/service";

/** GET → every partner with their numbers, and every payout (synced first). */
export async function GET() {
  const access = await requirePartnersAdmin();
  if (!access.ok) return access.response;
  return NextResponse.json(await adminOverview(access.ownerId));
}

/** POST { name, email, phone?, company?, code?, notes?, invite? } → a new partner (and their invite email when invite is true). */
export async function POST(req: NextRequest) {
  const access = await requirePartnersAdmin();
  if (!access.ok) return access.response;
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const r = await createPartner(access.ownerId, body);
  if ("error" in r) return NextResponse.json({ error: r.error }, { status: 400 });
  let invited = false;
  let inviteError: string | null = null;
  if (body.invite === true) {
    try {
      await invitePartner(r.partner);
      invited = true;
    } catch (err) {
      console.error("[partners] invite failed:", err);
      inviteError = "The partner was added, but the invite email didn't send. Try Resend invite.";
    }
  }
  return NextResponse.json({ ok: true, id: r.partner.id, invited, inviteError });
}
