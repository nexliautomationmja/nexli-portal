import React from "react";
import { AbsoluteFill } from "remotion";
import type { EditProps } from "../types";
import { Plate } from "./Plate";
import { MediaLayer } from "../components/MediaLayer";
import { PovSticker } from "../components/Overlays";
import { SourcePip, plateVolume } from "../components/SourcePip";
import { useStage } from "../stage";

/**
 * Organic / POV: Instagram's white text-sticker idiom. No brand palette, no
 * dark glass, no captions, light top scrim only (rulebook) — anything heavier
 * reads as an ad.
 */
export const PovRig: React.FC<EditProps> = ({ videoUrl, overlays, format, pip, media }) => {
  // A feed version: the scrim starts at the 4:5 window's top.
  const { top } = useStage();
  return (
  <AbsoluteFill>
    <Plate src={videoUrl} volume={pip ? plateVolume(pip.windows) : undefined} />
    {/* Clips on screen (the presenter keeps talking over them). */}
    {media && <MediaLayer media={media} plateSrc={videoUrl} vertical={format !== "vsl_16x9"} />}
    {pip && <SourcePip pip={pip} vertical={format !== "vsl_16x9"} titled={false} at={overlays.layout?.pip} />}
    <AbsoluteFill style={{ top, height: 520, background: "linear-gradient(to bottom, rgba(0,0,0,0.25), rgba(0,0,0,0))" }} />
    {overlays.stickers.map((s, i) => (
      <PovSticker key={i} s={s} at={overlays.layout?.stickers} scale={overlays.sizes?.stickers} />
    ))}
  </AbsoluteFill>
  );
};
