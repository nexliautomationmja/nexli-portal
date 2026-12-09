import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { currentPartner } from "@/lib/partners/auth";
import { PARTNER_TERMS_VERSION } from "@/lib/partners/shared";
import { partners } from "@/lib/partners/tables";
import { getClientIp } from "@/lib/rate-limit";

/** POST { name } → the signed-in partner accepts today's partner terms (name typed as their signature, time and IP kept). */
export async function POST(req: NextRequest) {
  const partner = await currentPartner();
  if (!partner) return NextResponse.json({ error: "Your session ended. Sign in again." }, { status: 401 });
  const body = (await req.json().catch(() => null)) as { name?: unknown; agree?: unknown } | null;
  const name = typeof body?.name === "string" ? body.name.trim().slice(0, 120) : "";
  if (body?.agree !== true) return NextResponse.json({ error: "Tick the box to agree to the terms." }, { status: 400 });
  if (name.length < 2) return NextResponse.json({ error: "Type your full name to sign." }, { status: 400 });
  await db
    .update(partners)
    .set({ termsVersion: PARTNER_TERMS_VERSION, termsAcceptedAt: new Date(), termsIp: getClientIp(req).slice(0, 64), termsName: name, updatedAt: new Date() })
    .where(eq(partners.id, partner.id));
  return NextResponse.json({ ok: true });
}
