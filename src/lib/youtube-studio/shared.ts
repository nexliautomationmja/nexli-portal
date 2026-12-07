import { CREDITS_PER_SECOND } from "@/lib/creative-studio/prompts";

/**
 * YouTube Studio (Nov 29 2026), the parts the browser and the server share.
 * Marcel: "a YouTube-style Creative Studio that allows us to use Kling AI
 * videos … to create a YouTube video. Now it should ask me how long I want
 * the YouTube video, all the way up until 1 hour after cuts."
 *
 * A YouTube video is an outline of chapters; each chapter is an ordinary
 * Creative Studio video (16:9, the VSL pipeline) small enough for every step
 * of it (one script call, the auto-cut join, one Lambda render). The finished
 * chapters are joined into one MP4. No server imports here.
 */

/** Lengths he can pick, in minutes after cuts. */
export const LENGTHS = [5, 10, 15, 20, 30, 45, 60] as const;
export type Length = (typeof LENGTHS)[number];

/** A free training's lengths (Dec 7 2026, Marcel: "20, 25 to 30 minutes … I don't need it to be an hour"). */
export const TRAINING_LENGTHS = [20, 25, 30] as const;

// ── Calibration (starting values; the board measures each chapter's real words) ──

/** Spoken words per minute AFTER the auto-cut (2.4 words/s as written × the cut's 1.2× speed). */
export const WPM_CUT = 173;
/** Words per Kling clip (lines are ≤ 22 words; scripts average about 17). */
export const WORDS_PER_CLIP = 17;
/** Seconds of Kling clips made per second left after the cut (trims + the 1.2× speed). */
export const RAW_PER_CUT = 1.5;
/** One Lambda copy renders about this many seconds safely (1,200 frames at 60 fps; remotion.ts MAX_FRAMES_PER_COPY). */
export const SECONDS_PER_COPY = 20;

/** The words and clips a chapter of `minutes` should come to after editing. */
export function chapterSize(minutes: number): { words: number; clips: [number, number] } {
  const words = Math.round(minutes * WPM_CUT);
  const clips = words / WORDS_PER_CLIP;
  return { words, clips: [Math.max(6, Math.round(clips * 0.9)), Math.max(8, Math.round(clips * 1.1))] };
}

/** Minutes after editing that `words` come to. */
export const minutesOfWords = (words: number) => Math.round((words / WPM_CUT) * 10) / 10;

/** A chapter this far off its target length (either way) is worth fitting. */
export const FIT_OFF = 0.15;

/** The note that fits a chapter's script to its length (sent through the script's own revise). */
export function fitNote(minutes: number, words: number): string {
  const size = chapterSize(minutes);
  const diff = size.words - words;
  const clips = Math.max(1, Math.round(Math.abs(diff) / 17));
  return `Fit this chapter to its length: about ${minutes} minutes after editing, about ${size.words} words in ${size.clips[0]}–${size.clips[1]} clips. It has about ${words} words now, so ${
    diff < 0 ? `cut about ${-diff} words (about ${clips} clips): tighten repeated points and filler, keep every beat, the bridge in and the tease out` : `add about ${diff} words (about ${clips} clips): deepen the beats with a worked number or a concrete example, no filler`
  }. Keep the same frame, presenter and lines that already work.`;
}

/** The longest chapter the account's Lambda limit can render safely, in seconds (2–6 minutes). */
export function chapterMaxSeconds(renderers: number): number {
  return Math.round(Math.min(360, Math.max(120, renderers * SECONDS_PER_COPY * 0.85)));
}

export interface Estimate {
  minutes: number;
  chapters: number;
  /** Minutes per chapter (rounded to a tenth). */
  chapterMinutes: number;
  words: number;
  clips: [number, number];
  /** Kling credits for the clips (plus about 10% for redos). */
  credits: number;
  creditsWithRedos: number;
  /** Hours on Kling, depending on how many it renders at once. */
  klingHours: [number, number];
  /** Storage it takes (clips, pieces, renders), in GB. */
  storageGb: number;
}

/** What a video of `minutes` takes, given the Lambda renderers the account allows. */
export function estimate(minutes: number, renderers: number): Estimate {
  const maxS = chapterMaxSeconds(renderers);
  const chapters = Math.max(3, Math.ceil((minutes * 60) / maxS));
  const words = Math.round(minutes * WPM_CUT);
  const clips = words / WORDS_PER_CLIP;
  const credits = Math.round((minutes * 60 * RAW_PER_CUT * CREDITS_PER_SECOND) / 100) * 100;
  // About 3 minutes per clip on Kling, 4–12 at once.
  const klingMinutes = clips * 3;
  return {
    minutes,
    chapters,
    chapterMinutes: Math.round((minutes / chapters) * 10) / 10,
    words,
    clips: [Math.round(clips * 0.9), Math.round(clips * 1.1)],
    credits,
    creditsWithRedos: Math.round((credits * 1.1) / 100) * 100,
    klingHours: [Math.max(0.5, Math.round((klingMinutes / 12 / 60) * 2) / 2), Math.max(1, Math.round((klingMinutes / 4 / 60) * 2) / 2)],
    storageGb: Math.round(minutes * 0.2 * 10) / 10,
  };
}

// ── The outline ─────────────────────────────────────────

export interface YoutubeChapter {
  title: string;
  /** What this chapter covers, in one or two sentences. */
  summary: string;
  /** Its beats in order (what gets said). */
  beats: string[];
  /** Target length after cuts. */
  minutes: number;
}

export interface YoutubeOutline {
  titleOptions: string[];
  /** The first 30 seconds: the promise, why it matters, what they'll leave with. */
  hook: string;
  /** The look: one line describing the presenter's 16:9 setting, for the frame. */
  shot: string;
  notes: string;
  chapters: YoutubeChapter[];
}

const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

/**
 * An outline made safe and exact: at least 3 chapters, titles ≤ 40
 * characters, 1–8 beats, and minutes that add up to the target (each chapter
 * between 1 minute and `maxS`). Returns null when there's nothing usable.
 */
export function cleanOutline(raw: unknown, targetMinutes: number, maxS: number): YoutubeOutline | null {
  const o = (raw ?? {}) as Record<string, unknown>;
  const list = Array.isArray(o.chapters) ? o.chapters : [];
  const chapters: YoutubeChapter[] = list
    .map((c) => {
      const x = (c ?? {}) as Record<string, unknown>;
      return {
        title: str(x.title, 40),
        summary: str(x.summary, 600),
        beats: (Array.isArray(x.beats) ? x.beats : []).map((b) => str(b, 300)).filter(Boolean).slice(0, 8),
        minutes: typeof x.minutes === "number" && Number.isFinite(x.minutes) && x.minutes > 0 ? x.minutes : 0,
      };
    })
    .filter((c) => c.title && (c.summary || c.beats.length))
    .slice(0, 40);
  if (chapters.length === 0) return null;
  return {
    titleOptions: (Array.isArray(o.titleOptions) ? o.titleOptions : []).map((t) => str(t, 100)).filter(Boolean).slice(0, 8),
    hook: str(o.hook, 1500),
    shot: str(o.shot, 500),
    notes: str(o.notes, 1500),
    chapters: fitMinutes(chapters, targetMinutes, maxS),
  };
}

/** Scale chapter minutes to add up to the target, each between 1 minute and maxS (rounded to a tenth). */
export function fitMinutes(chapters: YoutubeChapter[], targetMinutes: number, maxS: number): YoutubeChapter[] {
  const maxM = maxS / 60;
  const given = chapters.map((c) => (c.minutes > 0 ? c.minutes : targetMinutes / chapters.length));
  const sum = given.reduce((t, m) => t + m, 0);
  let mins = given.map((m) => Math.min(maxM, Math.max(1, (m / sum) * targetMinutes)));
  // Clamping can leave it off the target: spread the difference over the chapters that have room.
  for (let pass = 0; pass < 4; pass++) {
    const off = targetMinutes - mins.reduce((t, m) => t + m, 0);
    if (Math.abs(off) < 0.05) break;
    const room = mins.map((m) => (off > 0 ? maxM - m : m - 1)).map((r) => Math.max(0, r));
    const total = room.reduce((t, r) => t + r, 0);
    if (total <= 0) break;
    mins = mins.map((m, i) => m + (off * room[i]) / total);
  }
  return chapters.map((c, i) => ({ ...c, minutes: Math.round(mins[i] * 10) / 10 }));
}

/** Total minutes of an outline. */
export const outlineMinutes = (o: YoutubeOutline | null) => Math.round((o?.chapters ?? []).reduce((t, c) => t + c.minutes, 0) * 10) / 10;

/**
 * How a chapter is edited (Remotion's "custom" style): no captions (the
 * captions file goes to YouTube instead), a chapter title for the first
 * seconds, sparse cards and gentle zooms, nothing over full-screen B-roll.
 */
export function youtubeEditInstruction(index: number, count: number, chapterTitle: string): string {
  const first = index === 0;
  const last = index === count - 1;
  return [
    "A chapter of a long-form YouTube video, 16:9. Captions off: no captions at all (the captions file goes to YouTube).",
    first ? "No title banner: this chapter opens on the hook." : `Title banner "${chapterTitle.replace(/"/g, "'")}" for the first 4 seconds only.`,
    "Cards only for key numbers and named ideas, about one every 45–60 seconds, short, never while a full-screen clip is on screen.",
    "Gentle zooms (1.06–1.12) on the strongest lines, at most one every 20 seconds.",
    last ? "No qualifier band. At the very end, one card: “Book a call: link in the description”." : "No qualifier band and no call-to-action banner.",
  ].join(" ");
}

/**
 * How a free training's chapter is edited (Remotion's "custom" style): the
 * captions on (a landing-page video often plays muted), "Part N" for the
 * first seconds of each module after the first, cards for the key numbers
 * and named steps, and the last module ends on the call to action.
 */
export function trainingEditInstruction(index: number, count: number, chapterTitle: string): string {
  const first = index === 0;
  const last = index === count - 1;
  return [
    "A chapter of a Nexli free training (a long VSL on a landing page), 16:9. Captions on.",
    first ? "No title banner: this chapter opens the training." : `Title banner "Part ${index + 1}: ${chapterTitle.replace(/"/g, "'")}" for the first 4 seconds only.`,
    "Cards for the key numbers and the named steps (the script's “Card:” notes), short, about one every 30–45 seconds, never while a full-screen clip is on screen.",
    "Gentle zooms (1.06–1.12) on the strongest lines, at most one every 20 seconds.",
    last ? "No qualifier band until the end: in the last 10 seconds, one CTA card “See if your firm qualifies ↓”." : "No qualifier band and no call-to-action banner.",
  ].join(" ");
}

/** The edit instruction for a chapter of this kind of video. */
export const chapterEditInstruction = (kind: "youtube" | "training", index: number, count: number, chapterTitle: string) =>
  kind === "training" ? trainingEditInstruction(index, count, chapterTitle) : youtubeEditInstruction(index, count, chapterTitle);

/**
 * How a training's parts are edited (Dec 7 2026, Marcel: "cinematic edits,
 * keynote, or mix no different from the ads just in horizontal format"): the
 * new way's styles, or "custom" = the training's rulebook edit above.
 */
export const TRAINING_EDIT_STYLES = ["cinematic", "keynote", "mix", "custom"] as const;
export type TrainingEditStyle = (typeof TRAINING_EDIT_STYLES)[number];
export const isTrainingEditStyle = (v: unknown): v is TrainingEditStyle => (TRAINING_EDIT_STYLES as readonly unknown[]).includes(v);

/**
 * What the new way's planner is told about a training's part (added to its
 * direction, never shown as his words). The booking call to action is kept
 * to the last part in code as well.
 */
export function trainingCreatorNote(index: number, count: number, chapterTitle: string): string {
  const last = index === count - 1;
  return [
    `This is part ${index + 1} of ${count} of a Nexli free training${chapterTitle ? ` (this part: "${chapterTitle.replace(/"/g, "'")}")` : ""}. The parts are joined into one video for a landing page: a teaching video, not an ad. Pace it for learning, and let the graphics teach: the numbers, the steps and the named ideas as she explains them.`,
    index === 0 ? "This part opens the training." : "It carries straight on from the part before it.",
    last
      ? `This is the last part: it ends on the soft next step, and the calendar CTA's button reads "See if you qualify".`
      : "No call to action in this part: no calendar card and no booking pill (the training's last part has them).",
  ].join(" ");
}

/** "0:00", "4:12", "1:02:03": a YouTube chapter timestamp. */
export function fmtTimestamp(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}

/** "1.5 h", "45 min": a rough time. */
export function fmtHours(h: number): string {
  return h < 1 ? `${Math.round(h * 60)} min` : `${h % 1 === 0 ? h : h.toFixed(1)} h`;
}
