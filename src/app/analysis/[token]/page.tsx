import type { Metadata } from "next";
import { BottleneckDocument } from "@/components/sales-calls/bottleneck-document";
import { NotesDocument } from "@/components/sales-calls/notes-document";
import { callByToken } from "./load";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Your Bottleneck Analysis | Nexli",
  robots: { index: false, follow: false },
};

type Props = { params: Promise<{ token: string }>; searchParams: Promise<{ view?: string | string[] }> };

/**
 * A prospect's link (Dec 8 2026): their Bottleneck Analysis as a Nexli
 * document when Marcel wrote one, else their call notes. Public by its link.
 * With Daniela's voice note it opens on her version (?view=read for the
 * written one).
 */
export default async function AnalysisPage({ params, searchParams }: Props) {
  const { token } = await params;
  const { view: asked } = await searchParams;
  const row = await callByToken(token);
  const date = row.createdAt.toISOString();
  if (row.analysis) {
    // Daniela's voice note (Dec 8 2026): the page opens on her version; ?view=read is the written one.
    const note = row.voiceNote;
    const voice = note ? { src: `/analysis/${token}/voice?v=${encodeURIComponent(note.madeAt)}`, seconds: note.seconds, cues: note.cues } : null;
    const view = voice && asked !== "read" ? "listen" : "read";
    return (
      <BottleneckDocument
        name={row.name}
        firm={row.firm}
        date={date}
        analysis={row.analysis}
        notesHref={`/analysis/${token}/notes`}
        voice={voice}
        view={view}
        viewHref={voice ? { listen: `/analysis/${token}?view=listen`, read: `/analysis/${token}?view=read` } : null}
      />
    );
  }
  return <NotesDocument name={row.name} firm={row.firm} date={date} notes={row.notes ?? {}} application={row.application ?? null} />;
}
