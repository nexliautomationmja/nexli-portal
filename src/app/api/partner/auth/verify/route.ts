import { NextRequest, NextResponse } from "next/server";
import { PARTNER_SESSION_COOKIE, createPartnerSession, redeemSignIn } from "@/lib/partners/auth";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";

/** GET ?token= → the partner's session cookie, then their page. */
export async function GET(req: NextRequest) {
  const ip = getClientIp(req);
  if (!checkRateLimit(`partner-verify:ip:${ip}`, 20, 15 * 60 * 1000).allowed) {
    return NextResponse.redirect(new URL("/partner?error=busy", req.url));
  }
  const token = req.nextUrl.searchParams.get("token") ?? "";
  const partnerId = token ? await redeemSignIn(token) : null;
  if (!partnerId) return NextResponse.redirect(new URL("/partner?error=expired", req.url));
  const session = await createPartnerSession(partnerId);
  const res = NextResponse.redirect(new URL("/partner", req.url));
  res.cookies.set(PARTNER_SESSION_COOKIE, session.token, { httpOnly: true, secure: true, sameSite: "lax", maxAge: session.maxAge, path: "/" });
  return res;
}
