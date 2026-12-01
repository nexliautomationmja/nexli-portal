import type { Metadata } from "next";
import { OwnVideos } from "@/components/creative-studio/own-videos";
import { studioForPage, studioProps } from "../studio";

export const metadata: Metadata = { title: "Remotion | Creative Studio | Nexli Portal" };

export default async function StudioRemotionPage({ params }: { params: Promise<{ studio: string }> }) {
  const studio = await studioForPage(params);
  return <OwnVideos studio={studioProps(studio)} />;
}
