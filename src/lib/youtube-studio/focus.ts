import { eq } from "drizzle-orm";
import { db } from "@/db";
import { TRAINING_RULES, YOUTUBE_RULES } from "@/lib/creative-studio/rules.generated";
import { AUDIENCE } from "@/lib/creative-studio/offer-facts";
import { TRAINING_AUDIENCE, VSL_QUALIFIER, type VslAudience } from "@/lib/creative-studio/vsl-shared";
import { youtubeVideos } from "@/lib/youtube-studio/tables";
import { chapterSize, type YoutubeOutline } from "@/lib/youtube-studio/shared";

/**
 * What the script writer gets for a YouTube chapter (Nov 29 2026), appended
 * to the framework like recreate-focus.ts: the YouTube rules, the whole
 * video's outline, and this chapter's place, beats and size.
 */

type VideoLite = { title: string; presenter: { name: string } | null; outline: YoutubeOutline | null; kind?: "youtube" | "training"; vslAudience?: VslAudience | null };

/** A free training (a VSL made the YouTube way), not a YouTube video. */
const isTraining = (v: Pick<VideoLite, "kind">) => v.kind === "training";

/** The writer's addendum for chapter `index` (0-based) of the video. */
export function youtubeAddendum(video: VideoLite, index: number): string {
  const outline = video.outline;
  const training = isTraining(video);
  if (!outline) return training ? TRAINING_RULES : YOUTUBE_RULES;
  const n = outline.chapters.length;
  const ch = outline.chapters[Math.max(0, Math.min(index, n - 1))];
  const size = chapterSize(ch.minutes);
  const prev = index > 0 ? outline.chapters[index - 1] : null;
  const next = index < n - 1 ? outline.chapters[index + 1] : null;
  const list = outline.chapters.map((c, i) => `${i + 1}. ${c.title} (${c.minutes} min): ${c.summary}`).join("\n");
  const audience = video.vslAudience ?? "better_clients";
  const who = training
    ? `## This training
Title: "${video.title}". ${TRAINING_AUDIENCE[audience]} The qualifier, word for word where it's said: "${VSL_QUALIFIER[audience]}" Presented by ${video.presenter?.name || "Daniela"}, an AI avatar, to camera.`
    : `## This video
Title: "${video.title}". For owners of C-P-A firms doing ${AUDIENCE.spoken}. Presented by ${video.presenter?.name || "Daniela"}, to camera.`;
  return `${training ? TRAINING_RULES : YOUTUBE_RULES}

${who}
${outline.hook ? `The first 30 seconds (chapter 1's hook): ${outline.hook}\n` : ""}Chapters:
${list}

## This chapter: ${index + 1} of ${n}, "${ch.title}"
About ${ch.minutes} minutes after editing: about ${size.words} words, ${size.clips[0]}–${size.clips[1]} clips. Write to that size; tighter beats padded.
${ch.summary}
Beats, in order:
${ch.beats.map((b) => `- ${b}`).join("\n")}
${prev ? `Previous chapter: "${prev.title}": ${prev.summary}` : "This is the first chapter: it opens the video."}
${next ? `Next chapter: "${next.title}": ${next.summary}` : "This is the last chapter: it closes the video."}`;
}

/** The addendum for a chapter project, read from its video (null when the video or its outline is gone). */
export async function youtubeFocus(videoId: string, index: number): Promise<string | null> {
  const [video] = await db
    .select({ title: youtubeVideos.title, presenter: youtubeVideos.presenter, outline: youtubeVideos.outline, kind: youtubeVideos.kind, vslAudience: youtubeVideos.vslAudience })
    .from(youtubeVideos)
    .where(eq(youtubeVideos.id, videoId))
    .limit(1);
  if (!video?.outline) return null;
  return youtubeAddendum(video, index);
}

/** A chapter's brief (what its Creative Studio page shows as the direction). */
export function chapterDirection(video: VideoLite, index: number): string {
  const ch = video.outline?.chapters[index];
  const what = isTraining(video) ? "free training" : "YouTube video";
  if (!ch) return `Chapter ${index + 1} of the ${what} "${video.title}".`;
  const n = video.outline!.chapters.length;
  return [
    `Chapter ${index + 1} of ${n} of the ${what} "${video.title}": ${ch.title} (about ${ch.minutes} min).`,
    ch.summary,
    ch.beats.length ? `Beats:\n${ch.beats.map((b) => `- ${b}`).join("\n")}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}
