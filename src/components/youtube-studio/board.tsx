"use client";

import type { YoutubeVideoView } from "@/lib/youtube-studio/view";

/**
 * The chapters of a YouTube video, made and run like a Creative Studio batch.
 * Phase 2 shows what comes next; Phase 3 makes the chapters.
 */
export function ChapterBoard({ video }: { video: YoutubeVideoView; onVideo: (v: YoutubeVideoView) => void; onError: (m: string) => void }) {
  if (video.chapters.length > 0) return null;
  return (
    <section className="rounded-3xl border border-dashed border-white/15 bg-white/[0.02] p-4 text-sm text-neutral-400 sm:p-5">
      <p className="font-bold text-white">Next: the chapters</p>
      <p className="mt-1 text-xs leading-relaxed">
        Each of the {video.outline?.chapters.length ?? 0} chapters becomes its own video: Claude writes its script with the YouTube rules, you approve them all at once, Kling makes the clips, and each chapter is
        cut and edited like your VSLs before they&apos;re joined. Making the chapters arrives in the next update.
      </p>
    </section>
  );
}
