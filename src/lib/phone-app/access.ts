import { NextResponse } from "next/server";
import { auth } from "@/auth";

/**
 * The phone app's settings are Marcel's alone (Dec 1 2026: "a personal app
 * only I can use"): the admin workspace owner, never a team member or a firm.
 */
export async function requirePhoneOwner(): Promise<
  { ok: true; userId: string; email: string; name: string | null } | { ok: false; response: NextResponse }
> {
  const session = await auth();
  const u = session?.user;
  if (!u?.id) return { ok: false, response: NextResponse.json({ error: "Sign in first." }, { status: 401 }) };
  if (u.role !== "admin" || u.memberId) return { ok: false, response: NextResponse.json({ error: "Only the Nexli admin can set up the phone app." }, { status: 403 }) };
  return { ok: true, userId: u.id, email: u.email, name: u.name ?? null };
}
