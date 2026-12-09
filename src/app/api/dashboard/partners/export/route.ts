import { NextRequest, NextResponse } from "next/server";
import { requirePartnersAdmin, yearTotalsCsv } from "@/lib/partners/service";

/** GET ?year=2026 → what each partner was paid that year, as a spreadsheet (CSV) for 1099s. */
export async function GET(req: NextRequest) {
  const access = await requirePartnersAdmin();
  if (!access.ok) return access.response;
  const year = Number(req.nextUrl.searchParams.get("year")) || new Date().getUTCFullYear();
  if (year < 2026 || year > 2100) return NextResponse.json({ error: "Pick a year from 2026 on." }, { status: 400 });
  const csv = await yearTotalsCsv(access.ownerId, year);
  return new NextResponse(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="nexli-partner-payouts-${year}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
