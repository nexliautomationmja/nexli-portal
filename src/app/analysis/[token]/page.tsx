import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { ensureSalesCallTables, salesCalls } from "@/lib/sales-calls/service";
import { AnalysisDocument } from "@/components/sales-calls/analysis-document";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Your Bottleneck Analysis | Nexli",
  robots: { index: false, follow: false },
};

type Props = { params: Promise<{ token: string }> };

/**
 * A prospect's Bottleneck Analysis (Dec 8 2026): the notes and plan of action
 * from their sales call, written up and sent by Marcel. Public by its link.
 */
export default async function AnalysisPage({ params }: Props) {
  const { token } = await params;
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(token)) notFound();
  await ensureSalesCallTables();
  const [row] = await db.select().from(salesCalls).where(and(eq(salesCalls.shareToken, token))).limit(1);
  const a = row?.analysis;
  if (!row || !a) notFound();
  return <AnalysisDocument name={row.name} firm={row.firm} date={(row.sent?.[0]?.at ? new Date(row.sent[0].at) : row.updatedAt).toISOString()} analysis={a} />;
}
