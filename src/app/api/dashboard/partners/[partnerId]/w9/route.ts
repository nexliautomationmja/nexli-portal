import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { requirePartnersAdmin, w9Url } from "@/lib/partners/service";
import { partners } from "@/lib/partners/tables";

/** GET → the partner's W-9 (a 10-minute signed link). */
export async function GET(_req: Request, { params }: { params: Promise<{ partnerId: string }> }) {
  const access = await requirePartnersAdmin();
  if (!access.ok) return access.response;
  const { partnerId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(partnerId)) return NextResponse.json({ error: "Partner not found." }, { status: 404 });
  const [p] = await db.select({ path: partners.w9Path }).from(partners).where(and(eq(partners.id, partnerId), eq(partners.ownerId, access.ownerId))).limit(1);
  if (!p?.path) return NextResponse.json({ error: "No W-9 uploaded yet." }, { status: 404 });
  const url = await w9Url(p.path);
  if (!url) return NextResponse.json({ error: "Couldn't open the W-9." }, { status: 500 });
  return NextResponse.redirect(url, 302);
}
