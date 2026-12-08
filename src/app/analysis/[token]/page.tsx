import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { ensureSalesCallTables, salesCalls } from "@/lib/sales-calls/service";
import { AnalysisDocument } from "@/components/sales-calls/analysis-document";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Your call notes | Nexli",
  robots: { index: false, follow: false },
};

type Props = { params: Promise<{ token: string }> };

/**
 * A prospect's call notes (Dec 8 2026): the Nexli document with Marcel's
 * handwritten notes from their sales call, and their Bottleneck Analysis when
 * he wrote one. Public by its link.
 */
export default async function AnalysisPage({ params }: Props) {
  const { token } = await params;
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(token)) notFound();
  await ensureSalesCallTables();
  const [row] = await db.select().from(salesCalls).where(and(eq(salesCalls.shareToken, token))).limit(1);
  if (!row) notFound();
  return (
    <AnalysisDocument
      name={row.name}
      firm={row.firm}
      date={row.createdAt.toISOString()}
      notes={row.notes ?? {}}
      application={row.application ?? null}
      analysis={row.analysis ?? null}
    />
  );
}
