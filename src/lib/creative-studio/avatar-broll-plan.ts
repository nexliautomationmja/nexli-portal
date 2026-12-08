import type { CaptionWord, MediaBox, MediaCue } from "@/remotion/types";
import type { CreatorPlan } from "@/remotion/creator/plan";
import type { StoredMedia } from "@/lib/creative-studio/tables";

/**
 * AI-avatar B-roll (Dec 4 2026, Marcel: "any time that, in the ads, it
 * mentions AI avatars … cycle through" Grace, Aniyah, Abby and Rene): when
 * Daniela says "AI avatar(s)" in a new-way edit, one of their seated videos
 * pops up on screen while she keeps talking (muted, a few seconds). The pure
 * part: where the mentions are, and which avatar shows at each (a seeded
 * draw, so the same video always gets the same picks). avatar-broll.ts finds
 * the videos.
 */

/** The avatars whose seated videos are drawn from, in Marcel's order. */
export const BROLL_AVATARS = ["Grace", "Aniyah", "Abby", "Rene"] as const;

/** One avatar's video, ready to show: its cut (an asset) and its length. */
export interface AvatarVideo {
  name: string;
  assetId: string;
  durationS: number;
  /** Width ÷ height. */
  aspect: number;
}

export interface AvatarSpan {
  start: number;
  end: number;
}

/** The pop-up window: right of Daniela, clear of her face and of the captions below. */
export const AVATAR_BOX: MediaBox = { x: 0.8, y: 0.37, h: 0.33 };
/** On a 16:9 VSL (Dec 6 2026): the open space to her right, above the captions (the cards sit on her left). */
export const AVATAR_BOX_WIDE: MediaBox = { x: 0.8, y: 0.42, h: 0.6 };

/** How long a pop-up stays: at least this… */
const MIN_S = 2.6;
/** …and at most this. */
const MAX_S = 4.2;
/** Seconds of Daniela on her own between two pop-ups. */
const GAP_S = 5;
/** None in the first second (the hook) or in the last few (the call to action). */
const HEAD_S = 1;
const TAIL_S = 3.5;
/** One per avatar at most… */
const MAX_CUES = BROLL_AVATARS.length;
/** …except in a long video (a VSL), where they cycle, well apart. */
const LONG_S = 100;
const LONG_MAX_CUES = BROLL_AVATARS.length * 2;
const LONG_GAP_S = 20;

const r2 = (n: number) => Math.round(n * 100) / 100;
const isAvatar = (w: CaptionWord) => /AVATAR/.test(w.word.toUpperCase());
const isAi = (w: CaptionWord | undefined) => Boolean(w && /^A\.?-?I\.?$/.test(w.word.toUpperCase()));
const endsSentence = (w: CaptionWord) => /[.!?]["”’)]?$/.test(w.display ?? "");
const overlaps = (a: AvatarSpan, list: AvatarSpan[]) => list.some((b) => a.start < b.end && b.start < a.end);

/**
 * Where the pop-ups go: one per mention of "avatar(s)" (from its "AI"),
 * held to the end of the sentence within 2.6–4.2 s, at least 5 s apart
 * (20 s in a long video, up to 8 of them), never over clips already on
 * screen, the hook or the call to action.
 */
export function avatarSpans(words: CaptionWord[], durationS: number, taken: AvatarSpan[] = []): AvatarSpan[] {
  const spans: AvatarSpan[] = [];
  const long = durationS > LONG_S;
  const most = long ? LONG_MAX_CUES : MAX_CUES;
  const gap = long ? LONG_GAP_S : GAP_S;
  let lastEnd = -Infinity;
  for (let i = 0; i < words.length && spans.length < most; i++) {
    if (!isAvatar(words[i])) continue;
    const from = isAi(words[i - 1]) ? words[i - 1] : words[i];
    const start = r2(Math.max(0, from.start - 0.08));
    if (start < HEAD_S || start > durationS - TAIL_S || start < lastEnd + gap) continue;
    const minEnd = start + MIN_S;
    const maxEnd = Math.min(start + MAX_S, durationS - 1.5);
    let end = minEnd;
    for (let j = i; j < words.length; j++) {
      const w = words[j];
      if (w.end > maxEnd) break;
      end = Math.max(end, w.end);
      if (w.end >= minEnd && endsSentence(w)) break;
    }
    const span = { start, end: r2(Math.min(end, maxEnd)) };
    if (span.end - span.start < 2 || overlaps(span, taken)) continue;
    spans.push(span);
    lastEnd = span.end;
  }
  return spans;
}

/** A small seeded random number generator (mulberry32), so a video's draw never changes. */
function seeded(seed: string): () => number {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i++) {
    h = Math.imul(h ^ seed.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * The cues: the avatars in a random order (seeded by the video), one per
 * span, cycling if there are more spans than avatars. Each shows a piece of
 * its video from a random spot past its first half-second. `clipBase` is the
 * index of the first avatar video in the edit's clip list.
 */
export function avatarCues(spans: AvatarSpan[], videos: AvatarVideo[], seed: string, clipBase = 0, box: MediaBox = AVATAR_BOX): { cues: MediaCue[]; used: AvatarVideo[] } {
  if (!spans.length || !videos.length) return { cues: [], used: [] };
  const rand = seeded(seed);
  const order = videos.map((v, i) => ({ v, i, k: rand() })).sort((a, b) => a.k - b.k);
  const used: AvatarVideo[] = [];
  const cues: MediaCue[] = spans.map((s, n) => {
    const pick = order[n % order.length];
    if (!used.includes(pick.v)) used.push(pick.v);
    const length = s.end - s.start;
    const room = pick.v.durationS - length - 1;
    const from = room > 0 ? r2(0.5 + rand() * room) : 0;
    return {
      clip: clipBase + used.indexOf(pick.v),
      start: s.start,
      end: s.end,
      from,
      to: r2(Math.min(pick.v.durationS, from + length)),
      layout: "window",
      box: { ...box },
      fit: "fill",
    };
  });
  return { cues, used };
}

/** When the closing call to action starts: the calendar card (Cinematic, Mix, Comparison) or the button (Keynote). Null = none. */
export function ctaStartOf(plan: CreatorPlan): number | null {
  if (plan.style === "keynote") return plan.keynote.pill?.at ?? null;
  const cards = plan.style === "cinematic" ? plan.cinematic.cards : plan.style === "comparison" ? plan.comparison.cards : plan.mix.cards;
  return cards.find((c) => c.kind === "calendar")?.start ?? null;
}

/** The pop-ups give way to the call to action: any still up when it starts come off. Other clips stay as they are. */
export function clearOfCta(media: StoredMedia | undefined, ctaAt: number | null): StoredMedia | undefined {
  if (!media || ctaAt === null) return media;
  const cues = media.cues.filter((c) => !media.clips[c.clip]?.avatar || c.end <= ctaAt - 0.1);
  return cues.length === media.cues.length ? media : { ...media, cues };
}

/** The spans the planner keeps cards and slides clear of; an avatar's may sit under the closing CTA (it wins, clearOfCta). */
export function onscreenOf(media: StoredMedia | undefined): { start: number; end: number; avatar?: true }[] {
  return (media?.cues ?? []).map((c) => ({ start: c.start, end: c.end, ...(media?.clips[c.clip]?.avatar ? { avatar: true as const } : {}) }));
}

/** "0:05" */
export const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
