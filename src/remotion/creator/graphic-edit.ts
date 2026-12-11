import type { CaptionWord } from "../types";
import { clockOf, MAX_SHOW_S, MIN_SHOW_S } from "./comparison-timing";
import {
  autoTwoTier,
  CREATOR_ICONS,
  type CinematicCard,
  type CreatorIcon,
  type CreatorPlan,
  type CreatorShot,
  type KeynotePlan,
  type KeynoteSlide,
  type TwoTierCaption,
} from "./plan";

/**
 * A new-way edit's cards and slides changed by hand (Dec 11 2026, Marcel:
 * "can there be a way that I can actually edit the cards in the edit"): what
 * each one says (words, numbers, icon), when it shows and for how long, or
 * taking it off. Every new-way style: Cinematic and Comparison cards, Keynote
 * slides and its closing pill, Mix's cards and slides. The closing calendar,
 * training player or pill keeps its time; its words change here.
 *
 * Pure, so the page's live preview and the server's save do exactly the same
 * thing. Nothing here is checked against what she says (that's for Claude's
 * figures): what you type is what shows. The lengths are the planner's, so
 * a card typed by hand fits like one Claude wrote.
 */

/** The closing pill, tagged so it sits in one list with the cards and slides. */
export type PillGraphic = NonNullable<KeynotePlan["pill"]> & { kind: "pill" };
export type Graphic = CinematicCard | KeynoteSlide | PillGraphic;
/** Where a graphic lives in the plan: its cards, its slides, or Keynote's closing pill. */
export type GraphicList = "cards" | "slides" | "pill";

/** One graphic in the edit, as it is now. */
export interface GraphicRow {
  list: GraphicList;
  /** Its index in that list (0 for the pill). */
  from: number;
  g: Graphic;
  start: number;
  end: number;
  /** The closing calendar, training player or pill: its time isn't changed here. */
  closing: boolean;
}

/** One graphic to keep, as edited: `g` is a copy of it with the words changed; start/end for any but the closing one. Left out = taken off. */
export interface GraphicEdit {
  list: GraphicList;
  from: number;
  g: unknown;
  start?: number;
  end?: number;
}

/** How long each field can be (the planner's limits: creator-edit.ts cleanCards / cleanSlides / cleanKeynote). */
export const TEXT_MAX = {
  people: { title: 24, chip: 16 },
  big: { label: 28, text: 12 },
  counter: { label: 28, badge: 16 },
  check: { label: 32, text: 24 },
  calendar: { button: 22, trainingButton: 24, title: 36 },
  stat: { label: 44, value: 12, suffix: 10, sub: 22 },
  bars: { label: 44, bar: 10, suffix: 10 },
  trend: { label: 44, word: 10, tag: 20 },
  flow: { label: 44, node: 20 },
  pill: { text: 22, trainingText: 24, title: 36 },
} as const;

const r2 = (n: number) => Math.round(n * 100) / 100;
const clip = (s: unknown, max: number) =>
  (typeof s === "string" ? s : "")
    .replace(/\s+/g, " ")
    .replace(/[↓→⬇️👇]/gu, "")
    .trim()
    .slice(0, max);
/** A number typed by hand: 15000, "15,000", "$15000" (NaN when it isn't one). */
const num = (v: unknown) => {
  if (typeof v === "number") return Number.isFinite(v) ? v : NaN;
  if (typeof v !== "string") return NaN;
  const t = v.replace(/[$,\s]/g, "");
  return t && Number.isFinite(Number(t)) ? Number(t) : NaN;
};
const objOf = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const listOf = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const iconOr = (v: unknown, was: CreatorIcon): CreatorIcon => ((CREATOR_ICONS as readonly string[]).includes(String(v)) ? (v as CreatorIcon) : was);
/** The object without these keys (optional fields set again below only when they have words). */
function omit<T extends object>(o: T, ...keys: string[]): T {
  const out = { ...o } as Record<string, unknown>;
  for (const k of keys) delete out[k];
  return out as T;
}
const opt = <K extends string>(key: K, value: string) => (value ? ({ [key]: value } as Record<K, string>) : {});
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Every card, slide and the closing pill in the plan, in time order (the closing one last). */
export function graphicsOf(plan: CreatorPlan, durationS: number): GraphicRow[] {
  const rows: GraphicRow[] = [];
  const cards: CinematicCard[] =
    plan.style === "cinematic" ? plan.cinematic.cards : plan.style === "comparison" ? plan.comparison.cards : plan.style === "mix" ? plan.mix.cards : [];
  const slides: KeynoteSlide[] = plan.style === "keynote" ? plan.keynote.slides : plan.style === "mix" ? plan.mix.slides : [];
  cards.forEach((k, i) => rows.push({ list: "cards", from: i, g: k, start: k.start, end: k.kind === "calendar" ? durationS : k.end, closing: k.kind === "calendar" }));
  slides.forEach((s, i) => rows.push({ list: "slides", from: i, g: s, start: s.start, end: s.end, closing: false }));
  if (plan.style === "keynote" && plan.keynote.pill) {
    const p = plan.keynote.pill;
    rows.push({ list: "pill", from: 0, g: { kind: "pill", ...p }, start: p.from ?? p.at, end: durationS, closing: true });
  }
  return rows.sort((a, b) => Number(a.closing) - Number(b.closing) || a.start - b.start);
}

/** What kind of graphic it is, in plain words (the editor's chips). */
export function kindLabel(g: Graphic): string {
  switch (g.kind) {
    case "people":
      return "People";
    case "big":
      return "Big text";
    case "counter":
      return "Counter";
    case "check":
      return "Check";
    case "calendar":
      return g.look === "training" ? "Training player" : "Calendar";
    case "stat":
      return "Stat slide";
    case "bars":
      return "Bar chart";
    case "trend":
      return "Trend slide";
    case "flow":
      return "Steps slide";
    case "pill":
      return g.look === "training" ? "Training player" : "Closing pill";
  }
}

/** What it says, in a few words (its row in the editor). */
export function summaryOf(g: Graphic): string {
  switch (g.kind) {
    case "people":
      return g.title;
    case "big":
    case "check":
      return g.text;
    case "counter": {
      const last = g.steps[g.steps.length - 1];
      const v = last ? num(last.value) : NaN;
      return Number.isFinite(v) ? `${g.prefix ?? ""}${Math.round(v).toLocaleString("en-US")}` : "Counter";
    }
    case "calendar":
      return g.look === "training" ? g.title || "Free training" : g.button;
    case "stat":
      return `${g.value}${g.suffix ?? ""}`;
    case "bars":
      return g.label || g.bars.map((b) => b.label).join(" · ");
    case "trend":
      return g.word;
    case "flow":
      return g.nodes.map((n) => n.text).join(" → ");
    case "pill":
      return g.look === "training" ? g.title || "Free training" : g.text;
  }
}

/** The graphic in a few words, for messages ("the "2:47 AM" card"). */
export function nameOf(g: Graphic): string {
  const said = summaryOf(g);
  if (g.kind === "calendar") return g.look === "training" ? "the training player" : "the calendar";
  if (g.kind === "pill") return g.look === "training" ? "the training player" : `the "${said}" pill`;
  if (g.kind === "stat" || g.kind === "trend" || g.kind === "flow") return said ? `the "${said}" slide` : "the slide";
  if (g.kind === "bars") return said ? `the "${said}" chart` : "the bar chart";
  if (g.kind === "counter") return `the ${said} counter`;
  return said ? `the "${said}" card` : "the card";
}

/**
 * Its words as typed, checked field by field against the graphic it was
 * (its kind, its steps or bars and their beats, a Comparison card's spot
 * and size all stay). An error says what's missing.
 */
export function cleanHandGraphic(was: Graphic, raw: unknown): { g: Graphic } | { error: string } {
  const o = objOf(raw);
  const name = nameOf(was);
  const need = (what: string) => ({ error: `Type ${what} for ${name}.` });
  switch (was.kind) {
    case "people": {
      const title = clip(o.title, TEXT_MAX.people.title);
      if (!title) return need("a title");
      return { g: { ...omit(was, "chip"), title, ...opt("chip", clip(o.chip, TEXT_MAX.people.chip)) } };
    }
    case "big": {
      const text = clip(o.text, TEXT_MAX.big.text);
      if (!text) return need("the big text");
      return { g: { ...was, icon: iconOr(o.icon, was.icon), label: clip(o.label, TEXT_MAX.big.label), text } };
    }
    case "counter": {
      const typed = listOf(o.steps);
      const steps = was.steps.map((s, i) => {
        const x = objOf(typed[i]);
        return { ...s, label: clip(x.label, TEXT_MAX.counter.label), value: num(x.value) };
      });
      const bad = steps.findIndex((s) => !Number.isFinite(s.value));
      if (bad >= 0) return need(steps.length > 1 ? `a number in step ${bad + 1}` : "the number");
      const badge = clip(o.badge, TEXT_MAX.counter.badge);
      return {
        g: {
          ...omit(was, "prefix", "badge", "badgeAt"),
          icon: iconOr(o.icon, was.icon),
          steps,
          ...(o.prefix === "$" ? { prefix: "$" } : {}),
          ...(badge ? { badge, badgeAt: was.badgeAt ?? r2(Math.max(was.start, was.end - 1)) } : {}),
        },
      };
    }
    case "check": {
      const text = clip(o.text, TEXT_MAX.check.text);
      if (!text) return need("the text");
      return { g: { ...was, label: clip(o.label, TEXT_MAX.check.label), text } };
    }
    case "calendar": {
      const training = was.look === "training";
      const button = clip(o.button, training ? TEXT_MAX.calendar.trainingButton : TEXT_MAX.calendar.button);
      if (!button) return need("the button's words");
      return { g: { ...was, button, ...(training ? { title: clip(o.title, TEXT_MAX.calendar.title) || "Free training" } : {}) } };
    }
    case "stat": {
      const value = clip(o.value, TEXT_MAX.stat.value);
      if (!value) return need("the big value");
      return {
        g: {
          ...omit(was, "suffix", "sub"),
          label: clip(o.label, TEXT_MAX.stat.label),
          value,
          ...opt("suffix", clip(o.suffix, TEXT_MAX.stat.suffix)),
          ...opt("sub", clip(o.sub, TEXT_MAX.stat.sub)),
        },
      };
    }
    case "bars": {
      const typed = listOf(o.bars);
      const bars = was.bars.map((b, i) => {
        const x = objOf(typed[i]);
        return { ...b, label: clip(x.label, TEXT_MAX.bars.bar), value: num(x.value) };
      });
      const bad = bars.findIndex((b) => !Number.isFinite(b.value) || b.value <= 0);
      if (bad >= 0) return { error: `Bar ${bad + 1} of ${name} needs a number above 0.` };
      return {
        g: {
          ...omit(was, "suffix"),
          label: clip(o.label, TEXT_MAX.bars.label),
          bars,
          money: o.money === true,
          ...opt("suffix", clip(o.suffix, TEXT_MAX.bars.suffix)),
        },
      };
    }
    case "trend": {
      const word = clip(o.word, TEXT_MAX.trend.word);
      if (!word) return need("the big word");
      const tag = clip(o.tag, TEXT_MAX.trend.tag);
      const direction = o.direction === "up" || o.direction === "down" || o.direction === "flat" ? o.direction : was.direction;
      return {
        g: {
          ...omit(was, "tag", "tagAt"),
          label: clip(o.label, TEXT_MAX.trend.label),
          word,
          direction,
          ...(tag ? { tag, tagAt: was.tagAt ?? r2(was.start + Math.min(1.4, (was.end - was.start) / 2)) } : {}),
        },
      };
    }
    case "flow": {
      const typed = listOf(o.nodes);
      const nodes = was.nodes.map((n, i) => {
        const x = objOf(typed[i]);
        return { ...n, text: clip(x.text, TEXT_MAX.flow.node), icon: iconOr(x.icon, n.icon) };
      });
      const bad = nodes.findIndex((n) => !n.text);
      if (bad >= 0) return need(`the words in step ${bad + 1}`);
      return { g: { ...was, label: clip(o.label, TEXT_MAX.flow.label), nodes } };
    }
    case "pill": {
      const training = was.look === "training";
      const text = clip(o.text, training ? TEXT_MAX.pill.trainingText : TEXT_MAX.pill.text);
      if (!text) return need("the words");
      return { g: { ...was, text, ...(training ? { title: clip(o.title, TEXT_MAX.pill.title) || "Free training" } : {}) } };
    }
  }
}

/**
 * The graphic at another time and length: its own beats (a counter's steps
 * and badge, people popping in, bars, steps, a tag) keep their places in it,
 * stretched or squeezed to the new length. A bar still to come after it ends
 * (a dashed outline) stays after it.
 */
function placeGraphic<G extends CinematicCard | KeynoteSlide>(g: G, start: number, end: number): G {
  const was = Math.max(0.01, g.end - g.start);
  const map = (t: number) => (t > g.end + 0.001 ? r2(end + (t - g.end)) : r2(Math.min(end - 0.2, Math.max(start + 0.05, start + ((t - g.start) / was) * (end - start)))));
  const k = g as CinematicCard | KeynoteSlide;
  let out: CinematicCard | KeynoteSlide;
  if (k.kind === "counter") out = { ...k, steps: k.steps.map((s) => ({ ...s, at: map(s.at) })), ...(k.badgeAt !== undefined ? { badgeAt: map(k.badgeAt) } : {}) };
  else if (k.kind === "people") out = { ...k, at: k.at.map(map) };
  else if (k.kind === "bars") out = { ...k, bars: k.bars.map((b) => ({ ...b, at: Math.max(start, map(b.at)) })) };
  else if (k.kind === "trend") out = { ...k, ...(k.tagAt !== undefined ? { tagAt: map(k.tagAt) } : {}) };
  else if (k.kind === "flow") out = { ...k, nodes: k.nodes.map((n) => ({ ...n, at: map(n.at) })), ...(k.doneAt !== undefined ? { doneAt: map(k.doneAt) } : {}) };
  else out = { ...k };
  return { ...out, start, end } as G;
}

type Span = { start: number; end: number };
const inside = (t: number, spans: Span[]) => spans.some((x) => t >= x.start && t < x.end);
const spansOf = (cards: CinematicCard[], D: number): Span[] => cards.map((k) => ({ start: k.start, end: k.kind === "calendar" ? D + 1 : k.end }));

/** The camera stays wide while a card sits on her (as the planner has it), so a card moved never lands on her pushed-in face. */
function wideUnder(shots: CreatorShot[], cards: CinematicCard[], D: number): CreatorShot[] {
  const spans = spansOf(cards, D);
  let changed = false;
  const out = shots.map((s, i) => {
    const sEnd = shots[i + 1]?.at ?? D;
    if (!s.close || !spans.some((x) => s.at < x.end && sEnd > x.start)) return s;
    changed = true;
    return { ...s, close: false };
  });
  return changed ? out : shots;
}

/**
 * Captions for the words a graphic used to cover and no longer does (taken
 * off, shortened or moved): the captions stop under a card or slide, so
 * those words had none. Only those words; every other caption stays as it is.
 */
function refill(captions: TwoTierCaption[], was: Span[], now: Span[], words: CaptionWord[]): TwoTierCaption[] {
  const covered = (t: number) => captions.some((c) => t >= c.from - 0.001 && t < c.to);
  const runs: CaptionWord[][] = [];
  let run: CaptionWord[] = [];
  for (const w of words) {
    if (inside(w.start, was) && !inside(w.start, now) && !covered(w.start)) run.push(w);
    else if (run.length) {
      runs.push(run);
      run = [];
    }
  }
  if (run.length) runs.push(run);
  if (!runs.length) return captions;
  const starts = [...now.map((x) => x.start), ...captions.map((c) => c.from)];
  const filled = runs
    .flatMap((r) => autoTwoTier(r, r.map((w) => w.display ?? w.word.toLowerCase())))
    .map((c) => {
      const next = Math.min(Infinity, ...starts.filter((t) => t > c.from + 0.001));
      return c.to > next ? { ...c, to: next } : c;
    });
  const all = [...captions, ...filled].sort((a, b) => a.from - b.from);
  return all.map((c, i) => (i < all.length - 1 && c.to > all[i + 1].from ? { ...c, to: all[i + 1].from } : c));
}

/**
 * The plan with the graphics as edited: `edits` lists every one to keep (one
 * left out comes off). Checked: words where they're needed, at least half a
 * second and at most 30, inside the video, one graphic at a time, all before
 * the closing button. Then the camera stays wide under the cards, and words a
 * graphic no longer covers get captions. Returns the new plan and what
 * changed, or a plain reason.
 */
export function applyGraphicEdits(
  plan: CreatorPlan,
  edits: GraphicEdit[],
  words: CaptionWord[],
  durationS: number
): { plan: CreatorPlan; changes: string[] } | { error: string } {
  const D = durationS;
  const rows = graphicsOf(plan, D);
  const kept: { row: GraphicRow; g: Graphic }[] = [];
  const seen = new Set<string>();
  for (const e of edits) {
    const key = `${e.list}:${e.from}`;
    const row = rows.find((r) => r.list === e.list && r.from === e.from);
    if (!row || seen.has(key)) continue;
    seen.add(key);
    const cleaned = cleanHandGraphic(row.g, e.g);
    if ("error" in cleaned) return cleaned;
    let g = cleaned.g;
    if (!row.closing && g.kind !== "calendar" && g.kind !== "pill") {
      const start = r2(Math.max(0, typeof e.start === "number" ? e.start : row.start));
      const end = r2(Math.min(D, typeof e.end === "number" ? e.end : row.end));
      const name = cap(nameOf(row.g));
      if (!Number.isFinite(start) || !Number.isFinite(end)) return { error: `Type when ${nameOf(row.g)} shows, like 0:12.5.` };
      if (start >= D - MIN_SHOW_S) return { error: `${name} starts at ${clockOf(start)}, past the end of the video (${clockOf(D)}).` };
      if (end - start < MIN_SHOW_S - 0.001) return { error: `${name} needs to show for at least half a second.` };
      if (end - start > MAX_SHOW_S) return { error: `${name} can show for at most ${MAX_SHOW_S} seconds.` };
      if (start !== row.start || end !== row.end) g = placeGraphic(g, start, end);
    }
    kept.push({ row, g });
  }

  // One graphic at a time, all of them before the closing button.
  const timed = kept.filter((k) => !k.row.closing).sort((a, b) => (a.g as Span).start - (b.g as Span).start);
  for (let i = 1; i < timed.length; i++) {
    const a = timed[i - 1].g as CinematicCard | KeynoteSlide;
    const b = timed[i].g as CinematicCard | KeynoteSlide;
    if (b.start < a.end - 0.01)
      return {
        error: `${cap(nameOf(a))} (${clockOf(a.start)}–${clockOf(a.end)}) and ${nameOf(b)} (${clockOf(b.start)}) would be up at the same time. Move one so they don't overlap.`,
      };
  }
  const closing = kept.find((k) => k.row.closing);
  if (closing) {
    const late = timed.find((k) => (k.g as Span).end > closing.row.start + 0.01);
    if (late) return { error: `${cap(nameOf(late.g))} has to end before ${nameOf(closing.g)} comes up (${clockOf(closing.row.start)}).` };
  }

  // What changed, for the version's note.
  const changes: string[] = [];
  for (const row of rows) {
    const k = kept.find((x) => x.row === row);
    if (!k) {
      changes.push(`took ${nameOf(row.g)} off`);
      continue;
    }
    const a = k.g as Graphic & Partial<Span>;
    const moved = !row.closing && (a.start !== row.start || a.end !== row.end);
    const said = JSON.stringify(wordsOnly(k.g)) !== JSON.stringify(wordsOnly(row.g));
    if (said && moved) changes.push(`${nameOf(k.g)}: new words, now ${clockOf(a.start ?? 0)}–${clockOf(a.end ?? 0)}`);
    else if (said) changes.push(`${nameOf(row.g)} now says ${summaryOf(k.g) ? `"${summaryOf(k.g)}"` : "new words"}`);
    else if (moved) changes.push(`${nameOf(k.g)} now ${clockOf(a.start ?? 0)}–${clockOf(a.end ?? 0)}`);
  }

  const byStart = <T extends Span>(list: T[]) => [...list].sort((a, b) => a.start - b.start);
  const cards = byStart(kept.filter((k) => k.row.list === "cards").map((k) => k.g as CinematicCard));
  // The closing calendar stays last.
  const cardsOut = [...cards.filter((k) => k.kind !== "calendar"), ...cards.filter((k) => k.kind === "calendar")];
  const slides = byStart(kept.filter((k) => k.row.list === "slides").map((k) => k.g as KeynoteSlide));
  const pillRow = kept.find((k) => k.row.list === "pill");
  const pill = pillRow ? omit(pillRow.g as PillGraphic, "kind") : undefined;

  if (plan.style === "cinematic") {
    const p = plan.cinematic;
    return {
      plan: { style: "cinematic", cinematic: { shots: wideUnder(p.shots, cardsOut, D), captions: refill(p.captions, spansOf(p.cards, D), spansOf(cardsOut, D), words), cards: cardsOut } },
      changes,
    };
  }
  if (plan.style === "comparison") {
    // Captions run under its cards and the rig fills any words left bare (comparisonCaptions).
    const p = plan.comparison;
    return { plan: { style: "comparison", comparison: { ...p, shots: wideUnder(p.shots, cardsOut, D), cards: cardsOut } }, changes };
  }
  if (plan.style === "mix") {
    const p = plan.mix;
    const was = [...spansOf(p.cards, D), ...p.slides];
    const now = [...spansOf(cardsOut, D), ...slides];
    return { plan: { style: "mix", mix: { shots: wideUnder(p.shots, cardsOut, D), captions: refill(p.captions, was, now, words), cards: cardsOut, slides } }, changes };
  }
  const p = plan.keynote;
  const pillSpan = (x: KeynotePlan["pill"]): Span[] => (x ? [{ start: x.from ?? x.at, end: D + 1 }] : []);
  const rest = omit(p, "pill", "captions");
  return {
    plan: {
      style: "keynote",
      keynote: {
        ...rest,
        slides,
        // Edits made before Keynote stored captions make theirs from the words (the rig), so there's nothing to fill.
        ...(p.captions ? { captions: refill(p.captions, [...p.slides, ...pillSpan(p.pill)], [...slides, ...pillSpan(pill)], words) } : {}),
        ...(pill ? { pill } : {}),
      },
    },
    changes,
  };
}

/** A graphic's words and numbers alone (not when it shows or its beats): has what it says changed? */
function wordsOnly(g: Graphic): unknown {
  switch (g.kind) {
    case "people":
      return [g.title, g.chip ?? ""];
    case "big":
      return [g.icon, g.label, g.text];
    case "counter":
      return [g.icon, g.prefix ?? "", g.badge ?? "", g.steps.map((s) => [s.label, s.value])];
    case "check":
      return [g.label, g.text];
    case "calendar":
      return [g.button, g.title ?? ""];
    case "stat":
      return [g.label, g.value, g.suffix ?? "", g.sub ?? ""];
    case "bars":
      return [g.label, g.money, g.suffix ?? "", g.bars.map((b) => [b.label, b.value])];
    case "trend":
      return [g.label, g.word, g.direction, g.tag ?? ""];
    case "flow":
      return [g.label, g.nodes.map((n) => [n.text, n.icon])];
    case "pill":
      return [g.text, g.title ?? ""];
  }
}
