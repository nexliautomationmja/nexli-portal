import type { Metadata } from "next";
import { YoutubeVideo } from "@/components/youtube-studio/video";

export const metadata: Metadata = { title: "YouTube Studio | Nexli Portal" };

export default async function YoutubeVideoPage({ params }: { params: Promise<{ videoId: string }> }) {
  const { videoId } = await params;
  return <YoutubeVideo videoId={videoId} />;
}
