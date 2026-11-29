import type { Metadata } from "next";
import { StudioThread } from "@/components/creative-studio/thread";

export const metadata: Metadata = { title: "YouTube Studio | Nexli Portal" };

/** A YouTube video's chapter: the same Creative Studio page, under YouTube Studio (so its sidebar item stays lit). */
export default async function YoutubeChapterPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  return <StudioThread projectId={projectId} />;
}
