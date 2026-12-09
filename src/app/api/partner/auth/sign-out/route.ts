import { NextResponse } from "next/server";
import { PARTNER_SESSION_COOKIE, endPartnerSession } from "@/lib/partners/auth";

/** POST → ends the partner's session. */
export async function POST() {
  await endPartnerSession();
  const res = NextResponse.json({ ok: true });
  res.cookies.set(PARTNER_SESSION_COOKIE, "", { httpOnly: true, secure: true, sameSite: "lax", maxAge: 0, path: "/" });
  return res;
}
