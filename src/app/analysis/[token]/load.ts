import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { ensureSalesCallTables, salesCalls } from "@/lib/sales-calls/service";

/** The call behind a prospect's link, or a 404. */
export async function callByToken(token: string) {
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(token)) notFound();
  await ensureSalesCallTables();
  const [row] = await db.select().from(salesCalls).where(eq(salesCalls.shareToken, token)).limit(1);
  if (!row) notFound();
  return row;
}
