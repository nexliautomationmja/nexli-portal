import Anthropic from "@anthropic-ai/sdk";
import type { CaptionWord } from "@/remotion/types";
import {
  autoTwoTier,
  CREATOR_ICONS,
  type CalendarCard,
  type CinematicCard,
  type CinematicPlan,
  type ComparisonCard,
  type CreatorIcon,
  type CreatorPlan,
  type CreatorShot,
  type CreatorStyle,
  type KeynotePlan,
  type KeynoteSlide,
  type MixPlan,
  type TwoTierCaption,
} from "@/remotion/creator/plan";
import { LETTER_SPELLINGS, normalizeWord } from "@/lib/creative-studio/words";
import { TITLE_MAX } from "@/lib/creative-studio/edit-text";
import { AUDIENCE } from "@/lib/creative-studio/offer-facts";
import type { CreativeFormat } from "@/lib/creative-studio/tables";

/**
 * The new way (Dec 4 2026; remotion/creator/plan.ts). Claude plans a
 * creator-style edit beat by beat — the camera, the captions, the cards or
 * slides — and code cleans the plan up: times on the cut, one graphic at a
 * time, and no figure on screen that she doesn't say. The old way
 * (edit.ts, the rulebook styles) is untouched.
 */

const MODEL = "claude-opus-5-5";

export interface CreatorContext {
  style: CreatorStyle;
  durationS: number;
  /** Caption words with the script's casing (withDisplay). */
  words: CaptionWord[];
  /** Script lines (text and window on the cut when known). */
  lines: { line: string; start: number | null; end: number | null }[];
  /** What the video is about, in the user's words. */
  direction: string;
  /** A client studio's firm brief (studios.ts firmBrief); empty for Nexli. */
  firm?: string;
  /**
   * Clips on screen (uploaded clips or B-roll): when they show. avatar = an AI
   * avatar popping up (avatar-broll.ts): the closing calendar may still start
   * over it (the pop-up comes off).
   */
  onscreen?: { start: number; end: number; avatar?: true }[];
  /**
   * Your own video's screen recording (Dec 7 2026): when it fills the frame,
   * the presenter small beside it. No cards, slides or whips there; the
   * closing calendar may still start over it (the screen gives way).
   */
  board?: { start: number; end: number }[];
  /** Anything the user asked for when starting it. */
  instruction?: string;
  /** The video's shape: a vertical ad (the default) or a 16:9 VSL (Dec 6 2026). */
  format?: CreativeFormat;
}

const isVsl = (c: Pick<CreatorContext, "format">) => c.format === "vsl_16x9";

/** The Instagram-style title: none, written by Claude, or the user's exact words. */
export type TitleAsk = { mode: "none" } | { mode: "write" } | { mode: "text"; text: string };

export function titleAskOf(v: unknown): TitleAsk {
  if (!v || typeof v !== "object") return { mode: "none" };
  const x = v as { mode?: unknown; text?: unknown };
  const text = typeof x.text === "string" ? x.text.replace(/\s+/g, " ").trim().slice(0, TITLE_MAX) : "";
  if (x.mode === "text" && text) return { mode: "text", text };
  if (x.mode === "write" || (x.mode === "text" && !text)) return { mode: "write" };
  return { mode: "none" };
}

export interface CreatorResult {
  plan: CreatorPlan;
  /** The title text (null = no title). */
  title: string | null;
  swaps: { find: string; replace: string }[];
  notes: string;
}

// ---------------------------------------------------------------- the words as the script writes them

const KEEP = /[^A-Z0-9$%'&-]/g;

/** A script token as a caption shows it: the script's casing and its . , ? ! — "C-P-A" reads CPA. */
function shownToken(raw: string): string {
  let s = raw.trim().replace(/^[“”"'(\[]+/, "").replace(/[“”")\]]+$/, "").replace(/’/g, "'");
  for (const [spoken, shown] of Object.entries(LETTER_SPELLINGS)) {
    const re = new RegExp(`^${spoken.replace(/-/g, "-")}`, "i");
    if (re.test(s)) s = s.replace(re, shown);
  }
  s = s.replace(/[;:…—–-]+$/, "");
  return s;
}

/**
 * Each caption word with the script's own spelling (CaptionWord.display),
 * matched in order against the script's words. A word the script doesn't
 * have (Scribe heard it differently) keeps no display and reads in plain
 * sentence case.
 */
export function withDisplay(words: CaptionWord[], scriptLines: string[]): CaptionWord[] {
  const toks: { norm: string; shown: string }[] = [];
  for (const line of scriptLines) {
    for (const raw of line.split(/\s+/)) {
      if (!raw.trim()) continue;
      const norm = normalizeWord(raw).replace(KEEP, "");
      const shown = shownToken(raw);
      if (norm && shown) toks.push({ norm, shown });
    }
  }
  let j = 0;
  return words.map((w) => {
    const { display: _old, ...plain } = w;
    void _old;
    const key = w.word.replace(KEEP, "");
    for (let k = j; k < Math.min(toks.length, j + 8); k++) {
      if (toks[k].norm === key) {
        j = k + 1;
        return { ...plain, display: toks[k].shown };
      }
    }
    return plain;
  });
}

// ---------------------------------------------------------------- figures she says

const SMALL: Record<string, number> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
};
const TENS: Record<string, number> = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
const SCALES: Record<string, number> = { thousand: 1e3, million: 1e6, billion: 1e9 };

/** Every number in a text: digits ($15,000 · 15K · $5M+ · 40%) and spelled out ("fifteen thousand", "1 million"). Clock times aren't figures. */
export function numbersIn(text: string): number[] {
  const out: number[] = [];
  const toks = text.toLowerCase().replace(/[–—]/g, " ").split(/\s+/);
  let cur = 0;
  let total = 0;
  let active = false;
  let afterHundred = false;
  const flush = () => {
    if (active) out.push(total + cur);
    cur = 0;
    total = 0;
    active = false;
    afterHundred = false;
  };
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i].replace(/^[^\w$]+/, "").replace(/[^\w%+]+$/, "");
    // A comma or full stop after a word ends the number there ("a hundred and five, six…").
    const ends = /[,.;:!?]$/.test(toks[i]);
    if (ends) {
      consume(t, toks[i + 1]);
      flush();
      continue;
    }
    consume(t, toks[i + 1]);
  }
  flush();
  return out.filter((n) => Number.isFinite(n));

  function consume(t: string, nextRaw: string | undefined): void {
    const digits = t.match(/^\$?(\d[\d,]*(?:\.\d+)?)(k|m|b|mm)?%?\+?$/);
    if (digits) {
      flush();
      let v = parseFloat(digits[1].replace(/,/g, ""));
      const suf = digits[2];
      if (suf === "k") v *= 1e3;
      else if (suf === "m" || suf === "mm") v *= 1e6;
      else if (suf === "b") v *= 1e9;
      cur = v;
      active = true;
      return;
    }
    const next = nextRaw?.replace(/[^a-z]/g, "");
    if (t === "a" && next && (next === "hundred" || SCALES[next])) {
      flush();
      cur = 1;
      active = true;
      return;
    }
    if (t in SMALL) {
      if (active && cur % 10 !== 0 && !afterHundred) flush();
      cur += SMALL[t];
      active = true;
      afterHundred = false;
      return;
    }
    if (t in TENS) {
      if (active && cur !== 0 && !afterHundred) flush();
      cur += TENS[t];
      active = true;
      afterHundred = false;
      return;
    }
    if (t === "hundred" && active) {
      cur = (cur || 1) * 100;
      afterHundred = true;
      return;
    }
    if (SCALES[t] && active) {
      total += (cur || 1) * SCALES[t];
      cur = 0;
      afterHundred = false;
      return;
    }
    if (t === "and" && afterHundred) return;
    flush();
  }
}

/** The figures said in the video (words and script). */
export function saidFigures(words: CaptionWord[], lines: string[]): number[] {
  return [...numbersIn(words.map((w) => w.display ?? w.word).join(" ")), ...lines.flatMap((l) => numbersIn(l))];
}

const isSaid = (v: number, said: number[]) => said.some((f) => Math.abs(f - v) <= Math.max(0.5, Math.abs(f) * 0.005));
/** Every figure in `text` is one she says. */
const onlySaid = (text: string, said: number[]) => numbersIn(text).every((n) => isSaid(n, said));

// ---------------------------------------------------------------- what Claude is told

const COMMON = `You are the editor for Nexli's "new way" edits: premium creator-style vertical ads (1080×1920) for owners of CPA firms doing ${AUDIENCE.written}. You plan one edit beat by beat as JSON; code renders it with fixed Remotion components and adds the sound effects (whooshes on whips, pops on cards, ticks on counters, a chime on the CTA) from your plan.

The look is premium and clean, like the best high-ticket B2B creators on Instagram and YouTube — never meme-y: no emojis, one idea on screen at a time, graphics only where they carry a number she says, a picture of what she's saying, the qualifier, or the call to action. Long stretches of just her talking are fine.

All times are seconds on the cut's timeline (0 = first frame). Start and end things on word starts from the word list.

Hard rules (code also checks them):
- Only figures she says (in the words or the script; spelled-out numbers count, "1 million" = 1000000). Never invent numbers, results, client counts, testimonials or guarantees. Counters and charts use those exact figures.
- Write CPA, never C-P-A. "Investment", never "price". No savior positioning.
- Keep on-screen text short: labels 4 words or fewer, big text 3 words or fewer.
- Never put a card or slide in the first 1 second, and never two at once.`;

const TITLE_RULES = `The Instagram-style title is a white banner at the top for the whole video (the renderer sets ALL CAPS). When asked to write one: a distillation of the hook, 2–6 words, 36 characters or fewer, normal case, never a quote of the script, no emojis.`;

const CINEMATIC_RULES = `Style: CINEMATIC — dark and warm, everything over her chest.

shots: the "camera". close=false is the cut as shot (wide); close=true is pushed in on her. The first shot is at 0. Change on sentence or beat boundaries every 1.5–4 s, alternating wide and close. whip=true on 3–6 of the biggest beat changes (the very first shot, topic shifts, the turn to the offer) — never two whips less than 4 s apart. Cards sit on her chest, so every card's time must be inside a wide shot.

captions: two-tier captions for everything she says outside the cards. Each caption covers the words that start in [from, to): from = its first word's start, to = the next caption's from (or its last word's end). 2–9 words, 0.8–3.5 s. The small white top line is the setup; the big cyan line is the punch — the 2–5 words that land (usually the end of the phrase). split = the start time of the first big word; -1 = the whole caption is the big line (only for a 1–3 word callout like "Accounting firms,"). whip=true when the caption starts on a whip shot. Captions never overlap each other; while a card is up, no caption shows (leave those words to the card).

cards: 3–5 in a 30–60 s ad (fewer when shorter), one at a time, each 1.3–3.5 s (a counter up to 7 s). Kinds:
- people: a team, staff, clients being talked about. title (≤ 3 words, e.g. "Payroll"), chip (≤ 2 words, or ""), people_at = 3–6 word starts where an avatar pops in.
- big: something worth seeing big that is a picture, not a claim — e.g. "2:47 AM" with icon moon and label "Still awake" when she talks about lying awake. icon, label (≤ 3 words), text (≤ 9 characters).
- counter: a figure she says, counting as she says each step. icon, steps = [{at: the word start where she says it, label (≤ 3 words, what the number is), value}], prefix "$" for money or "", badge (≤ 2 words, e.g. "per plan") and badge_at, or "" and -1. Use one counter for a run of related figures (e.g. $800 → $15,000 → $50,000).
- check: the qualifier as a white pill with a check. label (e.g. "For CPA firms doing"), text (e.g. "${AUDIENCE.written}").
- calendar: the booking CTA, last thing in the video, on the closing lines (from the line about the call or the video to the end). tap_at = the word start where she mentions the call or booking; button (≤ 20 characters, no arrow, e.g. "Watch the video" or "Book your call") and button_at = the word start of "tap"/"below"/"click". At most one. look "calendar" and title "" for a call or booking. look "training" when the call to action is to watch a free training (a webinar, a masterclass, the full training) rather than to book a call: it's a video player instead of the calendar — the cursor presses its play button at tap_at (the word start where she says to watch it), then it turns into the button (e.g. "Watch the training", ≤ 24 characters); title = the training's name as she says it, or a short name for what it teaches (≤ 36 characters, no quotes).
Leave every other card field empty: "" for text, -1 for times, [] for lists, false for flags, "" for look, and icon "star".`;

const KEYNOTE_RULES = `Style: KEYNOTE — she stays clean, with bright full-screen slides for the numbers and ideas worth seeing.

captions: two-tier captions for everything she says outside the slides and the closing pill. Each caption covers the words that start in [from, to): from = its first word's start, to = the next caption's from (or its last word's end). 2–9 words, 0.8–3.5 s. The small white top line is the setup; the big cyan line is the punch — the 2–5 words that land (usually the end of the phrase). split = the start time of the first big word; -1 = the whole caption is the big line (only for a 1–3 word callout). Captions never overlap each other.

punches: 6–10 hard punch-ins on the words that matter (a feeling, a stake, a promise), each 0.6–1.6 s, starting on a word start. Never during a slide.

slides: 3–5 in a 30–60 s ad (fewer when shorter), each 1.8–4 s (bars up to 5 s), never overlapping, the first one by about 6 s when there's anything worth showing. Kinds:
- stat: label (≤ 5 words), value (≤ 10 characters: a figure she says like "${AUDIENCE.short}", or one word), suffix (≤ 8 characters inline after it, e.g. "/return", or ""), sub (≤ 3 words under it in blue, e.g. "a year", or "").
- bars: a chart that builds as she says each figure. label, bars = 2–4 [{label (e.g. "$800"), value, at: the word start where she says it}], money true/false, suffix (e.g. "/plan", shown once the last bar lands, or ""), ghosts true when the bars still to come should show as dashed outlines (a teaser before she says them).
- trend: one big word over a line. label (e.g. "Your revenue · this year"), word (≤ 8 characters, e.g. "Flat."), direction flat|up|down, tag (≤ 3 words, e.g. "Breaking even") and tag_at, or "" and -1.
- flow: 2–3 steps joined by a line (e.g. "First ad" → "Booked call"). label, nodes = [{text (≤ 3 words), icon, at}], done_at (a green check on the last step) or -1.
Leave every other slide field empty: "" for text, -1 for times, [] for lists, false for flags, direction "flat".

pill: the closing CTA button over her in the last 2–4 s (a white button a cursor taps; ≤ 20 characters, no arrow, e.g. "Watch the video" or "Book your call"), at = the word start where it pops; or text "" and at -1 when there's no call to action. look "button", title "" and from -1 for a call or booking. look "training" when the call to action is to watch a free training (a webinar, a masterclass, the full training) rather than to book a call: first a video player pops at from (the word start where she says to watch it, 1.5–4 s before at), the cursor presses its play button, then it turns into the button at at (e.g. "Watch the training", ≤ 24 characters); title = the training's name as she says it, or a short name for what it teaches (≤ 36 characters, no quotes).`;

/** A piece of another style's rules, from one heading up to the next. */
function part(rules: string, from: string, to?: string): string {
  const a = rules.indexOf(from);
  const b = to ? rules.indexOf(to, a + from.length) : -1;
  return rules.slice(a, b < 0 ? undefined : b).trim();
}

const MIX_RULES = [
  "Style: MIX — Cinematic over her (dark and warm, everything on her chest: a wide and a close camera with whips, frosted-glass cards) plus Keynote's bright full-screen slides for the figures she says and the big ideas.",
  part(CINEMATIC_RULES, "shots:", "captions:"),
  part(CINEMATIC_RULES, "captions:", "cards:").replace("while a card is up, no caption shows (leave those words to the card)", "while a card or a slide is up, no caption shows (leave those words to it)"),
  "cards and slides: one graphic at a time across both — never a card and a slide together. 4–6 in a 30–60 s ad (fewer when shorter), the first by about 6 s. Figures she says go on slides (bars, stat); a big idea on a slide (trend, flow); people, pictures and the qualifier on cards (people, big, check); the calendar card is the CTA at the end. No counter cards in the mix — numbers go on slides. Cards 1.3–3.5 s; slides 1.8–4 s (bars up to 5 s).",
  `Card kinds:\n${part(CINEMATIC_RULES, "- people:", "Leave every other card field empty")
    .split("\n")
    .filter((l) => !l.startsWith("- counter:"))
    .join("\n")}\nLeave every other card field empty: "" for text, -1 for times, [] for lists, false for flags, "" for look, and icon "star".`,
  `Slide kinds:\n${part(KEYNOTE_RULES, "- stat:", "Leave every other slide field empty")}\nLeave every other slide field empty: "" for text, -1 for times, [] for lists, false for flags, direction "flat".`,
].join("\n\n");

/**
 * Comparison (Dec 8 2026, Marcel's $1M firm vs $10M firm ad): Cinematic's
 * camera, captions and card kinds, its own card brief, and the cards drawn
 * above her head by the renderer (ComparisonRig). Cinematic's rules are
 * untouched; the card pace line is written word for word as Cinematic's so the
 * VSL swap applies to it too.
 */
const COMPARISON_RULES = [
  "Style: COMPARISON — Cinematic's look (dark and warm: a wide and a close camera with whips, two-tier captions, frosted-glass cards, the calendar CTA) for a video that compares two sides: a $1M firm and a $10M firm, before and after, the old way and the new way. The renderer puts every card ABOVE HER HEAD (the calendar stays on her chest).",
  part(CINEMATIC_RULES, "shots:", "captions:").replace("Cards sit on her chest, so every card's time must be inside a wide shot.", "Every card's time must be inside a wide shot."),
  part(CINEMATIC_RULES, "captions:", "cards:").replace(
    "while a card is up, no caption shows (leave those words to the card)",
    "the captions keep running while a card is up (the cards sit above her head); only while the closing calendar is up does no caption show (leave those words to it)"
  ),
  [
    "cards: 3–5 in a 30–60 s ad (fewer when shorter), one at a time, each 1.3–3.5 s (a counter up to 7 s).",
    "They carry the comparison: when she talks about one side, that side's card; when she turns to the other side, the other side's card. Make each pair match — the same kind, with the side named in the label (≤ 4 words) — so they read as one against the other: e.g. big with label \"The $1M firm\" and text \"$1M\", then big with label \"The $10M firm\" and text \"$10M\"; or a counter for each side's figures. Put the second card of a pair soon after the first. People and check cards only where they help the comparison. Kinds:",
  ].join(" "),
  `${part(CINEMATIC_RULES, "- people:", "Leave every other card field empty")}\nLeave every other card field empty: "" for text, -1 for times, [] for lists, false for flags, "" for look, and icon "star".`,
].join("\n\n");

const RULES: Record<CreatorStyle, string> = { cinematic: CINEMATIC_RULES, keynote: KEYNOTE_RULES, mix: MIX_RULES, comparison: COMPARISON_RULES };

/**
 * The same rules for a 16:9 VSL (Dec 6 2026, Marcel: Cinematic, Keynote and
 * Mix "for the VSLs going forward"). Dec 7 2026, Marcel: "look exactly the
 * same … whether it's a VSL format or an ad format" — so the ad's layout
 * (captions and cards on her chest) and the ad's pace, written per second
 * because a VSL runs for minutes; only the frame and the CTA's timing differ.
 * Each pair is [as written for ads, for a VSL].
 */
export const VSL_SWAPS: [string, string][] = [
  [
    "premium creator-style vertical ads (1080×1920)",
    "premium creator-style video sales letters (VSLs): 16:9 (1920×1080), a few minutes long, watched on a landing page. She is centre-frame and everything sits on her exactly as in the vertical ads: captions and cards over her chest, slides fill the screen",
  ],
  ["cards: 3–5 in a 30–60 s ad (fewer when shorter), one at a time", "cards: about one every 10–15 s, one at a time"],
  [
    "calendar: the booking CTA, last thing in the video, on the closing lines",
    "calendar: the booking CTA, last thing in the video, on the final call to action (its last 15 s)",
  ],
  ["4–6 in a 30–60 s ad (fewer when shorter), the first by about 6 s.", "about one every 8–12 s, the first by about 6 s."],
  ["punches: 6–10 hard punch-ins on the words that matter", "punches: about one hard punch-in every 4–7 s, on the words that matter"],
  [
    "slides: 3–5 in a 30–60 s ad (fewer when shorter), each 1.8–4 s (bars up to 5 s), never overlapping, the first one by about 6 s when there's anything worth showing.",
    "slides: about one every 10–15 s, each 1.8–4 s (bars up to 5 s), never overlapping, the first one by about 6 s when there's anything worth showing.",
  ],
];

const toVsl = (text: string) => VSL_SWAPS.reduce((acc, [ad, vsl]) => acc.split(ad).join(vsl), text);

/** The system prompt's rules for this video. */
export function rulesFor(style: CreatorStyle, vsl: boolean): { common: string; rules: string } {
  return vsl ? { common: toVsl(COMMON), rules: toVsl(RULES[style]) } : { common: COMMON, rules: RULES[style] };
}

// ---------------------------------------------------------------- schemas

const STR = { type: "string" } as const;
const NUM = { type: "number" } as const;
const BOOL = { type: "boolean" } as const;
/**
 * No nullable or union-typed fields anywhere: the API compiles a schema with
 * more than 16 of them only at exponential cost and refuses it (Dec 4 2026 —
 * the mix had 27). An unused field is "" (text), -1 (time), [] (list) or false.
 */
const NSTR = STR;
const NNUM = NUM;
const NBOOL = BOOL;
const ICON = { type: "string", enum: [...CREATOR_ICONS] } as const;
const nullable = (schema: object) => schema;
const obj = (props: Record<string, unknown>) => ({ type: "object", additionalProperties: false, required: Object.keys(props), properties: props });

const COMMON_FIELDS = {
  title: NSTR,
  swaps: { type: "array", items: obj({ find: STR, replace: STR }) },
  notes: STR,
};

const CINEMATIC_SCHEMA = obj({
  shots: { type: "array", items: obj({ at: NUM, close: BOOL, whip: BOOL }) },
  captions: { type: "array", items: obj({ from: NUM, to: NUM, split: NNUM, whip: BOOL }) },
  cards: {
    type: "array",
    items: obj({
      kind: { type: "string", enum: ["people", "big", "counter", "check", "calendar"] },
      start: NUM,
      end: NUM,
      title: NSTR,
      chip: NSTR,
      people_at: nullable({ type: "array", items: NUM }),
      icon: nullable(ICON),
      label: NSTR,
      text: NSTR,
      steps: nullable({ type: "array", items: obj({ at: NUM, label: STR, value: NUM }) }),
      prefix: NSTR,
      badge: NSTR,
      badge_at: NNUM,
      tap_at: NNUM,
      button: NSTR,
      button_at: NNUM,
      look: NSTR,
    }),
  },
  ...COMMON_FIELDS,
});

const KEYNOTE_SCHEMA = obj({
  captions: { type: "array", items: obj({ from: NUM, to: NUM, split: NNUM }) },
  punches: { type: "array", items: obj({ start: NUM, end: NUM }) },
  slides: {
    type: "array",
    items: obj({
      kind: { type: "string", enum: ["stat", "bars", "trend", "flow"] },
      start: NUM,
      end: NUM,
      label: STR,
      value: NSTR,
      suffix: NSTR,
      sub: NSTR,
      bars: nullable({ type: "array", items: obj({ label: STR, value: NUM, at: NUM }) }),
      money: NBOOL,
      ghosts: NBOOL,
      word: NSTR,
      direction: nullable({ type: "string", enum: ["flat", "up", "down"] }),
      tag: NSTR,
      tag_at: NNUM,
      nodes: nullable({ type: "array", items: obj({ text: STR, icon: ICON, at: NUM }) }),
      done_at: NNUM,
    }),
  },
  pill: obj({ text: STR, at: NUM, look: STR, title: STR, from: NUM }),
  ...COMMON_FIELDS,
});

const MIX_SCHEMA = obj({
  shots: CINEMATIC_SCHEMA.properties.shots,
  captions: CINEMATIC_SCHEMA.properties.captions,
  cards: CINEMATIC_SCHEMA.properties.cards,
  slides: KEYNOTE_SCHEMA.properties.slides,
  ...COMMON_FIELDS,
});

export const SCHEMAS: Record<CreatorStyle, object> = { cinematic: CINEMATIC_SCHEMA, keynote: KEYNOTE_SCHEMA, mix: MIX_SCHEMA, comparison: CINEMATIC_SCHEMA };

interface RawCard {
  kind: CinematicCard["kind"];
  start: number;
  end: number;
  title: string | null;
  chip: string | null;
  people_at: number[] | null;
  icon: CreatorIcon | null;
  label: string | null;
  text: string | null;
  steps: { at: number; label: string; value: number }[] | null;
  prefix: string | null;
  badge: string | null;
  badge_at: number | null;
  tap_at: number | null;
  button: string | null;
  button_at: number | null;
  /** Calendar only: "training" = the free-training player (absent in plans from before Dec 8 2026). */
  look?: string | null;
}
interface RawSlide {
  kind: KeynoteSlide["kind"];
  start: number;
  end: number;
  label: string;
  value: string | null;
  suffix: string | null;
  sub: string | null;
  bars: { label: string; value: number; at: number }[] | null;
  money: boolean | null;
  ghosts: boolean | null;
  word: string | null;
  direction: "flat" | "up" | "down" | null;
  tag: string | null;
  tag_at: number | null;
  nodes: { text: string; icon: CreatorIcon; at: number }[] | null;
  done_at: number | null;
}
interface RawCommon {
  title: string | null;
  swaps: { find: string; replace: string }[];
  notes: string;
}
type RawCinematic = RawCommon & { shots: CreatorShot[]; captions: { from: number; to: number; split: number | null; whip: boolean }[]; cards: RawCard[] };
type RawMix = RawCommon & { shots: CreatorShot[]; captions: RawCinematic["captions"]; cards: RawCard[]; slides: RawSlide[] };
type RawPlan = RawCinematic | RawKeynote | RawMix;
type RawKeynote = RawCommon & {
  captions: { from: number; to: number; split: number | null }[];
  punches: { start: number; end: number }[];
  slides: RawSlide[];
  pill: { text: string; at: number; look?: string; title?: string; from?: number } | null;
};

const t2 = (n: number) => n.toFixed(2);

function contextText(c: CreatorContext, title: TitleAsk, part?: Part): string {
  // A part of a long video: its own words (and a few seconds either side); the whole script for context.
  const shownWords = part ? c.words.filter((w) => w.start >= part.start - 3 && w.start < part.end + 3) : c.words;
  const words = shownWords.map((w) => `[${t2(w.start)}]${w.display ?? w.word}`).join(" ");
  const lines = c.lines
    .map((l, i) => `${i + 1}.${l.start !== null && l.end !== null ? ` ${t2(l.start)}–${t2(l.end)}s` : ""} ${l.line}`)
    .join("\n");
  const titleText =
    title.mode === "write"
      ? "Title: write one (see the title rules) and return it in title."
      : title.mode === "text"
        ? `Title: the user's own words — return exactly "${title.text}" in title.`
        : 'Title: none — return "" in title.';
  return [
    `Duration: ${t2(c.durationS)} s`,
    `What the video is about (the user's words): ${c.direction || "(not given)"}`,
    `Script:\n${lines || "(no script — use the words)"}`,
    `Words (start time, as the script writes them)${part ? `, ${t2(Math.max(0, part.start - 3))}–${t2(Math.min(c.durationS, part.end + 3))} s` : ""}:\n${words}`,
    c.onscreen?.length
      ? `Clips show on screen at these times (no cards or slides there; she keeps talking): ${c.onscreen.map((o) => `${t2(o.start)}–${t2(o.end)}s`).join(", ")}`
      : "",
    c.board?.length
      ? `The presenter's own screen recording (a tablet they write and draw on as they talk) fills the frame at these times, with the presenter small beside it and the captions in a band under it: ${c.board
          .map((o) => `${t2(o.start)}–${t2(o.end)}s`)
          .join(", ")}. The drawing is the visual there: no cards, no slides, no punch-ins and no whips inside those times. Put the graphics in the stretches between them, where the presenter is full screen.`
      : "",
    c.instruction ? `What the user asked for, in their words:\n${c.instruction}` : "",
    titleText,
  ]
    .filter(Boolean)
    .join("\n\n");
}

async function callPlanner(style: CreatorStyle, content: string, firm = "", vsl = false, parted = false): Promise<RawPlan> {
  try {
    return await callPlannerOnce(style, content, firm, vsl, parted, "high");
  } catch (err) {
    // Cut off (it thought past its room): once more, thinking less — the same rules, a shorter road there.
    if (err instanceof PlanCutOff) return callPlannerOnce(style, content, firm, vsl, parted, "medium");
    throw err;
  }
}

class PlanCutOff extends Error {}

async function callPlannerOnce(style: CreatorStyle, content: string, firm: string, vsl: boolean, parted: boolean, effort: "high" | "medium"): Promise<RawPlan> {
  const client = new Anthropic({ timeout: 280_000, maxRetries: 1 });
  const { common, rules } = rulesFor(style, vsl);
  const notes = parted ? "notes: at most one short plain sentence for the user about a judgment call in this part, or \"\"." : "notes: up to three plain sentences for the user about your judgment calls.";
  const params = {
    model: MODEL,
    max_tokens: 32_000,
    system: `${common}\n\n${rules}\n\n${TITLE_RULES}\n\n${notes} swaps: caption-text corrections only, when the user's note asks for one ({find, replace} as the captions read); otherwise [].${firm}`,
    messages: [{ role: "user", content }],
    output_config: { effort, format: { type: "json_schema", schema: SCHEMAS[style] } },
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
  } as unknown as Parameters<typeof client.beta.messages.stream>[0];
  const message = await client.beta.messages.stream(params).finalMessage();
  if (message.stop_reason === "refusal") throw new Error("Claude declined to plan this edit. Try rewording the note.");
  if (message.stop_reason === "max_tokens") throw new PlanCutOff("The plan came back cut off. Please try again.");
  const text = message.content
    .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text")
    .map((b) => b.text)
    .join("");
  try {
    return JSON.parse(text) as RawPlan;
  } catch {
    throw new Error("Claude returned an unreadable plan. Please try again.");
  }
}

// ---------------------------------------------------------------- clean-up (code, not judgment)

const r2 = (n: number) => Math.round(n * 100) / 100;
const clip = (s: string | null | undefined, max: number) => (s ?? "").replace(/\s+/g, " ").replace(/[↓→⬇️👇]/gu, "").trim().slice(0, max);
/** Like clip, but a label too long loses whole words ("Watch the free training now" → "Watch the free training"). */
const clipWords = (s: string | null | undefined, max: number) => {
  const t = clip(s, 1000);
  if (t.length <= max) return t;
  const cut = t.slice(0, max + 1);
  const space = cut.lastIndexOf(" ");
  let out = (space > max / 2 ? cut.slice(0, space) : t.slice(0, max)).replace(/[\s,.;:–—-]+$/, "");
  // Not ending on a little word ("… System for").
  while (/\s(for|to|the|and|of|a|an|in|with|your|on|at|by|from)$/i.test(out)) out = out.replace(/\s\S+$/, "");
  return out;
};
const iconOf = (v: unknown): CreatorIcon => ((CREATOR_ICONS as readonly string[]).includes(String(v)) ? (v as CreatorIcon) : "star");

/** Sorted, never overlapping (each cut short where the next starts), none shorter than `min`. */
function oneAtATime<T extends { start: number; end: number }>(items: T[], min: number): T[] {
  const sorted = [...items].sort((a, b) => a.start - b.start);
  const out: T[] = [];
  for (const x of sorted) {
    const prev = out[out.length - 1];
    if (prev && x.start < prev.end + 0.05) {
      if (x.start - 0.05 - prev.start >= min) out[out.length - 1] = { ...prev, end: r2(x.start - 0.05) };
      else continue;
    }
    if (x.end - x.start >= min) out.push(x);
  }
  return out;
}

const overlaps = (a: { start: number; end: number }, spans: { start: number; end: number }[]) => spans.some((s) => a.start < s.end && a.end > s.start);

/** At most this many: `base` in an ad, about one per `every` seconds in a longer video. */
const capFor = (durationS: number, base: number, every: number) => Math.max(base, Math.ceil(durationS / every));
/**
 * How often a long video may have a card or slide, and a punch-in: an ad keeps
 * its caps; a 16:9 VSL runs at the ad's pace per second (Dec 7 2026, Marcel:
 * the VSL should look the same as the ad), a graphic every ~10 s.
 */
const graphicEvery = (c: Pick<CreatorContext, "format">) => (isVsl(c) ? 10 : 20);
const punchEvery = (c: Pick<CreatorContext, "format">) => (isVsl(c) ? 4 : 6);

/** The calendar shows this month: its name, the weekday of its 1st (Monday = 0), and a Wednesday in its second week. */
export function calendarMonth(now = new Date()): Pick<CalendarCard, "month" | "firstWeekday" | "pick"> {
  const first = new Date(now.getFullYear(), now.getMonth(), 1);
  const firstWeekday = (first.getDay() + 6) % 7;
  return { month: first.toLocaleString("en-US", { month: "long" }), firstWeekday, pick: 10 - firstWeekday };
}

/** Two-tier captions in order, on word starts, never under a card or slide; none from Claude = made from the words. */
function cleanCaptions(
  raw: { from: number; to: number; split: number | null; whip?: boolean }[] | null | undefined,
  c: CreatorContext,
  blocked: { start: number; end: number }[]
): TwoTierCaption[] {
  const D = c.durationS;
  const T = (t: unknown) => r2(Math.min(D, Math.max(0, typeof t === "number" && Number.isFinite(t) ? t : 0)));
  const captions: TwoTierCaption[] = [];
  const sorted = [...(raw ?? [])]
    .map((x) => ({ from: T(x.from), to: T(x.to), split: x.split === null || x.split < 0 ? null : T(x.split), whip: Boolean(x.whip) }))
    .sort((a, b) => a.from - b.from);
  for (const x of sorted) {
    const prev = captions[captions.length - 1];
    const from = prev ? Math.max(x.from, prev.to) : x.from;
    const own = c.words.filter((w) => w.start >= from - 0.001 && w.start < x.to - 0.001 && !blocked.some((b) => w.start >= b.start && w.start < b.end));
    if (!own.length || x.to <= from) continue;
    // The split lands on a word start inside the caption; at its first word = all big.
    const split = x.split === null ? null : (own.find((w) => w.start >= x.split! - 0.06)?.start ?? null);
    captions.push({ from: own[0].start, to: x.to, ...(split !== null && split > own[0].start ? { split } : {}), ...(x.whip ? { whip: true } : {}) });
  }
  if (captions.length) return captions;
  return autoTwoTier(c.words, c.words.map((w) => w.display ?? w.word.toLowerCase()), blocked);
}

/** Times on the cut, clamped to it. */
const timeOn = (D: number) => (t: unknown) => r2(Math.min(D, Math.max(0, typeof t === "number" && Number.isFinite(t) ? t : 0)));

/** Cards checked field by field, one at a time, at most one calendar and nothing after it. */
function cleanCards(raw: RawCard[] | null | undefined, c: CreatorContext, said: number[], dropped: string[]): CinematicCard[] {
  const D = c.durationS;
  const T = timeOn(D);
  // The screen recording blocks cards like a pop-up does: the closing calendar may still start over it.
  const cue = [...(c.onscreen ?? []), ...(c.board ?? []).map((b) => ({ ...b, avatar: true as const }))];
  const cards: CinematicCard[] = [];
  for (const k of raw ?? []) {
    const start = T(k.start);
    const end = k.kind === "calendar" ? D : T(k.end);
    if (start < 1 || end - start < 1 || overlaps({ start, end }, k.kind === "calendar" ? cue.filter((o) => !o.avatar) : cue)) continue;
    const inside = (t: unknown) => T(t) >= start && T(t) <= end;
    if (k.kind === "people") {
      let at = (k.people_at ?? []).map(T).filter((t) => t >= start && t < end).sort((a, b) => a - b).slice(0, 6);
      if (at.length < 3) at = Array.from({ length: 4 }, (_, i) => r2(start + 0.25 + i * Math.min(0.25, (end - start - 0.5) / 4)));
      cards.push({ kind: "people", start, end, title: clip(k.title, 24) || "Your team", ...(clip(k.chip, 16) ? { chip: clip(k.chip, 16) } : {}), at });
    } else if (k.kind === "big") {
      const text = clip(k.text, 12);
      if (!text || !onlySaid(text, said)) {
        if (text) dropped.push(`"${text}"`);
        continue;
      }
      cards.push({ kind: "big", start, end, icon: iconOf(k.icon), label: clip(k.label, 28), text });
    } else if (k.kind === "counter") {
      const steps = (k.steps ?? [])
        .filter((s) => Number.isFinite(s.value) && inside(s.at))
        .map((s) => ({ at: T(s.at), label: clip(s.label, 28), value: s.value }))
        .sort((a, b) => a.at - b.at);
      const kept = steps.filter((s) => isSaid(s.value, said));
      steps.filter((s) => !isSaid(s.value, said)).forEach((s) => dropped.push(String(s.value)));
      if (!kept.length) continue;
      const badge = clip(k.badge, 16);
      cards.push({
        kind: "counter",
        start,
        end,
        icon: iconOf(k.icon),
        steps: kept,
        ...(k.prefix === "$" ? { prefix: "$" } : {}),
        ...(badge ? { badge, badgeAt: k.badge_at !== null && inside(k.badge_at) ? T(k.badge_at) : r2(Math.max(start, end - 1)) } : {}),
      });
    } else if (k.kind === "check") {
      const text = clip(k.text, 24);
      if (!text || !onlySaid(text, said)) {
        if (text) dropped.push(`"${text}"`);
        continue;
      }
      cards.push({ kind: "check", start, end, label: clip(k.label, 32), text });
    } else if (k.kind === "calendar") {
      const tapAt = k.tap_at !== null && T(k.tap_at) > start ? T(k.tap_at) : r2(Math.min(D - 1.5, start + 1.2));
      const buttonAt = k.button_at !== null && T(k.button_at) > tapAt + 0.2 ? T(k.button_at) : r2(Math.min(D - 0.9, tapAt + 0.4));
      if (buttonAt >= D - 0.3) continue;
      if (k.look === "training") {
        // The free-training player: seen ~0.7 s before play is pressed, playing ~1.3 s before it turns into the button.
        const title = clipWords(k.title, 36).replace(/^["“']+|["”']+$/g, "") || "Free training";
        const latest = r2(D - 0.9);
        let bAt = Math.min(latest, Math.max(buttonAt, r2(Math.max(tapAt, start + 0.7) + 1.3)));
        let tAt = r2(Math.min(Math.max(tapAt, start + 0.7), bAt - 0.8));
        if (tAt < start + 0.3) [tAt, bAt] = [tapAt, buttonAt];
        cards.push({ kind: "calendar", start, end: D, ...calendarMonth(), tapAt: tAt, button: clipWords(k.button, 24) || "Watch the training", buttonAt: bAt, look: "training", title });
      } else cards.push({ kind: "calendar", start, end: D, ...calendarMonth(), tapAt, button: clip(k.button, 22) || "Watch the video", buttonAt });
    }
  }
  const calendar = cards.filter((x) => x.kind === "calendar").sort((a, b) => b.start - a.start)[0];
  const list = oneAtATime(
    cards.filter((x) => x.kind !== "calendar" && (!calendar || x.end <= calendar.start + 0.01)),
    1
  ).slice(0, capFor(D, 7, graphicEvery(c)));
  return [...list, ...(calendar && (!list.length || calendar.start >= list[list.length - 1].end) ? [calendar] : [])];
}

/** Where a card is up (the calendar stays to the end). */
const cardSpan = (k: CinematicCard, D: number) => ({ start: k.start, end: k.kind === "calendar" ? D + 1 : k.end });

/** The camera: first shot at 0, at least 0.8 s apart, whips at least 4 s apart, wide while a card sits on her chest. */
function cleanShots(raw: CreatorShot[] | null | undefined, c: CreatorContext, cards: CinematicCard[]): CreatorShot[] {
  const D = c.durationS;
  const T = timeOn(D);
  const rawShots = [...(raw ?? [])].map((s) => ({ at: T(s.at), close: Boolean(s.close), whip: Boolean(s.whip) })).sort((a, b) => a.at - b.at);
  if (!rawShots.length || rawShots[0].at > 0.05) rawShots.unshift({ at: 0, close: false, whip: false });
  rawShots[0] = { ...rawShots[0], at: 0 };
  const shots: CreatorShot[] = [];
  let lastWhip = -100;
  // Whips at least 4 s apart, on an ad and a VSL alike (Dec 7 2026: the VSL looks like the ad).
  const whipGap = 4;
  for (const s of rawShots) {
    if (shots.length && s.at >= D - 0.3) continue;
    const prev = shots[shots.length - 1];
    if (prev && s.at - prev.at < 0.8) continue;
    // No whips while the screen recording is up (the presenter is small beside it).
    const whip = s.whip && s.at - lastWhip >= whipGap && !(c.board ?? []).some((b) => s.at >= b.start && s.at < b.end);
    if (whip) lastWhip = s.at;
    shots.push({ at: s.at, close: s.close, ...(whip ? { whip: true } : {}) });
  }
  for (const k of cards) {
    const span = cardSpan(k, D);
    for (let i = 0; i < shots.length; i++) {
      const s = shots[i];
      const sEnd = shots[i + 1]?.at ?? D;
      if (s.close && s.at < span.end && sEnd > span.start) shots[i] = { ...s, close: false };
    }
  }
  return shots;
}

/** Slides checked field by field (only figures she says), one at a time. */
function cleanSlides(raw: RawSlide[] | null | undefined, c: CreatorContext, said: number[], dropped: string[]): KeynoteSlide[] {
  const D = c.durationS;
  const T = timeOn(D);
  const cue = [...(c.onscreen ?? []), ...(c.board ?? [])];
  const slides: KeynoteSlide[] = [];
  for (const s of raw ?? []) {
    const start = T(s.start);
    const end = T(s.end);
    if (start < 1 || end - start < 1.2 || end - start > 6.5 || overlaps({ start, end }, cue)) continue;
    const inside = (t: unknown) => T(t) >= start && T(t) <= end;
    const label = clip(s.label, 44);
    if (s.kind === "stat") {
      const value = clip(s.value, 12);
      if (!value || !onlySaid(`${value} ${s.sub ?? ""}`, said)) {
        if (value) dropped.push(`"${value}"`);
        continue;
      }
      slides.push({ kind: "stat", start, end, label, value, ...(clip(s.suffix, 10) ? { suffix: clip(s.suffix, 10) } : {}), ...(clip(s.sub, 22) ? { sub: clip(s.sub, 22) } : {}) });
    } else if (s.kind === "bars") {
      // A bar said before the slide is up from its start; one said after it stays a dashed outline (only as a teaser).
      const bars = (s.bars ?? [])
        .filter((b) => Number.isFinite(b.value) && b.value > 0 && (T(b.at) <= end || s.ghosts))
        .map((b) => ({ label: clip(b.label, 10), value: b.value, at: Math.max(start, T(b.at)) }))
        .sort((a, b) => a.at - b.at);
      const kept = bars.filter((b) => isSaid(b.value, said) && onlySaid(b.label, said));
      bars.filter((b) => !kept.includes(b)).forEach((b) => dropped.push(b.label || String(b.value)));
      if (!kept.some((b) => b.at <= end)) continue;
      slides.push({ kind: "bars", start, end, label, bars: kept.slice(0, 4), money: Boolean(s.money), ...(clip(s.suffix, 10) ? { suffix: clip(s.suffix, 10) } : {}), ...(s.ghosts ? { ghosts: true } : {}) });
    } else if (s.kind === "trend") {
      const word = clip(s.word, 10);
      if (!word || !onlySaid(word, said)) continue;
      const tag = clip(s.tag, 20);
      slides.push({
        kind: "trend",
        start,
        end,
        label,
        word,
        direction: s.direction === "up" || s.direction === "down" ? s.direction : "flat",
        ...(tag ? { tag, tagAt: s.tag_at !== null && inside(s.tag_at) ? T(s.tag_at) : r2(start + Math.min(1.4, (end - start) / 2)) } : {}),
      });
    } else if (s.kind === "flow") {
      const nodes = (s.nodes ?? [])
        .filter((n) => clip(n.text, 20) && inside(n.at))
        .map((n) => ({ text: clip(n.text, 20), icon: iconOf(n.icon), at: T(n.at) }))
        .sort((a, b) => a.at - b.at)
        .slice(0, 3);
      if (nodes.length < 2) continue;
      slides.push({ kind: "flow", start, end, label, nodes, ...(s.done_at !== null && inside(s.done_at) ? { doneAt: T(s.done_at) } : {}) });
    }
  }
  return oneAtATime(slides, 1.2).slice(0, capFor(D, 7, graphicEvery(c)));
}

function cleanCinematic(raw: RawCinematic, c: CreatorContext, said: number[], dropped: string[]): CinematicPlan {
  const cards = cleanCards(raw.cards, c, said, dropped);
  const shots = cleanShots(raw.shots, c, cards);
  const captions = cleanCaptions(raw.captions, c, cards.map((k) => cardSpan(k, c.durationS)));
  return { shots, captions, cards };
}

/** Comparison: Cinematic's clean-up, with captions running under the cards above her head (only the closing calendar stops them). */
function cleanComparison(raw: RawCinematic, c: CreatorContext, said: number[], dropped: string[]): CinematicPlan {
  const cards = cleanCards(raw.cards, c, said, dropped);
  const shots = cleanShots(raw.shots, c, cards);
  const captions = cleanCaptions(
    raw.captions,
    c,
    cards.filter((k) => k.kind === "calendar").map((k) => cardSpan(k, c.durationS))
  );
  return { shots, captions, cards };
}

function cleanKeynote(raw: RawKeynote, c: CreatorContext, said: number[], dropped: string[]): KeynotePlan {
  const D = c.durationS;
  const T = timeOn(D);
  const kept = cleanSlides(raw.slides, c, said, dropped);
  const pillText = raw.pill ? clip(raw.pill.text, 22) : "";
  let pill: KeynotePlan["pill"];
  if (raw.pill && pillText) {
    let at = T(raw.pill.at);
    const lastSlide = kept[kept.length - 1];
    if (lastSlide && at < lastSlide.end) at = lastSlide.end;
    if (at < D - 0.6) pill = { text: pillText, at: Math.max(at, r2(D - 6)) };
    if (pill && raw.pill.look === "training") {
      // The free-training player first: from where she says to watch it, at least 1.2 s before the button.
      const floor = Math.max(1, lastSlide ? lastSlide.end : 0);
      const asked = typeof raw.pill.from === "number" && raw.pill.from >= 0 ? T(raw.pill.from) : r2(pill.at - 2);
      const from = r2(Math.max(floor, Math.min(asked, pill.at - 1.8), pill.at - 4));
      const title = clipWords(raw.pill.title ?? "", 36).replace(/^["“']+|["”']+$/g, "") || "Free training";
      if (pill.at - from >= 1.2) pill = { text: clipWords(raw.pill.text, 24) || pillText, at: pill.at, look: "training", title, from };
    }
  }
  const blocked = [...kept, ...(pill ? [{ start: pill.from ?? pill.at, end: D + 1 }] : [])];
  const captions = cleanCaptions(raw.captions, c, blocked);
  const punches = oneAtATime(
    (raw.punches ?? [])
      .map((p) => ({ start: T(p.start), end: T(Math.min(p.end, p.start + 2.5)) }))
      .filter((p) => p.end - p.start >= 0.4 && !overlaps(p, blocked) && !overlaps(p, c.board ?? [])),
    0.4
  ).slice(0, capFor(D, 14, punchEvery(c)));
  return { captions, punches, slides: kept, ...(pill ? { pill } : {}) };
}

/** The mix: cards and slides one at a time across both (a card under a slide gives way; nothing after the calendar). */
function cleanMix(raw: RawMix, c: CreatorContext, said: number[], dropped: string[]): MixPlan {
  const D = c.durationS;
  const all = cleanCards(raw.cards, c, said, dropped);
  const calendar = all.find((k) => k.kind === "calendar");
  const slides = cleanSlides(raw.slides, c, said, dropped).filter((s) => !calendar || s.end <= calendar.start + 0.01);
  const cards = all.filter((k) => k.kind === "calendar" || !overlaps(k, slides));
  const shots = cleanShots(raw.shots, c, cards);
  const captions = cleanCaptions(raw.captions, c, [...cards.map((k) => cardSpan(k, D)), ...slides]);
  return { shots, captions, cards, slides };
}

/** `alsoSaid`: figures to keep though she doesn't say them (a revision keeps the ones already on screen, typed by hand in ✎ Edit cards). */
function finish(style: CreatorStyle, raw: RawPlan, c: CreatorContext, title: TitleAsk, alsoSaid: number[] = []): CreatorResult {
  const said = [...saidFigures(c.words, c.lines.map((l) => l.line)), ...alsoSaid];
  const dropped: string[] = [];
  const plan: CreatorPlan =
    style === "cinematic"
      ? { style, cinematic: cleanCinematic(raw as RawCinematic, c, said, dropped) }
      : style === "comparison"
        ? { style, comparison: cleanComparison(raw as RawCinematic, c, said, dropped) }
        : style === "keynote"
        ? { style, keynote: cleanKeynote(raw as RawKeynote, c, said, dropped) }
          : { style, mix: cleanMix(raw as RawMix, c, said, dropped) };
  const titleText =
    title.mode === "text" ? title.text : title.mode === "write" ? clip(raw.title, TITLE_MAX).replace(/[\u{1F300}-\u{1FAFF}]/gu, "").trim() || null : null;
  const notes = [
    (raw.notes ?? "").trim(),
    dropped.length ? `I left out ${[...new Set(dropped)].slice(0, 3).join(", ")}: she doesn't say ${dropped.length === 1 ? "that figure" : "those figures"}.` : "",
  ]
    .filter(Boolean)
    .join(" ");
  return {
    plan,
    title: titleText,
    swaps: Array.isArray(raw.swaps) ? raw.swaps.filter((x) => x.find?.trim() && x.replace?.trim()).slice(0, 20) : [],
    notes,
  };
}

// ---------------------------------------------------------------- long videos, planned in parts

/**
 * A VSL runs for minutes: one plan for all of it is too much to write in one
 * go (it would run past the time a request has), so a video longer than
 * LONG_S is planned in parts of about PART_S seconds, side by side, split on
 * sentence ends. The parts are joined and cleaned up as one plan (one
 * graphic at a time, whips apart, the CTA last), so the seams don't show.
 */
export interface Part {
  start: number;
  end: number;
  index: number;
  count: number;
}
const LONG_S = 100;
const PART_S = 75;
/**
 * A VSL at the ad's pace (Dec 7 2026) is planned in ad-sized parts: a 75 s
 * part with a card every 10–15 s came back cut off ("The plan came back cut
 * off"), so each part is about as much as one ad.
 */
const VSL_LONG_S = 60;
const VSL_PART_S = 45;
/** Parts asked at once. */
const PARTS_AT_ONCE = 8;

const endsSentence = (w: CaptionWord | undefined) => Boolean(w && /[.!?]["”’)]?$/.test(w.display ?? ""));

/** Where a long video is split: about every PART_S seconds, on a sentence end (or a pause) near there. One part for a short one. */
export function planParts(words: CaptionWord[], durationS: number, vsl = false): Part[] {
  const D = durationS;
  if (D <= (vsl ? VSL_LONG_S : LONG_S)) return [{ start: 0, end: D, index: 0, count: 1 }];
  const n = Math.ceil(D / (vsl ? VSL_PART_S : PART_S));
  const cuts: number[] = [];
  for (let k = 1; k < n; k++) {
    const target = (D * k) / n;
    let best: number | null = null;
    let score = Infinity;
    for (let i = 1; i < words.length; i++) {
      const at = words[i].start;
      if (Math.abs(at - target) > 15 || at <= (cuts[cuts.length - 1] ?? 0) + 20 || at >= D - 20) continue;
      const pause = Math.max(0, at - words[i - 1].end);
      const x = Math.abs(at - target) - (endsSentence(words[i - 1]) ? 20 : 0) - Math.min(1, pause) * 10;
      if (x < score) {
        score = x;
        best = at;
      }
    }
    const cut = r2(best ?? target);
    if (cut > (cuts[cuts.length - 1] ?? 0) + 20 && cut < D - 20) cuts.push(cut);
  }
  const edges = [0, ...cuts, D];
  return edges.slice(0, -1).map((start, i) => ({ start, end: edges[i + 1], index: i, count: edges.length - 1 }));
}

/** What a part is told about where it sits. */
function partAsk(style: CreatorStyle, part: Part, D: number): string {
  const last = part.index === part.count - 1;
  return [
    `This video is planned in ${part.count} parts, side by side. You plan part ${part.index + 1} of ${part.count}: ${t2(part.start)}–${t2(part.end)} s of ${t2(D)} s. Everything you return starts inside it; the other parts are planned with the same rules and joined to yours.`,
    style === "keynote" ? "" : `The first shot of this part is at ${t2(part.start)} s.`,
    part.index > 0 ? 'Title: return "" (the first part has it).' : "",
    last
      ? style === "keynote"
        ? "This is the last part: the closing pill is yours."
        : "This is the last part: the calendar CTA is yours."
      : style === "keynote"
        ? 'The closing pill is in the last part: return pill text "" and at -1.'
        : "The calendar CTA is in the last part: no calendar card here.",
  ]
    .filter(Boolean)
    .join(" ");
}

const startsIn = (t: unknown, part: Part, first: boolean) => typeof t === "number" && t >= (first ? -1 : part.start) && t < part.end;

/** The parts' plans as one raw plan: each part keeps what starts inside it; the CTA comes from the last part, the title from the first. */
export function mergeParts(style: CreatorStyle, parts: { part: Part; raw: RawPlan }[]): RawPlan {
  const pick = <T,>(key: string, at: (x: T) => unknown, keep: (x: T, last: boolean) => boolean = () => true): T[] =>
    parts.flatMap(({ part, raw }) => {
      const list = (raw as unknown as Record<string, T[] | null | undefined>)[key] ?? [];
      return list.filter((x) => startsIn(at(x), part, part.index === 0) && keep(x, part.index === part.count - 1));
    });
  const first = parts.find((p) => p.part.index === 0)?.raw ?? parts[0].raw;
  const last = parts.find((p) => p.part.index === p.part.count - 1)?.raw ?? parts[parts.length - 1].raw;
  const swaps = parts.flatMap((p) => (Array.isArray(p.raw.swaps) ? p.raw.swaps : []));
  const common: RawCommon = {
    title: first.title,
    swaps: swaps.filter((x, i) => swaps.findIndex((y) => y.find === x.find && y.replace === x.replace) === i),
    notes: parts
      .map((p) => (p.raw.notes ?? "").trim())
      .filter(Boolean)
      .slice(0, 3)
      .join(" "),
  };
  const shots = pick<CreatorShot>("shots", (x) => x.at);
  const captions = pick<RawCinematic["captions"][number]>("captions", (x) => x.from);
  const cards = pick<RawCard>("cards", (x) => x.start, (x, isLast) => x.kind !== "calendar" || isLast);
  const slides = pick<RawSlide>("slides", (x) => x.start);
  if (style === "cinematic" || style === "comparison") return { ...common, shots, captions, cards } as RawCinematic;
  if (style === "mix") return { ...common, shots, captions, cards, slides } as RawMix;
  const pill = (last as RawKeynote).pill;
  return { ...common, captions, punches: pick<{ start: number; end: number }>("punches", (x) => x.start), slides, pill: pill && pill.text ? pill : null } as RawKeynote;
}

/** Each part planned (at most PARTS_AT_ONCE at a time), in order. */
async function eachPart<T>(parts: Part[], run: (part: Part) => Promise<T>): Promise<T[]> {
  const out: T[] = new Array(parts.length);
  let next = 0;
  const lane = async () => {
    while (next < parts.length) {
      const i = next++;
      out[i] = await run(parts[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(PARTS_AT_ONCE, parts.length) }, lane));
  return out;
}

/** Plan a new-way edit from the words (a long video in parts). */
export async function proposeCreatorPlan(c: CreatorContext, title: TitleAsk): Promise<CreatorResult> {
  const ask = `Plan the ${c.style} edit for this cut.`;
  const parts = planParts(c.words, c.durationS, isVsl(c));
  if (parts.length === 1) {
    const raw = await callPlanner(c.style, `${contextText(c, title)}\n\n${ask}`, c.firm, isVsl(c));
    return finish(c.style, raw, c, title);
  }
  const raws = await eachPart(parts, (part) =>
    callPlanner(c.style, `${contextText(c, part.index === 0 ? title : { mode: "none" }, part)}\n\n${partAsk(c.style, part, c.durationS)}\n\n${ask}`, c.firm, isVsl(c), true)
  );
  return finish(c.style, mergeParts(c.style, parts.map((part, i) => ({ part, raw: raws[i] }))), c, title);
}

/** Cards as Claude writes them (snake_case fields, nulls where empty). */
const rawCards = (cards: CinematicCard[]) =>
  cards.map((k) => ({
    kind: k.kind,
    start: k.start,
    end: k.end,
    title: k.kind === "people" ? k.title : k.kind === "calendar" ? (k.title ?? "") : "",
    chip: k.kind === "people" ? (k.chip ?? "") : "",
    people_at: k.kind === "people" ? k.at : [],
    icon: k.kind === "big" || k.kind === "counter" ? k.icon : "star",
    label: k.kind === "big" || k.kind === "check" ? k.label : "",
    text: k.kind === "big" || k.kind === "check" ? k.text : "",
    steps: k.kind === "counter" ? k.steps : [],
    prefix: k.kind === "counter" ? (k.prefix ?? "") : "",
    badge: k.kind === "counter" ? (k.badge ?? "") : "",
    badge_at: k.kind === "counter" ? (k.badgeAt ?? -1) : -1,
    tap_at: k.kind === "calendar" ? k.tapAt : -1,
    button: k.kind === "calendar" ? k.button : "",
    button_at: k.kind === "calendar" ? k.buttonAt : -1,
    look: k.kind === "calendar" ? (k.look ?? "calendar") : "",
  }));

/** Slides as Claude writes them. */
const rawSlides = (slides: KeynoteSlide[]) =>
  slides.map((x) => ({
    kind: x.kind,
    start: x.start,
    end: x.end,
    label: x.label,
    value: x.kind === "stat" ? x.value : "",
    suffix: x.kind === "stat" || x.kind === "bars" ? (x.suffix ?? "") : "",
    sub: x.kind === "stat" ? (x.sub ?? "") : "",
    bars: x.kind === "bars" ? x.bars : [],
    money: x.kind === "bars" ? x.money : false,
    ghosts: x.kind === "bars" ? Boolean(x.ghosts) : false,
    word: x.kind === "trend" ? x.word : "",
    direction: x.kind === "trend" ? x.direction : "flat",
    tag: x.kind === "trend" ? (x.tag ?? "") : "",
    tag_at: x.kind === "trend" ? (x.tagAt ?? -1) : -1,
    nodes: x.kind === "flow" ? x.nodes : [],
    done_at: x.kind === "flow" ? (x.doneAt ?? -1) : -1,
  }));

const rawShots = (shots: CreatorShot[]) => shots.map((s) => ({ at: s.at, close: s.close, whip: Boolean(s.whip) }));
const rawCaptions = (captions: TwoTierCaption[] | undefined) => (captions ?? []).map((x) => ({ from: x.from, to: x.to, split: x.split ?? -1, whip: Boolean(x.whip) }));

/** A plan as Claude writes it, for a revision. */
function asRaw(plan: CreatorPlan): object {
  if (plan.style === "comparison") {
    const p = plan.comparison;
    return { shots: rawShots(p.shots), captions: rawCaptions(p.captions), cards: rawCards(p.cards) };
  }
  if (plan.style === "cinematic") {
    const p = plan.cinematic;
    return { shots: rawShots(p.shots), captions: rawCaptions(p.captions), cards: rawCards(p.cards) };
  }
  if (plan.style === "mix") {
    const p = plan.mix;
    return { shots: rawShots(p.shots), captions: rawCaptions(p.captions), cards: rawCards(p.cards), slides: rawSlides(p.slides) };
  }
  const p = plan.keynote;
  return {
    captions: rawCaptions(p.captions).map(({ whip: _w, ...x }) => (void _w, x)),
    punches: p.punches,
    slides: rawSlides(p.slides),
    pill: p.pill
      ? { text: p.pill.text, at: p.pill.at, look: p.pill.look ?? "button", title: p.pill.title ?? "", from: p.pill.from ?? -1 }
      : { text: "", at: -1, look: "button", title: "", from: -1 },
  };
}

const ABOUT_TITLE = /\b(title|banner|headline)\b/i;

/** Change a new-way edit in plain words: the complete plan back with only that change. */
export async function reviseCreatorPlan(c: CreatorContext, current: CreatorPlan, currentTitle: string | null, note: string): Promise<CreatorResult> {
  const titleLine = `Current title: ${currentTitle ? `"${currentTitle}"` : "none"}. Return it unchanged in title unless the note is about the title (then the new title, or "" to take it off).`;
  const parts = planParts(c.words, c.durationS, isVsl(c));
  let raw: RawPlan;
  if (parts.length === 1) {
    const content = [
      contextText(c, { mode: "none" }),
      titleLine,
      `Current plan (JSON):\n${JSON.stringify(asRaw(current))}`,
      `The user's requested change: ${note}`,
      "Return the complete plan with only that change made. Keep every time you weren't asked to change.",
    ].join("\n\n");
    raw = await callPlanner(c.style, content, c.firm, isVsl(c));
  } else {
    // A long video: every part sees the whole plan and the note, and returns its own part with the change made where it falls.
    const plan = JSON.stringify(asRaw(current));
    const raws = await eachPart(parts, (part) =>
      callPlanner(
        c.style,
        [
          contextText(c, { mode: "none" }, part),
          partAsk(c.style, part, c.durationS),
          part.index === 0 ? titleLine : "",
          `Current plan for the whole video (JSON):\n${plan}`,
          `The user's requested change: ${note}`,
          `Return the complete plan for your part (${t2(part.start)}–${t2(part.end)} s) with only that change made where it falls in your part — a change elsewhere in the video means your part comes back as it is. Keep every time you weren't asked to change.`,
        ]
          .filter(Boolean)
          .join("\n\n"),
        c.firm,
        isVsl(c),
        true
      )
    );
    raw = mergeParts(c.style, parts.map((part, i) => ({ part, raw: raws[i] })));
  }
  const returned = clip(raw.title, TITLE_MAX);
  // The title only changes when the note is about it.
  const title: TitleAsk = !ABOUT_TITLE.test(note)
    ? currentTitle
      ? { mode: "text", text: currentTitle }
      : { mode: "none" }
    : returned
      ? { mode: "text", text: returned }
      : { mode: "none" };
  const result = finish(c.style, raw, c, title, figuresOnScreen(current));
  return { ...result, plan: keepHandSpots(result.plan, current) };
}

/**
 * Every figure on screen in a plan (Dec 11 2026). The plan's own figures
 * passed the "she says it" check already, or were typed by hand in ✎ Edit
 * cards — so a revision keeps them instead of dropping a typed figure she
 * doesn't say.
 */
function figuresOnScreen(plan: CreatorPlan): number[] {
  const out: number[] = [];
  const text = (...t: (string | undefined)[]) => t.forEach((x) => x && out.push(...numbersIn(x)));
  const cards: CinematicCard[] =
    plan.style === "cinematic" ? plan.cinematic.cards : plan.style === "comparison" ? plan.comparison.cards : plan.style === "mix" ? plan.mix.cards : [];
  const slides: KeynoteSlide[] = plan.style === "keynote" ? plan.keynote.slides : plan.style === "mix" ? plan.mix.slides : [];
  for (const k of cards) {
    if (k.kind === "people") text(k.title, k.chip);
    else if (k.kind === "big" || k.kind === "check") text(k.label, k.text);
    else if (k.kind === "counter") {
      k.steps.forEach((s) => (text(s.label), out.push(s.value)));
      text(k.badge);
    } else text(k.button, k.title);
  }
  for (const s of slides) {
    if (s.kind === "stat") text(s.label, s.value, s.suffix, s.sub);
    else if (s.kind === "bars") {
      text(s.label, s.suffix);
      s.bars.forEach((b) => (text(b.label), out.push(b.value)));
    } else if (s.kind === "trend") text(s.label, s.word, s.tag);
    else {
      text(s.label);
      s.nodes.forEach((n) => text(n.text));
    }
  }
  if (plan.style === "keynote" && plan.keynote.pill) text(plan.keynote.pill.text, plan.keynote.pill.title);
  return out.filter((n) => Number.isFinite(n));
}

/**
 * A Comparison edit's cards placed or sized by hand (✥ Move things), carried
 * onto the revised plan: each goes to the new card of the same kind starting
 * within 0.5 s of the old one. Every other style comes back as it is.
 */
export function keepHandSpots(next: CreatorPlan, before: CreatorPlan): CreatorPlan {
  if (next.style !== "comparison" || before.style !== "comparison") return next;
  const old = before.comparison.cards.filter((k) => k.spot || k.size !== undefined);
  if (!old.length) return next;
  const taken = new Set<ComparisonCard>();
  const cards = next.comparison.cards.map((k) => {
    const was = old.find((o) => !taken.has(o) && o.kind === k.kind && Math.abs(o.start - k.start) < 0.5);
    if (!was) return k;
    taken.add(was);
    return { ...k, ...(was.spot ? { spot: was.spot } : {}), ...(was.size !== undefined ? { size: was.size } : {}) };
  });
  return { ...next, comparison: { ...next.comparison, cards } };
}

/** The clean-up alone, without asking Claude (tests, and replaying a stored raw plan): Claude's raw plan → what the rigs draw. */
export function planFromRaw(style: CreatorStyle, raw: unknown, c: CreatorContext, title: TitleAsk): CreatorResult {
  return finish(style, raw as RawPlan, c, title);
}

/**
 * Your own video's answers (the Remotion tab's questions, Dec 7 2026), kept
 * to in code whatever the plan says: no cards or slides ("just captions and
 * the camera"), and no closing call to action.
 */
export function keepToAnswers(plan: CreatorPlan, o: { graphics: boolean; cta: boolean }): CreatorPlan {
  if (o.graphics && o.cta) return plan;
  const keepCard = (k: CinematicCard) => (k.kind === "calendar" ? o.cta : o.graphics);
  if (plan.style === "cinematic") return { style: "cinematic", cinematic: { ...plan.cinematic, cards: plan.cinematic.cards.filter(keepCard) } };
  if (plan.style === "comparison") return { style: "comparison", comparison: { ...plan.comparison, cards: plan.comparison.cards.filter(keepCard) } };
  if (plan.style === "mix") return { style: "mix", mix: { ...plan.mix, cards: plan.mix.cards.filter(keepCard), slides: o.graphics ? plan.mix.slides : [] } };
  const { pill, ...k } = plan.keynote;
  return { style: "keynote", keynote: { ...k, slides: o.graphics ? k.slides : [], ...(o.cta && pill ? { pill } : {}) } };
}
