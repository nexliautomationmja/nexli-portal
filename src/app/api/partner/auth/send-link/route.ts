import { NextRequest, NextResponse } from "next/server";
import { emailSignInLink } from "@/lib/partners/service";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";

/** POST { email } → a sign-in link by email, if it's an active partner's. Always answers the same way. */
export async function POST(req: NextRequest) {
  const ip = getClientIp(req);
  if (!checkRateLimit(`partner-link:ip:${ip}`, 8, 15 * 60 * 1000).allowed) {
    return NextResponse.json({ error: "Too many tries. Wait a few minutes and try again." }, { status: 429 });
  }
  const body = (await req.json().catch(() => null)) as { email?: unknown } | null;
  const email = typeof body?.email === "string" ? body.email.trim().toLowerCase().slice(0, 200) : "";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return NextResponse.json({ error: "Enter the email Nexli has for you." }, { status: 400 });
  if (!checkRateLimit(`partner-link:email:${email}`, 4, 15 * 60 * 1000).allowed) {
    return NextResponse.json({ ok: true });
  }
  try {
    await emailSignInLink(email);
  } catch (err) {
    console.error("[partners] sign-in email failed:", err);
  }
  return NextResponse.json({ ok: true });
}
