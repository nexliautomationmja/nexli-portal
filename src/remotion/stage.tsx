import React, { createContext, useContext } from "react";
import { AbsoluteFill, useVideoConfig } from "remotion";
import { FEED_HEIGHT, FEED_WIDTH, type Anchor, type EditProps } from "./types";
import { FB_SAFE_TOP } from "./theme";
import type { CinematicCard, CreatorPlan } from "./creator/plan";

/**
 * The feed version (Dec 3 2026, Marcel: "download them in feed format for
 * ads and, of course, the normal reels format"): the same edit as a 1080×1350
 * (4:5) video for Meta's feed.
 *
 * It's laid out on the same 1080×1920 stage as the 9:16 and shown through a
 * 4:5 window in the middle of it: the 9:16 frame minus 285 px top and bottom.
 * That's exactly the band the rulebook keeps every graphic inside (theme.ts
 * FB_SAFE_TOP), so the presenter, the title, the captions and the cards sit
 * where they do in the 9:16. On top of that the feed version:
 * - gives the title a little room from the top edge;
 * - keeps anything moved by hand inside the 4:5 frame;
 * - fits full-screen and split clips, clip windows and falling icons to the
 *   4:5 frame instead of the 9:16's.
 *
 * Every component reads the frame through useStage(): on a 9:16 or a VSL it's
 * the video's own size, so those renders are exactly as before.
 */

/** The 4:5 window's top on the 9:16 stage. */
export const FEED_TOP = (1920 - FEED_HEIGHT) / 2;

export interface Stage {
  /** The frame components lay out on (the 9:16 stage on a feed version). */
  width: number;
  height: number;
  /** A feed version: only the band from `top` to `bottom` is seen. */
  feed: boolean;
  top: number;
  bottom: number;
  /** Where the title banner's top edge sits on a vertical video. */
  titleTop: number;
}

/** The title's top on a 9:16 (rulebook: just inside the safe band). */
const TITLE_TOP = FB_SAFE_TOP + 18;
/** On a feed version: this far below the 4:5 frame's top edge. */
const FEED_TITLE_GAP = 44;

const FEED_STAGE: Stage = {
  width: FEED_WIDTH,
  height: 1920,
  feed: true,
  top: FEED_TOP,
  bottom: FEED_TOP + FEED_HEIGHT,
  titleTop: FEED_TOP + FEED_TITLE_GAP,
};

const StageContext = createContext<Stage | null>(null);

/** The frame to lay out on (and, on a feed version, the part of it that's seen). */
export function useStage(): Stage {
  const stage = useContext(StageContext);
  const { width, height } = useVideoConfig();
  return stage ?? { width, height, feed: false, top: 0, bottom: height, titleTop: TITLE_TOP };
}

/** A feed version can only be made from a vertical (9:16) edit. */
export const isFeed = (p: Pick<EditProps, "feed" | "format">) => Boolean(p.feed) && p.format !== "vsl_16x9";

/** The 9:16 stage, seen through the 4:5 window. */
export const FeedStage: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <AbsoluteFill style={{ overflow: "hidden", backgroundColor: "#000" }}>
    <div style={{ position: "absolute", left: 0, top: -FEED_TOP, width: FEED_WIDTH, height: 1920 }}>
      <StageContext.Provider value={FEED_STAGE}>{children}</StageContext.Provider>
    </div>
  </AbsoluteFill>
);

const r4 = (n: number) => Math.round(n * 10_000) / 10_000;

/** An anchor's centre kept `margin` px inside the 4:5 window (fractions of the 9:16 stage). */
function inWindow(at: Anchor | undefined, margin: number): Anchor | undefined {
  if (!at) return at;
  const lo = (FEED_TOP + margin) / 1920;
  const hi = (FEED_TOP + FEED_HEIGHT - margin) / 1920;
  return { x: at.x, y: r4(Math.min(hi, Math.max(lo, at.y))) };
}

/** Text boxes: their centre this far inside (a two-line title is ~150 px tall). */
const TEXT_MARGIN = 110;
/** Ladder pills and tags are one short line. */
const PILL_MARGIN = 60;
/** A new-way card placed by hand: most are ~300 px tall. */
const CARD_MARGIN = 160;

/** New-way cards placed by hand, kept inside the window (the same plan when none was). */
function cardsInWindow(plan: CreatorPlan): CreatorPlan {
  const fit = (cards: CinematicCard[]) => (cards.some((k) => k.spot) ? cards.map((k) => (k.spot ? { ...k, spot: inWindow(k.spot, CARD_MARGIN) } : k)) : cards);
  if (plan.style === "cinematic") {
    const cards = fit(plan.cinematic.cards);
    return cards === plan.cinematic.cards ? plan : { ...plan, cinematic: { ...plan.cinematic, cards } };
  }
  if (plan.style === "mix") {
    const cards = fit(plan.mix.cards);
    return cards === plan.mix.cards ? plan : { ...plan, mix: { ...plan.mix, cards } };
  }
  return plan;
}

/**
 * The edit's hand-placed spots, moved just enough to stay inside the 4:5
 * window. Spots already inside (and every default spot) don't move. The
 * corner video keeps its own spot: SourcePip keeps it inside the window.
 */
export function fitToFeed(props: EditProps): EditProps {
  const o = props.overlays;
  const layout = o.layout;
  return {
    ...props,
    ...(props.creator ? { creator: cardsInWindow(props.creator) } : {}),
    overlays: {
      ...o,
      ...(layout
        ? {
            layout: Object.fromEntries(
              Object.entries(layout).map(([slot, at]) => [slot, slot === "pip" ? at : inWindow(at, TEXT_MARGIN)])
            ) as typeof layout,
          }
        : {}),
      rungs: o.rungs.map((r) => ({
        ...r,
        ...(r.pillAt ? { pillAt: inWindow(r.pillAt, PILL_MARGIN) } : {}),
        ...(r.tagAt ? { tagAt: inWindow(r.tagAt, PILL_MARGIN) } : {}),
      })),
    },
  };
}

/** A box (on the stage) moved, and shrunk if it has to be, to sit fully inside the seen band. */
export function intoBand<R extends { left: number; top: number; width: number; height: number }>(r: R, stage: Stage): R {
  if (!stage.feed) return r;
  const band = stage.bottom - stage.top;
  let { left, width, height } = r;
  if (height > band) {
    const s = band / height;
    const cx = left + width / 2;
    height = band;
    width *= s;
    left = cx - width / 2;
  }
  const top = Math.min(Math.max(r.top, stage.top), stage.bottom - height);
  return { ...r, left, top, width, height };
}
