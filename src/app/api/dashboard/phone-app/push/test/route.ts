import { NextResponse } from "next/server";
import { requirePhoneOwner } from "@/lib/phone-app/access";
import { sendPush } from "@/lib/phone-app/push";

/** Settings → "Send a test": one notification to every device he turned on. */
export async function POST() {
  const access = await requirePhoneOwner();
  if (!access.ok) return access.response;
  const sent = await sendPush(access.userId, "test", { title: "Nexli is connected", body: "Notifications from your portal will show up here.", url: "/dashboard/settings#phone-app", tag: "test" }, true);
  if (sent === 0) return NextResponse.json({ error: "No device took it. Turn notifications on again on this device." }, { status: 502 });
  return NextResponse.json({ sent });
}
