import type { Metadata } from "next";
import { YoutubeHome } from "@/components/youtube-studio/home";

export const metadata: Metadata = { title: "YouTube Studio | Nexli Portal" };

export default function YoutubeStudioPage() {
  return <YoutubeHome />;
}
