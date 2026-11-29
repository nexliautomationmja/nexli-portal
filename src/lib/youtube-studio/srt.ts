import { LETTER_SPELLINGS } from "@/lib/creative-studio/words";

/**
 * The captions file for YouTube (Nov 29 2026; Marcel chose a captions file
 * over captions drawn on the video). Each clip's script line is timed by what
 * Scribe heard in its take, mapped through the auto-cut's kept segments onto
 * the chapter (the cutTimelineWords math), then shifted by the chapter's start
 * in the joined video. Pure: no server imports.
 */

export interface SrtClip {
  /** The line as written (C-P-A, I-R-S… become CPA, IRS for reading). */
  line: string;
  /** Scribe's words in the take's own time. */
  words: { text: string; start: number; end: number }[];
  /** The take's kept parts (source seconds), in order. */
  segments: { start: number; end: number }[];
}

export interface SrtChapter {
  /** Where the chapter starts in the joined video. */
  offset: number;
  /** The cut's playback speed. */
  speed: number;
  clips: SrtClip[];
}

interface Timed {
  text: string;
  start: number;
  end: number;
}

const MAX_LINE = 42;
const MAX_CUE = MAX_LINE * 2;
const MIN_S = 1;
const MAX_S = 7;

/** The line's words as they should read: letter spellings joined, extra spaces gone. */
export function readable(line: string): string[] {
  let text = line;
  for (const [spoken, shown] of Object.entries(LETTER_SPELLINGS)) text = text.replace(new RegExp(spoken.replace(/[-]/g, "\\-"), "gi"), shown);
  return text.split(/\s+/).map((w) => w.trim()).filter(Boolean);
}

/** A source time on the chapter's timeline (null when that moment was cut). */
function onTimeline(t: number, segments: { start: number; end: number }[], speed: number): number | null {
  let before = 0;
  for (const s of segments) {
    if (t >= s.start && t <= s.end) return (before + (t - s.start)) / speed;
    before += s.end - s.start;
  }
  return null;
}

/** Every caption word of a chapter, on the joined video's timeline. */
export function chapterWords(ch: SrtChapter): Timed[] {
  const out: Timed[] = [];
  let offset = 0;
  for (const clip of ch.clips) {
    const kept = clip.segments.reduce((t, s) => t + (s.end - s.start), 0);
    const heard = clip.words
      .map((w) => {
        const mid = (w.start + w.end) / 2;
        const at = onTimeline(mid, clip.segments, ch.speed);
        if (at === null) return null;
        const start = onTimeline(Math.max(w.start, clip.segments.find((s) => mid >= s.start && mid <= s.end)!.start), clip.segments, ch.speed)!;
        const end = onTimeline(Math.min(w.end, clip.segments.find((s) => mid >= s.start && mid <= s.end)!.end), clip.segments, ch.speed)!;
        return { start: ch.offset + offset + start, end: ch.offset + offset + end };
      })
      .filter((w): w is { start: number; end: number } => w !== null);
    const tokens = readable(clip.line);
    if (heard.length && tokens.length) {
      if (heard.length === tokens.length) {
        tokens.forEach((t, i) => out.push({ text: t, start: heard[i].start, end: heard[i].end }));
      } else {
        // Different counts (a number said as words, a merged word): spread the line over what was heard, by length.
        const from = heard[0].start;
        const to = heard[heard.length - 1].end;
        const total = tokens.reduce((n, t) => n + t.length + 1, 0);
        let at = from;
        for (const t of tokens) {
          const d = ((t.length + 1) / total) * (to - from);
          out.push({ text: t, start: at, end: at + d });
          at += d;
        }
      }
    }
    offset += kept / ch.speed;
  }
  return out;
}

/** Group timed words into cues: two lines of 42 characters at most, 1–7 seconds, breaking after punctuation. */
export function toCues(words: Timed[]): Timed[] {
  const cues: Timed[] = [];
  let cur: Timed[] = [];
  const flush = () => {
    if (!cur.length) return;
    cues.push({ text: cur.map((w) => w.text).join(" "), start: cur[0].start, end: cur[cur.length - 1].end });
    cur = [];
  };
  for (const w of words) {
    const text = [...cur.map((x) => x.text), w.text].join(" ");
    const long = cur.length > 0 && (text.length > MAX_CUE || w.end - cur[0].start > MAX_S);
    const gap = cur.length > 0 && w.start - cur[cur.length - 1].end > 1.2;
    if (long || gap) flush();
    cur.push(w);
    const len = cur.map((x) => x.text).join(" ").length;
    if (/[.!?;:]$/.test(w.text) && len >= 24) flush();
  }
  flush();
  // Timing: at least a second on screen (without running into the next), never overlapping.
  for (let i = 0; i < cues.length; i++) {
    const next = cues[i + 1];
    if (cues[i].end - cues[i].start < MIN_S) cues[i].end = Math.min(cues[i].start + MIN_S, next ? next.start - 0.04 : cues[i].start + MIN_S);
    if (next && cues[i].end > next.start - 0.04) cues[i].end = Math.max(cues[i].start + 0.3, next.start - 0.04);
  }
  return cues;
}

/** "00:01:02,345" */
export function srtTime(s: number): string {
  const ms = Math.max(0, Math.round(s * 1000));
  const h = Math.floor(ms / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  const sec = Math.floor((ms % 60_000) / 1000);
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")},${String(ms % 1000).padStart(3, "0")}`;
}

/** A cue's text on at most two lines of about 42 characters, split near the middle on a space. */
export function wrap(text: string): string {
  if (text.length <= MAX_LINE) return text;
  const mid = Math.floor(text.length / 2);
  let at = text.lastIndexOf(" ", mid);
  const right = text.indexOf(" ", mid);
  if (at < 0 || (right > 0 && right - mid < mid - at)) at = right;
  return at > 0 ? `${text.slice(0, at)}\n${text.slice(at + 1)}` : text;
}

/** The .srt file for the whole video. */
export function buildSrt(chapters: SrtChapter[]): string {
  const cues = toCues(chapters.flatMap(chapterWords));
  return cues.map((c, i) => `${i + 1}\n${srtTime(c.start)} --> ${srtTime(c.end)}\n${wrap(c.text)}\n`).join("\n");
}
