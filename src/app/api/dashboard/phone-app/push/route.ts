import { NextRequest, NextResponse } from "next/server";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { requirePhoneOwner } from "@/lib/phone-app/access";
import { ensurePhoneAppTables, rowsOf } from "@/lib/phone-app/tables";
import { mutedKinds, setMutedKinds, vapidKeys } from "@/lib/phone-app/push";
import { isPushKind } from "@/lib/phone-app/shared";

/** Only the browsers' own push services (Apple, Google, Mozilla, Microsoft): the server sends to this address. */
function pushServiceUrl(endpoint: string): boolean {
  try {
    const u = new URL(endpoint);
    const h = u.hostname;
    return (
      u.protocol === "https:" &&
      (h === "web.push.apple.com" || h.endsWith(".push.apple.com") || h === "fcm.googleapis.com" || h.endsWith(".push.services.mozilla.com") || h === "updates.push.services.mozilla.com" || h.endsWith(".notify.windows.com"))
    );
  } catch {
    return false;
  }
}

/** GET ?endpoint=… → the public key, whether this device is on, the devices and the muted kinds. */
export async function GET(req: NextRequest) {
  const access = await requirePhoneOwner();
  if (!access.ok) return access.response;
  await ensurePhoneAppTables();
  const endpoint = req.nextUrl.searchParams.get("endpoint");
  const devices = rowsOf<{ endpoint: string; device: string | null; created_at: string; last_sent_at: string | null }>(
    await db.execute(sql`SELECT endpoint, device, created_at, last_sent_at FROM app_push_subscriptions WHERE user_id = ${access.userId} ORDER BY created_at`)
  );
  return NextResponse.json({
    publicKey: (await vapidKeys()).publicKey,
    thisDevice: Boolean(endpoint && devices.some((d) => d.endpoint === endpoint)),
    devices: devices.map((d) => ({ device: d.device ?? "A device", since: d.created_at, lastSent: d.last_sent_at })),
    muted: await mutedKinds(access.userId),
  });
}

/** POST { subscription, device } → this device gets notifications. */
export async function POST(req: NextRequest) {
  const access = await requirePhoneOwner();
  if (!access.ok) return access.response;
  const body = (await req.json().catch(() => null)) as { subscription?: { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } }; device?: unknown } | null;
  const sub = body?.subscription;
  const endpoint = typeof sub?.endpoint === "string" ? sub.endpoint : "";
  const p256dh = typeof sub?.keys?.p256dh === "string" ? sub.keys.p256dh : "";
  const authKey = typeof sub?.keys?.auth === "string" ? sub.keys.auth : "";
  if (!pushServiceUrl(endpoint) || endpoint.length > 1000 || !p256dh || !authKey) return NextResponse.json({ error: "That isn't a push subscription." }, { status: 400 });
  const device = typeof body?.device === "string" ? body.device.slice(0, 60) : null;
  await ensurePhoneAppTables();
  await db.execute(sql`
    INSERT INTO app_push_subscriptions (user_id, endpoint, p256dh, auth, device)
    VALUES (${access.userId}, ${endpoint}, ${p256dh}, ${authKey}, ${device})
    ON CONFLICT (endpoint) DO UPDATE SET user_id = EXCLUDED.user_id, p256dh = EXCLUDED.p256dh, auth = EXCLUDED.auth, device = EXCLUDED.device, failures = 0`);
  return NextResponse.json({ ok: true });
}

/** PATCH { muted: kind[] } → which kinds stay quiet. */
export async function PATCH(req: NextRequest) {
  const access = await requirePhoneOwner();
  if (!access.ok) return access.response;
  const body = (await req.json().catch(() => null)) as { muted?: unknown } | null;
  if (!Array.isArray(body?.muted)) return NextResponse.json({ error: "Send the muted list." }, { status: 400 });
  const muted = [...new Set(body.muted.filter(isPushKind))];
  await setMutedKinds(access.userId, muted);
  return NextResponse.json({ muted });
}

/** DELETE { endpoint } → this device stops getting them. */
export async function DELETE(req: NextRequest) {
  const access = await requirePhoneOwner();
  if (!access.ok) return access.response;
  const body = (await req.json().catch(() => null)) as { endpoint?: unknown } | null;
  if (typeof body?.endpoint !== "string") return NextResponse.json({ error: "Which device?" }, { status: 400 });
  await ensurePhoneAppTables();
  await db.execute(sql`DELETE FROM app_push_subscriptions WHERE endpoint = ${body.endpoint} AND user_id = ${access.userId}`);
  return NextResponse.json({ ok: true });
}
