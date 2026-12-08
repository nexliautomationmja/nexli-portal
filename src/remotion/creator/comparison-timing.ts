import type { CaptionWord } from "../types";
import { autoTwoTier, type ComparisonCard, type ComparisonPlan, type CreatorShot, type TwoTierCaption } from "./plan";

/**
 * When a Comparison card shows, and showing one again (Dec 8 2026). Marcel:
 * "I need to be able to pick when it shows up and if I need it to reappear
 * and also for how long", "duplicate it up to 5 times". Pure, so the page's
 * live preview and the server's save do exactly the same thing. Comparison
 * only: no other style's cards are timed here.
 */

/** One showing: the card it shows (its index in the plan) and when. */
export interface CardShowing {
  from: number;
  start: number;
  end: number;
}

/** Copies of one card on top of its first showing ("duplicate it up to 5 times"). */
export const MAX_COPIES = 5;
export const MIN_SHOW_S = 0.5;
export const MAX_SHOW_S = 30;

const r2 = (n: number) => Math.round(n * 100) / 100;

/** "0:09.9" */
export function clockOf(t: number): string {
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${m}:${s < 10 ? "0" : ""}${s.toFixed(1)}`;
}

/** A card in a few words, for messages. */
export function cardWords(k: ComparisonCard): string {
  if (k.kind === "big" || k.kind === "check") return `the "${k.text}" card`;
  if (k.kind === "counter") {
    const last = k.steps[k.steps.length - 1];
    return last ? `the ${k.prefix ?? ""}${Math.round(last.value).toLocaleString("en-US")} card` : "the counter";
  }
  if (k.kind === "people") return `the "${k.title}" card`;
  return "the closing button";
}

/** What a card says, without when or where: copies of one card share it (for the 5-copy limit). */
export function cardKey(k: ComparisonCard): string {
  const { start: _s, end: _e, spot: _p, size: _z, ...rest } = k;
  void _s;
  void _e;
  void _p;
  void _z;
  if (rest.kind === "counter") {
    const { badgeAt: _b, ...c } = rest;
    void _b;
    return JSON.stringify({ ...c, steps: c.steps.map((x) => [x.label, x.value]) });
  }
  if (rest.kind === "people") return JSON.stringify({ ...rest, at: rest.at.length });
  return JSON.stringify(rest);
}

/** The plan's cards as showings, one each (the closing calendar isn't timed here). */
export function showingsOf(plan: ComparisonPlan): CardShowing[] {
  return plan.cards.flatMap((k, i) => (k.kind === "calendar" ? [] : [{ from: i, start: k.start, end: k.end }]));
}

/**
 * A card at another time and length: its own beats (a counter's steps and
 * badge, people popping in) keep their places in it, stretched or squeezed
 * to the new length.
 */
function placeCard(k: ComparisonCard, start: number, end: number): ComparisonCard {
  const was = Math.max(0.01, k.end - k.start);
  const map = (t: number) => r2(Math.min(end - 0.2, Math.max(start + 0.05, start + ((t - k.start) / was) * (end - start))));
  if (k.kind === "counter") return { ...k, start, end, steps: k.steps.map((s) => ({ ...s, at: map(s.at) })), ...(k.badgeAt !== undefined ? { badgeAt: map(k.badgeAt) } : {}) };
  if (k.kind === "people") return { ...k, start, end, at: k.at.map(map) };
  return { ...k, start, end };
}

/**
 * The cards at the times picked (each showing is a copy of a card in the
 * plan, so a card can show again), checked: at least half a second, inside
 * the video, before the closing button, never two at once, at most 5 copies
 * of a card. The captions follow: none while a card is up, and the words a
 * card no longer covers get captions of their own. Returns the new plan or a
 * plain reason.
 */
export function retimeComparison(
  plan: ComparisonPlan,
  showings: CardShowing[],
  words: CaptionWord[],
  durationS: number
): { plan: ComparisonPlan } | { error: string } {
  const D = durationS;
  const calendar = plan.cards.find((k) => k.kind === "calendar");
  const timed: { card: ComparisonCard; src: ComparisonCard }[] = [];
  const count = new Map<string, number>();
  for (const s of showings) {
    const src = plan.cards[s.from];
    if (!src || src.kind === "calendar") continue;
    const key = cardKey(src);
    count.set(key, (count.get(key) ?? 0) + 1);
    if ((count.get(key) ?? 0) > MAX_COPIES + 1) return { error: `${cap(cardWords(src))} can show at most ${MAX_COPIES + 1} times (the first plus ${MAX_COPIES} copies).` };
    if (!Number.isFinite(s.start) || !Number.isFinite(s.end)) return { error: `Type when ${cardWords(src)} shows, like 0:12.5.` };
    const start = r2(Math.max(0, s.start));
    const end = r2(Math.min(D, s.end));
    if (start >= D - MIN_SHOW_S) return { error: `${cap(cardWords(src))} starts at ${clockOf(start)}, past the end of the video (${clockOf(D)}).` };
    if (end - start < MIN_SHOW_S - 0.001) return { error: `${cap(cardWords(src))} at ${clockOf(start)} needs to show for at least half a second.` };
    if (end - start > MAX_SHOW_S) return { error: `${cap(cardWords(src))} at ${clockOf(start)} can show for at most ${MAX_SHOW_S} seconds.` };
    if (calendar && end > calendar.start + 0.01) return { error: `${cap(cardWords(src))} at ${clockOf(start)} has to end before the closing button comes up (${clockOf(calendar.start)}).` };
    timed.push({ card: placeCard(src, start, end), src });
  }
  timed.sort((a, b) => a.card.start - b.card.start);
  for (let i = 1; i < timed.length; i++) {
    const a = timed[i - 1].card;
    const b = timed[i].card;
    if (b.start < a.end - 0.01)
      return { error: `${cap(cardWords(a))} (${clockOf(a.start)}–${clockOf(a.end)}) and ${cardWords(b)} (${clockOf(b.start)}) would be up at the same time. Move one so they don't overlap.` };
  }
  const cards = [...timed.map((t) => t.card), ...(calendar ? [calendar] : [])];
  return { plan: { ...plan, cards, shots: wideUnder(plan.shots, cards, D), captions: captionsAround(plan.captions, plan.cards, cards, words, D) } };
}

/** The camera stays wide while a card is up (as the editor plans it), so a card moved or shown again never sits on her pushed-in face. */
function wideUnder(shots: CreatorShot[], cards: ComparisonCard[], D: number): CreatorShot[] {
  let changed = false;
  const out = shots.map((s, i) => {
    const sEnd = shots[i + 1]?.at ?? D;
    if (!s.close || !cards.some((k) => s.at < (k.kind === "calendar" ? D + 1 : k.end) && sEnd > k.start)) return s;
    changed = true;
    return { ...s, close: false };
  });
  return changed ? out : shots;
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * The captions with the cards where they are now: any under a card come off,
 * and only the words that lost their cover (a card moved off them, or their
 * caption came off) get captions made from the words. Everything else stays.
 */
function captionsAround(captions: TwoTierCaption[], before: ComparisonCard[], cards: ComparisonCard[], words: CaptionWord[], D: number): TwoTierCaption[] {
  const spanOf = (k: ComparisonCard) => ({ start: k.start, end: k.kind === "calendar" ? D + 1 : k.end });
  const under = (t: number, list: { start: number; end: number }[]) => list.some((s) => t >= s.start && t < s.end);
  const now = cards.map(spanOf);
  const was = before.map(spanOf);
  const kept = captions.filter((c) => !now.some((s) => c.from < s.end && c.to > s.start));
  const dropped = captions.filter((c) => !kept.includes(c));
  const bare = words.filter((w) => !under(w.start, now) && !covered(w.start, kept) && (under(w.start, was) || covered(w.start, dropped)));
  if (!bare.length && !dropped.length) return captions;
  // A new caption ends where the next card or caption starts.
  const filled = autoTwoTier(bare, bare.map((w) => w.display ?? w.word.toLowerCase())).map((c) => {
    const next = Math.min(...now.filter((x) => x.start >= c.from).map((x) => x.start));
    return c.to > next ? { ...c, to: next } : c;
  });
  const all = [...kept, ...filled].sort((a, b) => a.from - b.from);
  return all.map((c, i) => (i < all.length - 1 && c.to > all[i + 1].from ? { ...c, to: all[i + 1].from } : c));
}

const covered = (t: number, captions: TwoTierCaption[]) => captions.some((c) => t >= c.from - 0.001 && t < c.to);
