import { askClaude } from "@/lib/creative-studio/script";
import { KLING_FRAMEWORK } from "@/lib/creative-studio/rules.generated";
import { AUDIENCE } from "@/lib/creative-studio/offer-facts";
import { cleanOutline, chapterMaxSeconds, estimate, type YoutubeOutline } from "@/lib/youtube-studio/shared";
import type { YoutubeVideo } from "@/lib/youtube-studio/access";

/**
 * The outline of a YouTube video (one Claude call): title options, the hook,
 * the look, and the chapters with their beats and minutes. The chapters then
 * become Creative Studio videos, each written with the YouTube rules.
 */

const ADDENDUM = `
---

# Planning a long-form YouTube video (YouTube Studio)

You plan one YouTube video for Nexli's channel, for owners of C-P-A firms doing ${AUDIENCE.written}. The presenter talks to camera; each chapter you plan becomes its own run of Kling clips, then they're joined into one video.

It is not an ad or a VSL: the ad and VSL structures (§3a, §3b), the 30–50 clip VSL size, the qualifier line and "pick a time below" don't apply. It teaches something a firm owner can use, with concrete numbers, worked examples and steps. The offer appears only near the end, as a soft next step ("the link to book a call is in the description"), using the current offer facts (§9) and the system walkthrough (§8) only there, or where the topic is Nexli itself. Every claim stays inside the standing rules (§1): no guarantees, no invented results, hypotheticals labeled as hypotheticals.

Return:
- titleOptions: 5–8 YouTube titles, 70 characters or fewer, specific and curiosity-driven, true to the video. No guarantees, no all caps.
- hook: what the first 30 seconds say, in plain sentences: the promise, why it matters to a firm owner, what they'll leave with.
- shot: one line describing the presenter's 16:9 setting (a real office or studio a firm owner trusts), simple enough to hold for the whole video.
- notes: one or two sentences on the angle you chose.
- chapters: the number asked for (one more or fewer is fine), adding up to the minutes asked for. Each one:
  - title: 40 characters or fewer, works as a YouTube chapter label;
  - summary: one or two sentences;
  - beats: 3–8, what gets said, in order, concrete (a number, an example, a step);
  - minutes: its length after editing, never over the maximum given.
  Chapter 1 opens on the hook and sets up the promise. Each middle chapter teaches one idea with an example or a worked number and ends on a reason to keep watching. The last chapter recaps three takeaways and ends on the soft next step.`;

const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["titleOptions", "hook", "shot", "notes", "chapters"],
  properties: {
    titleOptions: { type: "array", items: { type: "string" } },
    hook: { type: "string" },
    shot: { type: "string" },
    notes: { type: "string" },
    chapters: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["title", "summary", "beats", "minutes"],
        properties: {
          title: { type: "string" },
          summary: { type: "string" },
          beats: { type: "array", items: { type: "string" } },
          minutes: { type: "number" },
        },
      },
    },
  },
} as const;

/**
 * Write the outline, or revise the current one with `note`. `renderers` is the
 * account's Lambda renderers (chapter length depends on it). Returns the
 * cleaned outline (minutes add up to the target), or throws a plain message.
 */
export async function writeOutline(video: YoutubeVideo, renderers: number, note?: string): Promise<YoutubeOutline> {
  const est = estimate(video.targetMinutes, renderers);
  const maxS = chapterMaxSeconds(renderers);
  const presenter = video.presenter?.name || "Daniela";
  const lines = [
    `Topic and direction: ${video.topic || "(none given: pick the most useful topic for these firm owners)"}`,
    `Length: ${video.targetMinutes} minutes after editing.`,
    `Chapters: ${est.chapters}, about ${est.chapterMinutes} minutes each, never more than ${Math.floor((maxS / 60) * 10) / 10} minutes.`,
    `Presenter: ${presenter}, to camera.${video.broll ? " Stock B-roll will be cut in over the voice, so concrete, visual nouns help." : " One camera setup the whole way, so variety comes from the words: examples, numbers, stories."}`,
  ];
  if (note && video.outline) {
    lines.push("", "The current outline (revise it; keep what the note doesn't touch):", JSON.stringify(video.outline), "", `The change: ${note}`);
  }
  const raw = await askClaude({
    system: `${KLING_FRAMEWORK}\n${ADDENDUM}`,
    content: [{ type: "text", text: lines.join("\n") }],
    schema: SCHEMA,
    maxTokens: 16_000,
    effort: "medium",
    refusal: "Claude declined to plan this video. Try a different topic.",
    tooLong: "The outline came back too long. Try again.",
    unreadable: "The outline came back unreadable. Try again.",
  });
  const outline = cleanOutline(raw, video.targetMinutes, maxS);
  if (!outline || outline.chapters.length < 3) throw new Error("The outline came back without enough chapters. Try again.");
  return outline;
}
