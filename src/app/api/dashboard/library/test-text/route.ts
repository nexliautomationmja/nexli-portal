import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { sendTestText } from "@/lib/library/alerts";

export const dynamic = "force-dynamic";

/** Pipeline → "Library texts" → "Send me a test text": one real text to the Nexli Alerts contact (admin only, one a minute). */
export async function POST() {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (session.user.role !== "admin" || session.user.memberId) return NextResponse.json({ error: "Not available" }, { status: 403 });
  try {
    const r = await sendTestText();
    return NextResponse.json(r, { status: r.ok ? 200 : 400 });
  } catch (err) {
    console.error("[library-alerts] test text crashed:", err);
    return NextResponse.json({ ok: false, error: "Couldn't send the test text." }, { status: 500 });
  }
}
