import React, { useMemo } from "react";
import { AbsoluteFill } from "remotion";
import type { EditProps } from "../types";
import { TitleBanner } from "../components/Overlays";
import { MediaLayer } from "../components/MediaLayer";
import { ScreenFade, ScreenProvider, ScreenStage } from "../components/ScreenStage";
import type { MixPlan } from "./plan";
import { CreatorPlate, type PlateShot } from "./CreatorPlate";
import { CardsLayer, cinematicSfx, CLOSE, GRADE, TwoTierCaptions } from "./CinematicRig";
import { keynoteSfx, Slide } from "./KeynoteRig";
import { CaptionsByHand, Grain, mediaSfx, shownWords, SfxTrack, useCreatorFrame, type SfxCue } from "./shared";

/**
 * The new way, "Mix" (Dec 4 2026; Marcel picked it from a draft): Cinematic's
 * look over the presenter — two-tier kinetic captions, a wide and a close
 * camera with whips, frosted-glass cards, the calendar CTA — with Keynote's
 * full-screen slides for the numbers and the big ideas, each slide arriving
 * on a whoosh. One graphic at a time across cards and slides.
 */
export const MixRig: React.FC<EditProps> = ({ videoUrl, words, overlays, durationS, media, cut, fit, creator, screen, logos }) => {
  const plan = useMemo<MixPlan>(() => (creator?.style === "mix" ? creator.mix : { shots: [], captions: [], cards: [], slides: [] }), [creator]);
  const shots: PlateShot[] = useMemo(
    () => plan.shots.map((s, i) => ({ at: s.at, scale: s.close ? CLOSE : 1, whip: s.whip, push: s.close ? 0 : i === 0 ? 0.04 : 0.03 })),
    [plan.shots]
  );
  const shown = useMemo(() => shownWords(words), [words]);
  const sfx = useMemo<SfxCue[]>(() => {
    const slideSounds = keynoteSfx({ punches: [], slides: plan.slides }).map((c) =>
      // The slides arrive on a whoosh here (the camera's whips), not Keynote's soft swoosh.
      c.src === "swoosh-soft" ? { ...c, src: "whoosh" as const, volume: 0.26 } : c
    );
    return [...cinematicSfx({ shots: plan.shots, captions: plan.captions, cards: plan.cards }), ...slideSounds, ...mediaSfx(media)];
  }, [plan, media]);
  const f = useCreatorFrame();
  return (
    <ScreenProvider screen={screen} cut={cut} durationS={durationS} captions={overlays.captions !== false} titled={Boolean(overlays.title)} captionScale={overlays.captionStyle?.scale}>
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
        {overlays.captions !== false && (
          <TwoTierCaptions captions={plan.captions} cards={plan.cards} words={words} shown={shown} durationS={durationS} hideDuring={plan.slides} logos={logos} />
        )}
        <CardsLayer cards={plan.cards} title={overlays.title && !overlays.layout?.title ? { ...overlays.title, scale: overlays.sizes?.title } : null} />
        {plan.slides.map((s, i) => (
          <Slide key={i} slide={s} titled={Boolean(overlays.title)} />
        ))}
        {overlays.title && <TitleBanner title={overlays.title} vertical={!f.wide} at={overlays.layout?.title} scale={overlays.sizes?.title} />}
        <SfxTrack cues={sfx} />
      </AbsoluteFill>
      </CaptionsByHand>
    </ScreenProvider>
  );
};
