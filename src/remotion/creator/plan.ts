/**
 * The "new way" edits (Dec 4 2026, Marcel: "Let's have both versions going
 * forward … before rendering the video it should ask: old way or new way").
 * Two creator-style looks, made from the same talking-head cut:
 *
 *   cinematic — dark and warm, everything over the presenter: two-tier
 *               kinetic captions, a wide and a close "camera" with
 *               motion-blur whips, frosted-glass cards, a calendar that turns
 *               into the CTA.
 *   keynote   — the presenter stays clean (hard punch-ins), and numbers or
 *               ideas cut away to bright full-screen slides: a white sheet
 *               tilted in 3D, huge type, charts that build.
 *   mix       — Cinematic over the presenter (camera, glass cards, the
 *               calendar CTA) with Keynote's slides for the numbers and the
 *               big ideas (Marcel picked it from a draft, Dec 4 2026).
 * All three share the two-tier kinetic captions.
 *
 * Claude writes the plan from the words (lib/creative-studio/creator-edit.ts);
 * the rigs in this folder draw it, and place the sound effects themselves.
 * Shared by the portal and the Remotion bundle: relative imports only.
 * All times are seconds on the cut's timeline.
 */

import type { Anchor, CaptionWord } from "../types";

export type CreatorStyle = "cinematic" | "keynote" | "mix" | "comparison";

/** Icons the cards and slides can carry (drawn as SVG in icons.tsx). */
export const CREATOR_ICONS = ["doc", "money", "clock", "moon", "people", "chart", "calendar", "check", "alert", "phone", "play", "star"] as const;
export type CreatorIcon = (typeof CREATOR_ICONS)[number];

// ---------------------------------------------------------------- cinematic

/** One "camera": the cut as shot (wide) or a crop on the presenter (close), from `at` until the next shot. */
export interface CreatorShot {
  at: number;
  close: boolean;
  /** Enter with a motion-blur whip (and a whoosh). */
  whip?: boolean;
}

/**
 * One caption: the words that start inside [from, to). Words before `split`
 * are the small white setup line; from `split` on, the big punchline. No
 * split = all of it is the big line (a short callout).
 */
export interface TwoTierCaption {
  from: number;
  to: number;
  split?: number;
  /** Slides in sideways with the shot's whip. */
  whip?: boolean;
}

interface CardBase {
  start: number;
  end: number;
}

/** A team, clients, people: a row of avatars that pop in on the words. */
export interface PeopleCard extends CardBase {
  kind: "people";
  title: string;
  chip?: string;
  /** When each avatar pops in (3–6 of them). */
  at: number[];
}

/** A short thing worth seeing big ("2:47 AM" for lying awake): icon, small label, big text. */
export interface BigCard extends CardBase {
  kind: "big";
  icon: CreatorIcon;
  label: string;
  text: string;
}

/** A number she says, counting up as she says each step. */
export interface CounterCard extends CardBase {
  kind: "counter";
  icon: CreatorIcon;
  steps: { at: number; label: string; value: number }[];
  /** "$" for money. */
  prefix?: string;
  /** A small chip ("per plan") from `badgeAt`. */
  badge?: string;
  badgeAt?: number;
}

/** The qualifier: a white pill with a check. */
export interface CheckCard extends CardBase {
  kind: "check";
  label: string;
  text: string;
}

/** The booking CTA: a calendar, a cursor taps a date, it turns into a button. */
export interface CalendarCard extends CardBase {
  kind: "calendar";
  /** The month shown ("December") and the weekday its 1st falls on (0 = Monday). */
  month: string;
  firstWeekday: number;
  /** The date the cursor taps. */
  pick: number;
  tapAt: number;
  button: string;
  buttonAt: number;
  /**
   * Dec 8 2026 (Marcel: for the free-training CTA, "instead of the calendar
   * … a banner of watching … pressing play"): "training" = a video player
   * with the training's title; the cursor presses play at `tapAt`, and it
   * turns into the same button at `buttonAt`. Absent = the calendar.
   */
  look?: "training";
  /** The training's name on the player (look "training"). */
  title?: string;
}

export type CinematicCard = PeopleCard | BigCard | CounterCard | CheckCard | CalendarCard;

export interface CinematicPlan {
  shots: CreatorShot[];
  captions: TwoTierCaption[];
  cards: CinematicCard[];
}

// ---------------------------------------------------------------- comparison

/**
 * Comparison (Dec 8 2026). Marcel: a comparison ad, "the difference between a
 * 1 million dollar firm and the 10 million dollar firm … more so like the
 * cinematic edit but … the card for the 1 million and the 10 million to show
 * above her head … the ability to edit the size of the card" — its own style,
 * Cinematic and Mix untouched. Cinematic's camera, captions and cards, with
 * every card above her head (the closing calendar stays on her chest), each
 * one movable and sizable on its own (✥ Move things).
 */
export interface CardSpot {
  /** Placed by hand: the card's centre, fractions of the frame. (Not `at`: a people card's `at` is its pop-in times.) */
  spot?: Anchor;
  /** Sized by hand, against its usual size (comparisonSizeOf). */
  size?: number;
  /** Captions keep running while it's up (Card timing's "Still show captions"). Absent = captionsUnderCard's default. */
  captions?: boolean;
}
export type ComparisonCard = CinematicCard & CardSpot;

export interface ComparisonPlan {
  shots: CreatorShot[];
  captions: TwoTierCaption[];
  cards: ComparisonCard[];
}

/** Above her head: the spot's centre (fractions of the frame), vertical and 16:9. */
export const HEAD_SPOT = { tall: { x: 0.5, y: 0.235 }, wide: { x: 0.5, y: 0.2 } } as const;
/** On her chest, where Cinematic puts every card (fractions of the frame). */
export const CHEST_SPOT = { tall: { x: 0.5, y: 1120 / 1920 }, wide: { x: 0.5, y: 660 / 1080 } } as const;
/** A card above her head is this size unless sized by hand. */
export const HEAD_CARD_SIZE = 0.78;
/**
 * Captions keep running while this card is up (Dec 8 2026, Marcel: "if the
 * cards are above her head on the comparison the captions should still show
 * too"): as set in Card timing, else yes above her head, no on her chest (the
 * closing calendar, or a card put there by hand).
 */
export const captionsUnderCard = (k: Pick<ComparisonCard, "kind" | "spot" | "captions">) => k.captions ?? (k.kind !== "calendar" && (!k.spot || k.spot.y < 0.45));

/** A comparison card's size: by hand, else 78% above her head (the calendar on her chest, 100%). */
export const comparisonSizeOf = (k: Pick<ComparisonCard, "kind" | "size">) => k.size ?? (k.kind === "calendar" ? 1 : HEAD_CARD_SIZE);

// ---------------------------------------------------------------- keynote

/** A big statement: label, huge value, an inline suffix ("/return") and a line under it ("a year"). */
export interface StatSlide extends CardBase {
  kind: "stat";
  label: string;
  value: string;
  suffix?: string;
  sub?: string;
}

/** A bar chart that builds as she says each figure; the headline counts to the newest bar. */
export interface BarsSlide extends CardBase {
  kind: "bars";
  label: string;
  bars: { label: string; value: number; at: number }[];
  money: boolean;
  suffix?: string;
  /** Dashed outlines where the bars still to come will be. */
  ghosts?: boolean;
}

/** One big word over a line that runs flat, up or down ("Flat." / "Breaking even"). */
export interface TrendSlide extends CardBase {
  kind: "trend";
  label: string;
  word: string;
  direction: "flat" | "up" | "down";
  tag?: string;
  tagAt?: number;
}

/** Two or three steps joined by a line ("First ad" → "Booked call"). */
export interface FlowSlide extends CardBase {
  kind: "flow";
  label: string;
  nodes: { text: string; icon: CreatorIcon; at: number }[];
  /** A green check on the last step. */
  doneAt?: number;
}

export type KeynoteSlide = StatSlide | BarsSlide | TrendSlide | FlowSlide;

export interface KeynotePlan {
  /**
   * The same two-tier captions as Cinematic (Dec 4 2026: "all of it to look
   * exactly like in the draft"). Absence = made from the words (autoTwoTier).
   */
  captions?: TwoTierCaption[];
  /** Hard punch-ins on the presenter. */
  punches: { start: number; end: number }[];
  slides: KeynoteSlide[];
  /**
   * The closing label over the presenter ("Watch it below"), from `at` to the end.
   * look "training" (Dec 8 2026): first the free-training player from `from`
   * (the cursor presses play), turning into the button at `at`.
   */
  pill?: { text: string; at: number; look?: "training"; title?: string; from?: number };
}

// ---------------------------------------------------------------- mix

/** Cinematic's camera, captions and cards, with Keynote's slides — one graphic at a time across both. */
export interface MixPlan {
  shots: CreatorShot[];
  captions: TwoTierCaption[];
  cards: CinematicCard[];
  slides: KeynoteSlide[];
}

export type CreatorPlan =
  | { style: "comparison"; comparison: ComparisonPlan }
  | { style: "cinematic"; cinematic: CinematicPlan }
  | { style: "keynote"; keynote: KeynotePlan }
  | { style: "mix"; mix: MixPlan };

// ---------------------------------------------------------------- shared helpers

/** $800 · $15K · $50K · $1.5M — how a figure reads on a chart. */
export function compact(value: number, money: boolean): string {
  const sign = money ? "$" : "";
  const abs = Math.abs(value);
  const trim = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1).replace(/\.0$/, ""));
  if (abs >= 1e9) return `${sign}${trim(value / 1e9)}B`;
  if (abs >= 1e6) return `${sign}${trim(value / 1e6)}M`;
  if (abs >= 1e4) return `${sign}${trim(Math.round(value / 100) / 10)}K`;
  return `${sign}${Math.round(value).toLocaleString("en-US")}`;
}

/** $15,000 — a figure in full. */
export const full = (value: number, prefix = "") => `${prefix}${Math.round(value).toLocaleString("en-US")}`;

/**
 * Two-tier captions made from the words alone (no plan): a phrase ends at
 * punctuation, a pause or seven words; its last few words are the big line.
 * Words inside `blocked` (cards, slides) get none.
 */
export function autoTwoTier(words: CaptionWord[], shown: string[], blocked: { start: number; end: number }[] = []): TwoTierCaption[] {
  const out: TwoTierCaption[] = [];
  let run: number[] = [];
  const close = () => {
    if (!run.length) return;
    const n = run.length;
    const big = n <= 3 ? 0 : Math.max(2, Math.round(n * 0.45));
    const last = words[run[n - 1]];
    out.push({ from: words[run[0]].start, to: Math.round((last.end + 0.01) * 100) / 100, ...(big ? { split: words[run[n - big]].start } : {}) });
    run = [];
  };
  words.forEach((w, i) => {
    if (blocked.some((b) => w.start >= b.start && w.start < b.end)) {
      close();
      return;
    }
    const prev = words[i - 1];
    if (run.length && (run.length >= 7 || (prev && w.start - prev.end > 0.35))) close();
    run.push(i);
    if (/[.,?!]$/.test(shown[i] ?? "")) close();
  });
  close();
  for (let i = 0; i < out.length - 1; i++) out[i] = { ...out[i], to: Math.min(out[i].to, out[i + 1].from) };
  return out;
}
