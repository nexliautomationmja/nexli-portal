import React, { useMemo } from "react";
import { AbsoluteFill } from "remotion";
import type { EditProps } from "../types";
import { TitleBanner } from "../components/Overlays";
import { MediaLayer } from "../components/MediaLayer";
import { ScreenFade, ScreenProvider, ScreenStage } from "../components/ScreenStage";
import { useStage } from "../stage";
import { CreatorPlate, type PlateShot } from "./CreatorPlate";
import { Card, cinematicSfx, CLOSE, GRADE, TwoTierCaptions } from "./CinematicRig";
import { captionsUnderCard, comparisonSizeOf, HEAD_SPOT, type ComparisonCard, type ComparisonPlan } from "./plan";
import { comparisonCaptions } from "./comparison-timing";
import { CaptionsByHand, CARD_Y, CardSpace, Grain, mediaSfx, shownWords, SfxTrack, useCreatorFrame } from "./shared";

/**
 * The new way, "Comparison" (Dec 8 2026; plan.ts ComparisonPlan): Cinematic's
 * look — the wide and close camera with whips, two-tier captions, frosted-
 * glass cards, the calendar CTA, the same sound — but the cards sit above her
 * head (the $1M firm, the $10M firm), each one movable and sizable on its own.
 * The closing calendar stays on her chest. Cinematic itself is untouched: this
 * rig only borrows its pieces.
 */
export const ComparisonRig: React.FC<EditProps> = ({ videoUrl, words, overlays, durationS, creator, media, cut, fit, screen, logos }) => {
  const plan: ComparisonPlan = useMemo(() => (creator?.style === "comparison" ? creator.comparison : { shots: [], captions: [], cards: [] }), [creator]);
  const shots: PlateShot[] = useMemo(
    () => plan.shots.map((s, i) => ({ at: s.at, scale: s.close ? CLOSE : 1, whip: s.whip, push: s.close ? 0 : i === 0 ? 0.04 : 0.03 })),
    [plan.shots]
  );
  const shown = useMemo(() => shownWords(words), [words]);
  const captionsOn = overlays.captions !== false;
  const sfx = useMemo(() => [...cinematicSfx(plan), ...mediaSfx(media)], [plan, media]);
  const f = useCreatorFrame();
  // Captions keep running under the cards above her head (Dec 8 2026); only the cards that hide them (the closing
  // calendar, one on her chest, or one set so in Card timing) stop them, and words left bare get captions of their own.
  const hiding = useMemo(() => plan.cards.filter((k) => !captionsUnderCard(k)), [plan.cards]);
  const captions = useMemo(() => comparisonCaptions(plan.captions, hiding, words, durationS), [plan.captions, hiding, words, durationS]);
  // The title at its usual spot: a card above her head sits under it instead of behind it.
  const title = overlays.title && !overlays.layout?.title ? { ...overlays.title, scale: overlays.sizes?.title } : null;
  return (
    <ScreenProvider screen={screen} cut={cut} durationS={durationS} captions={captionsOn} titled={Boolean(overlays.title)} captionScale={overlays.captionStyle?.scale}>
      <CaptionsByHand at={overlays.layout?.captions} scale={overlays.captionStyle?.scale} cardsAt={overlays.layout?.cards} cardScale={overlays.sizes?.cards}>
        <AbsoluteFill style={{ backgroundColor: "#000" }}>
          <ScreenStage>
            <CreatorPlate src={videoUrl} shots={shots} durationS={durationS} grade={GRADE} cut={cut} fit={fit} />
          </ScreenStage>
          {media && <MediaLayer media={media} plateSrc={videoUrl} vertical={!f.wide} look="creator" />}
          <ScreenFade>
            <AbsoluteFill style={{ background: "radial-gradient(ellipse 85% 70% at 50% 42%, rgba(0,0,0,0) 55%, rgba(0,0,0,0.5) 100%)" }} />
            <AbsoluteFill style={{ background: "linear-gradient(180deg, rgba(255,170,90,0.05), rgba(0,0,0,0) 40%, rgba(0,0,0,0.18))", mixBlendMode: "soft-light" }} />
          </ScreenFade>
          <Grain opacity={0.06} />
          {captionsOn && <TwoTierCaptions captions={captions} cards={hiding} words={words} shown={shown} durationS={durationS} logos={logos} />}
          {/* The calendar on her chest (where All cards puts it); every other card above her head, or where it was put by hand. */}
          <CardSpace>{plan.cards.map((c, i) => (onChest(c) ? <Card key={i} card={c} /> : null))}</CardSpace>
          {plan.cards.map((c, i) => (onChest(c) ? null : <SpotCard key={`spot-${i}`} card={c} title={title} />))}
          {overlays.title && <TitleBanner title={overlays.title} vertical={!f.wide} at={overlays.layout?.title} scale={overlays.sizes?.title} />}
          <SfxTrack cues={sfx} />
        </AbsoluteFill>
      </CaptionsByHand>
    </ScreenProvider>
  );
};

/** The closing calendar, not moved or sized on its own: on the shared card layer. */
const onChest = (c: ComparisonCard) => c.kind === "calendar" && !c.spot && c.size === undefined;

/** The title banner at its usual spot (TitleBanner), for keeping a card above her head clear of it. */
interface TitleClear {
  text: string;
  start: number;
  end: number;
  scale?: number;
}

/** Roughly how tall each card is on the vertical design (px). */
const CARD_H: Record<ComparisonCard["kind"], number> = { people: 270, big: 250, counter: 240, check: 170, calendar: 620 };

/** The title banner's bottom edge (stage px): its padding and lines (50 px capitals, ~29 a line; 16:9 44 px, ~40). */
function titleBottom(t: TitleClear, wide: boolean, titleTop: number): number {
  const [top, pad, line, perLine] = wide ? [40, 28, 47.5, 40] : [titleTop, 36, 54, 29];
  const lines = Math.max(1, Math.ceil(t.text.length / perLine));
  return top + (pad + lines * line) * (t.scale ?? 1);
}

/**
 * One card at its own spot and size: the card's design moved so its centre
 * lands there, scaled around it. Above her head by default — just under the
 * title while the title is up; the calendar (moved or sized) from her chest.
 */
const SpotCard: React.FC<{ card: ComparisonCard; title: TitleClear | null }> = ({ card, title }) => {
  const f = useCreatorFrame();
  const { width, height, titleTop } = useStage();
  const size = comparisonSizeOf(card);
  const head = f.wide ? HEAD_SPOT.wide : HEAD_SPOT.tall;
  let x = head.x * width;
  let y = head.y * height;
  if (card.spot) {
    x = card.spot.x * width;
    y = card.spot.y * height;
  } else if (card.kind === "calendar") {
    x = f.cardX;
    y = f.cardY;
  } else if (title && title.start < card.end && title.end > card.start) {
    y = Math.max(y, titleBottom(title, f.wide, titleTop) + 24 + (CARD_H[card.kind] * f.cardScale * size) / 2);
  }
  return (
    <div
      style={{
        position: "absolute",
        left: 0,
        top: 0,
        width: 1080,
        height: 1920,
        transformOrigin: `540px ${CARD_Y}px`,
        transform: `translate(${x - 540}px, ${y - CARD_Y}px) scale(${f.cardScale * size})`,
        pointerEvents: "none",
      }}
    >
      <Card card={card} />
    </div>
  );
};
