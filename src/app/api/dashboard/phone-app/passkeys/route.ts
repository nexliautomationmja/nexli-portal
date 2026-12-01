import { NextRequest, NextResponse } from "next/server";
import type { RegistrationResponseJSON } from "@simplewebauthn/server";
import { requirePhoneOwner } from "@/lib/phone-app/access";
import { finishRegistration, passkeysOf, registrationOptions, relyingParty, removePasskey } from "@/lib/phone-app/passkeys";

/** GET → his Face ID sign-ins. */
export async function GET() {
  const access = await requirePhoneOwner();
  if (!access.ok) return access.response;
  const keys = await passkeysOf(access.userId);
  return NextResponse.json({
    passkeys: keys.map((k) => ({ id: k.id, name: k.name ?? "Passkey", site: k.rp_id, synced: Boolean(k.backed_up), created: k.created_at, lastUsed: k.last_used_at })),
  });
}

/** POST { step: "options" } → what the device needs; POST { step: "verify", challengeId, response, name } → saved. */
export async function POST(req: NextRequest) {
  const access = await requirePhoneOwner();
  if (!access.ok) return access.response;
  const rp = relyingParty(req);
  if (!rp) return NextResponse.json({ error: "Face ID sign-in works on portal.nexli.net only." }, { status: 400 });
  const body = (await req.json().catch(() => null)) as { step?: unknown; challengeId?: unknown; response?: unknown; name?: unknown } | null;
  if (body?.step === "options") {
    return NextResponse.json(await registrationOptions({ id: access.userId, email: access.email, name: access.name }, rp));
  }
  if (body?.step === "verify") {
    if (typeof body.challengeId !== "string" || !body.response || typeof body.response !== "object") return NextResponse.json({ error: "Missing the device's answer." }, { status: 400 });
    const name = typeof body.name === "string" && body.name.trim() ? body.name.trim() : "Passkey";
    const r = await finishRegistration(access.userId, body.challengeId, body.response as RegistrationResponseJSON, name);
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: 400 });
    return NextResponse.json({ ok: true });
  }
  return NextResponse.json({ error: "Unknown step." }, { status: 400 });
}

/** DELETE { id } → that Face ID sign-in no longer works. */
export async function DELETE(req: NextRequest) {
  const access = await requirePhoneOwner();
  if (!access.ok) return access.response;
  const body = (await req.json().catch(() => null)) as { id?: unknown } | null;
  if (typeof body?.id !== "string") return NextResponse.json({ error: "Which one?" }, { status: 400 });
  const ok = await removePasskey(access.userId, body.id);
  return ok ? NextResponse.json({ ok: true }) : NextResponse.json({ error: "Not found." }, { status: 404 });
}
