import { NextRequest, NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { cleanCode, landingUrl } from "@/lib/partners/shared";
import { ensurePartnerTables, partnerClicks, partners } from "@/lib/partners/tables";

export const dynamic = "force-dynamic";

/** Link previews and crawlers fetch the link without a person behind it: don't count them. */
const NOT_A_PERSON = /bot|crawl|spider|slurp|facebookexternalhit|meta-externalagent|slack|twitter|linkedin|whatsapp|telegram|discord|skype|preview|embed|curl|wget|python|node-fetch|axios|headless/i;

/**
 * A partner's short link (Dec 9 2026): portal.nexli.net/p/<code> counts the
 * click and lands on nexli.net with the partner's code (?ref= and partner
 * UTMs, which the site saves on the lead). An unknown or paused code still
 * lands on nexli.net, just without credit.
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ code: string }> }) {
  const { code: raw } = await params;
  const code = cleanCode(decodeURIComponent(raw));
  if (!code) return NextResponse.redirect("https://www.nexli.net/", 302);
  try {
    await ensurePartnerTables();
    const [p] = await db
      .select({ id: partners.id })
      .from(partners)
      .where(and(eq(partners.code, code), eq(partners.status, "active")))
      .limit(1);
    if (!p) return NextResponse.redirect("https://www.nexli.net/", 302);
    if (!NOT_A_PERSON.test(req.headers.get("user-agent") ?? "")) {
      await db.insert(partnerClicks).values({ partnerId: p.id });
    }
  } catch (err) {
    // Never strand a visitor: land them on the site even if counting failed.
    console.error("[partners] click failed:", err);
  }
  const res = NextResponse.redirect(landingUrl(code), 302);
  res.headers.set("Cache-Control", "no-store");
  return res;
}
