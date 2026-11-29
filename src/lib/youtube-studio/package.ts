import { askClaude } from "@/lib/creative-studio/script";
import { AUDIENCE } from "@/lib/creative-studio/offer-facts";
import { fmtTimestamp } from "@/lib/youtube-studio/shared";
import type { YoutubeVideo } from "@/lib/youtube-studio/access";
import type { ChapterMaterial } from "@/lib/youtube-studio/package-data";

/**
 * What goes up with the video on YouTube (Nov 29 2026): title options, the
 * description (its first lines carry the hook; chapter timestamps YouTube
 * turns into chapters; the booking link; stock credits), tags and hashtags.
 * Claude writes the words; code builds the description so the timestamps are
 * exact and follow YouTube's rules (start at 0:00, at least 3, each ≥ 10 s).
 */

export interface YoutubePackage {
  titles: string[];
  title: string;
  intro: string;
  chapterLabels: string[];
  tags: string[];
  hashtags: string[];
  bookingUrl: string;
  /** The assembled description (editable after). */
  description: string;
  /** The timestamps come from the joined video (false = estimated from the cuts; join first for exact ones). */
  final: boolean;
  at: string;
}

const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["titles", "intro", "chapterLabels", "tags", "hashtags"],
  properties: {
    titles: { type: "array", items: { type: "string" } },
    intro: { type: "string" },
    chapterLabels: { type: "array", items: { type: "string" } },
    tags: { type: "array", items: { type: "string" } },
    hashtags: { type: "array", items: { type: "string" } },
  },
} as const;

const SYSTEM = `You write the YouTube upload details for a long-form video on Nexli's channel, for owners of C-P-A firms doing ${AUDIENCE.written} (write "CPA" in all of it: this is written text).
- titles: 5–8, at most 70 characters, specific and true to the video, curiosity without clickbait, no all caps, no guarantees.
- intro: 2–4 short sentences for the top of the description. The first ~150 characters are what shows before "more": lead with the hook and the payoff. No hashtags, no links, no emojis.
- chapterLabels: one per chapter, in order, at most 40 characters, plain and scannable (they become YouTube chapters).
- tags: 15–25 search phrases firm owners would type (e.g. "cpa firm growth", "tax planning clients"), lower case, no hashtags, no brand names but Nexli.
- hashtags: exactly 3, starting with #, no spaces.
No promises of results, no invented numbers: only what the script says.`;

export async function writePackage(video: YoutubeVideo, mats: ChapterMaterial[], starts: number[], final: boolean, bookingUrl: string): Promise<YoutubePackage> {
  const chapters = mats
    .map((m, i) => `Chapter ${i + 1} at ${fmtTimestamp(starts[i] ?? 0)}: ${m.title}\n  ${m.lines.slice(0, 8).join(" ").slice(0, 900)}`)
    .join("\n");
  const raw = (await askClaude({
    system: SYSTEM,
    content: [
      {
        type: "text",
        text: [`Working title: ${video.title}`, video.topic ? `Topic: ${video.topic}` : "", video.outline?.hook ? `Hook: ${video.outline.hook}` : "", "", "Chapters (with the start of each script):", chapters]
          .filter(Boolean)
          .join("\n"),
      },
    ],
    schema: SCHEMA,
    maxTokens: 6000,
    effort: "medium",
    refusal: "Claude declined to write the YouTube details.",
    tooLong: "The YouTube details came back too long. Try again.",
    unreadable: "The YouTube details came back unreadable. Try again.",
  })) as { titles?: string[]; intro?: string; chapterLabels?: string[]; tags?: string[]; hashtags?: string[] };

  const titles = (raw.titles ?? []).map((t) => t.trim().slice(0, 100)).filter(Boolean).slice(0, 8);
  const labels = mats.map((m, i) => (raw.chapterLabels?.[i] ?? m.title).trim().slice(0, 40) || m.title);
  const pkg: Omit<YoutubePackage, "description"> = {
    titles,
    title: titles[0] ?? video.title,
    intro: (raw.intro ?? "").trim().slice(0, 1200),
    chapterLabels: labels,
    tags: fitTags(raw.tags ?? []),
    hashtags: (raw.hashtags ?? []).map((h) => `#${h.replace(/^#+/, "").replace(/\s+/g, "")}`).filter((h) => h.length > 1).slice(0, 3),
    bookingUrl,
    final,
    at: new Date().toISOString(),
  };
  return { ...pkg, description: assembleDescription(pkg, mats, starts) };
}

/** Tags joined stay within YouTube's 500 characters. */
export function fitTags(tags: string[]): string[] {
  const out: string[] = [];
  let len = 0;
  for (const t of tags.map((x) => x.trim().toLowerCase().replace(/^#/, "")).filter(Boolean)) {
    if (out.includes(t)) continue;
    if (len + t.length + (out.length ? 1 : 0) > 500) break;
    out.push(t);
    len += t.length + (out.length > 1 ? 1 : 0);
  }
  return out;
}

/** YouTube's chapter rules: starts at 0:00, at least 3, each at least 10 seconds, in order. Chapters too short merge into the one before. */
export function chapterLines(labels: string[], starts: number[], totalS: number): string[] {
  const rows: { at: number; label: string }[] = [];
  starts.forEach((s, i) => {
    const at = i === 0 ? 0 : Math.floor(s);
    const prev = rows[rows.length - 1];
    if (prev && at - prev.at < 10) return;
    rows.push({ at, label: labels[i] ?? `Chapter ${i + 1}` });
  });
  if (rows.length && totalS - rows[rows.length - 1].at < 10 && rows.length > 1) rows.pop();
  return rows.length >= 3 ? rows.map((r) => `${fmtTimestamp(r.at)} ${r.label}`) : [];
}

export function assembleDescription(pkg: Omit<YoutubePackage, "description">, mats: ChapterMaterial[], starts: number[]): string {
  const total = (starts[starts.length - 1] ?? 0) + (mats[mats.length - 1]?.plateS ?? 0);
  const chapters = chapterLines(pkg.chapterLabels, starts, total);
  const authors = [...new Set(mats.flatMap((m) => m.broll.map((b) => b.credit.replace(/^Video by /, "").replace(/ on Pexels$/, "")).filter(Boolean)))];
  return [
    pkg.intro,
    pkg.bookingUrl ? `Book a call: ${pkg.bookingUrl}` : "Book a call: (add your booking link)",
    chapters.length ? `Chapters\n${chapters.join("\n")}` : "",
    authors.length ? `Stock footage from Pexels (videos by ${authors.slice(0, 12).join(", ")}${authors.length > 12 ? " and others" : ""}).` : "",
    pkg.hashtags.join(" "),
  ]
    .filter(Boolean)
    .join("\n\n");
}
