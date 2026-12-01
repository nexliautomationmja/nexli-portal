import { NextRequest, NextResponse } from "next/server";
import { loginOptions, relyingParty } from "@/lib/phone-app/passkeys";

/**
 * Face ID sign-in, step 1 (public: no session yet). A one-use challenge for
 * the device; the answer goes to NextAuth's "passkey" provider (src/auth.ts).
 */
export async function POST(req: NextRequest) {
  const rp = relyingParty(req);
  if (!rp) return NextResponse.json({ error: "Face ID sign-in works on portal.nexli.net only." }, { status: 400 });
  try {
    return NextResponse.json(await loginOptions(rp), { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    console.error("[passkey] options failed:", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "Face ID sign-in isn't available right now. Use your password." }, { status: 500 });
  }
}
