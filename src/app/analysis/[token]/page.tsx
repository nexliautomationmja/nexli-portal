import type { Metadata } from "next";
import { BottleneckDocument } from "@/components/sales-calls/bottleneck-document";
import { NotesDocument } from "@/components/sales-calls/notes-document";
import { callByToken } from "./load";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Your Bottleneck Analysis | Nexli",
  robots: { index: false, follow: false },
};

type Props = { params: Promise<{ token: string }> };

/**
 * A prospect's link (Dec 8 2026): their Bottleneck Analysis as a Nexli
 * document when Marcel wrote one, else their call notes. Public by its link.
 */
export default async function AnalysisPage({ params }: Props) {
  const { token } = await params;
  const row = await callByToken(token);
  const date = row.createdAt.toISOString();
  if (row.analysis) return <BottleneckDocument name={row.name} firm={row.firm} date={date} analysis={row.analysis} notesHref={`/analysis/${token}/notes`} />;
  return <NotesDocument name={row.name} firm={row.firm} date={date} notes={row.notes ?? {}} application={row.application ?? null} />;
}
