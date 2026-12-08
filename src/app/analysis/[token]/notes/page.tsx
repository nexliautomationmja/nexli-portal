import type { Metadata } from "next";
import { NotesDocument } from "@/components/sales-calls/notes-document";
import { callByToken } from "../load";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Your call notes | Nexli",
  robots: { index: false, follow: false },
};

type Props = { params: Promise<{ token: string }> };

/** A prospect's call notes as a Nexli document, Marcel's handwriting as he wrote it (Dec 8 2026). */
export default async function CallNotesPage({ params }: Props) {
  const { token } = await params;
  const row = await callByToken(token);
  return (
    <NotesDocument
      name={row.name}
      firm={row.firm}
      date={row.createdAt.toISOString()}
      notes={row.notes ?? {}}
      application={row.application ?? null}
      analysisHref={row.analysis ? `/analysis/${token}` : null}
    />
  );
}
