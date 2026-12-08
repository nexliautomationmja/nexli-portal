import React from "react";
import { Composition, type CalculateMetadataFunction } from "remotion";
import { COMPOSITION_ID, EMPTY_OVERLAYS, FEED_HEIGHT, FEED_WIDTH, FPS, type EditProps, type EditStyle } from "./types";
import { SoloRig } from "./rigs/SoloRig";
import { PovRig } from "./rigs/PovRig";
import { VslRig } from "./rigs/VslRig";
import { LadderRig } from "./rigs/LadderRig";
import { CustomRig } from "./rigs/CustomRig";
import { CinematicRig } from "./creator/CinematicRig";
import { KeynoteRig } from "./creator/KeynoteRig";
import { MixRig } from "./creator/MixRig";
import { ComparisonRig } from "./creator/ComparisonRig";
import { FeedStage, fitToFeed, isFeed } from "./stage";

/**
 * A rig that can also be the feed version (stage.tsx): the same rig on the
 * 9:16 stage, seen through the 4:5 window. Without `feed` it's the rig itself.
 */
function feedable(Rig: React.FC<EditProps>): React.FC<EditProps> {
  const Feedable: React.FC<EditProps> = (props) => {
    const fitted = React.useMemo(() => (isFeed(props) ? fitToFeed(props) : null), [props]);
    return fitted ? (
      <FeedStage>
        <Rig {...fitted} />
      </FeedStage>
    ) : (
      <Rig {...props} />
    );
  };
  Feedable.displayName = `Feedable(${Rig.displayName ?? Rig.name})`;
  return Feedable;
}

/** Variant registry (rulebook § Compose): one component per rig, registered by .map(). */
export const RIGS: Record<EditStyle, React.FC<EditProps>> = {
  solo: feedable(SoloRig),
  pov: feedable(PovRig),
  vsl: feedable(VslRig),
  ladder: feedable(LadderRig),
  custom: feedable(CustomRig),
  // The new way (creator/plan.ts): vertical ads and 16:9 VSLs (creator/shared.tsx useCreatorFrame).
  cinematic: feedable(CinematicRig),
  keynote: feedable(KeynoteRig),
  mix: feedable(MixRig),
  // Dec 8 2026: Cinematic's look with the cards above her head, each sized on its own.
  comparison: feedable(ComparisonRig),
};

/** The frame a render is made in: 9:16, its 4:5 feed version, or 16:9. */
export function frameSize(props: Pick<EditProps, "format" | "feed">): { width: number; height: number } {
  if (props.format === "vsl_16x9") return { width: 1920, height: 1080 };
  return isFeed(props) ? { width: FEED_WIDTH, height: FEED_HEIGHT } : { width: 1080, height: 1920 };
}

const calculateMetadata: CalculateMetadataFunction<EditProps> = ({ props }) => ({
  durationInFrames: Math.max(1, Math.round(FPS * props.durationS)),
  ...frameSize(props),
});

const sample = (style: EditStyle): EditProps => ({
  style,
  format: style === "vsl" ? "vsl_16x9" : "ad_9x16",
  videoUrl: "",
  durationS: 6,
  words: [
    { word: "IF", start: 0.2, end: 0.4 },
    { word: "YOU", start: 0.4, end: 0.6 },
    { word: "THINK", start: 0.6, end: 1.0 },
    { word: "YOUR", start: 1.0, end: 1.2 },
    { word: "CPA", start: 1.2, end: 1.7 },
    { word: "FIRM", start: 1.7, end: 2.1 },
  ],
  overlays: { ...EMPTY_OVERLAYS, title: { text: "The volume trap", start: 0, end: 6 } },
});

export const Root: React.FC = () => (
  <>
    {(Object.keys(RIGS) as EditStyle[]).map((style) => (
      <Composition
        key={style}
        id={COMPOSITION_ID[style]}
        component={RIGS[style]}
        fps={FPS}
        width={style === "vsl" ? 1920 : 1080}
        height={style === "vsl" ? 1080 : 1920}
        durationInFrames={360}
        defaultProps={sample(style)}
        calculateMetadata={calculateMetadata}
      />
    ))}
  </>
);
