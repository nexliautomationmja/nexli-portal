import React from "react";
import { AbsoluteFill, interpolate, useCurrentFrame, useVideoConfig } from "remotion";
import type { Anchor, EditProps, Zoom } from "../types";
import { CutPlate, Plate } from "./Plate";
import type { PlateCut } from "../cut";
import { MediaLayer } from "../components/MediaLayer";
import { Captions } from "../components/Captions";
import { CtaCard, LadderRungs, PovSticker, QualifierBand, TitleBanner, VslCardView } from "../components/Overlays";
import { SourceCaptions, SourcePip, pipSpans, plateVolume } from "../components/SourcePip";
import { ScreenProvider, ScreenStage, useScreenMoment } from "../components/ScreenStage";

/**
 * "Your way": the edit Marcel describes in his own words. A sibling of the
 * four rulebook rigs (composed from their pieces, not a generalisation of
 * them), so approved Solo / POV / VSL / Ladder cuts are untouched. Any slot
 * may be used; captions can be switched off; zooms punch in on the plate.
 */
export const CustomRig: React.FC<EditProps> = ({ videoUrl, words, overlays, format, pip, durationS, media, fit, cut, screen }) => {
  const { width } = useVideoConfig();
  const vertical = format !== "vsl_16x9";
  const at = overlays.layout ?? {};
  const plate = <ZoomPlate src={videoUrl} zooms={overlays.zooms ?? []} volume={pip ? plateVolume(pip.windows) : undefined} fit={fit} cut={cut} />;
  return (
    <ScreenProvider screen={screen} cut={cut} durationS={durationS} captions={overlays.captions !== false && words.length > 0} titled={Boolean(overlays.title)} captionScale={overlays.captionStyle?.scale}>
    <AbsoluteFill>
      {/* Your screen recording beside you (absent = the plate as it is). */}
      {screen ? <ScreenStage>{plate}</ScreenStage> : plate}
      {/* Clips on screen (the presenter keeps talking over them). */}
      {media && <MediaLayer media={media} plateSrc={videoUrl} vertical={vertical} />}
      {/* The corner video doesn't zoom with the plate. */}
      {pip && <SourcePip pip={pip} vertical={vertical} titled={Boolean(overlays.title)} at={at.pip} />}
      {overlays.captions !== false &&
        (screen ? (
          <ScreenCaptions words={words} size={vertical ? 52 : 48} vertical={vertical} at={at.captions} look={overlays.captionStyle} />
        ) : (
          <Captions words={words} size={vertical ? 52 : 48} vertical={vertical} at={at.captions} look={overlays.captionStyle} hide={pip ? pipSpans(pip) : undefined} />
        ))}
      {overlays.captions !== false && pip && (
        <SourceCaptions pip={pip} durationS={durationS} size={vertical ? 52 : 48} vertical={vertical} at={at.captions} look={overlays.captionStyle} />
      )}
      {overlays.title && <TitleBanner title={overlays.title} vertical={vertical} at={at.title} scale={overlays.sizes?.title} />}
      {vertical && <LadderRungs rungs={overlays.rungs} width={width} />}
      {overlays.qualifier && <QualifierBand q={overlays.qualifier} vertical={vertical} at={at.qualifier} scale={overlays.sizes?.qualifier} />}
      {overlays.cta && <CtaCard cta={overlays.cta} vertical={vertical} at={at.cta} scale={overlays.sizes?.cta} />}
      {/* Stickers sit below the title when both are on (unless placed by hand). */}
      <AbsoluteFill style={{ transform: overlays.title && !at.stickers ? "translateY(150px)" : undefined }}>
        {overlays.stickers.map((s, i) => (
          <PovSticker key={i} s={s} at={at.stickers} scale={overlays.sizes?.stickers} />
        ))}
      </AbsoluteFill>
      {overlays.cards.map((c, i) => (
        <VslCardView key={i} card={c} at={at.cards} scale={overlays.sizes?.cards} />
      ))}
    </AbsoluteFill>
    </ScreenProvider>
  );
};

/** The captions with your screen recording on: in the band under the screen while it shows, where they were otherwise. */
const ScreenCaptions: React.FC<{ words: EditProps["words"]; size: number; vertical: boolean; at?: Anchor; look: EditProps["overlays"]["captionStyle"] }> = ({
  words,
  size,
  vertical,
  at,
  look,
}) => {
  const { width, height } = useVideoConfig();
  const m = useScreenMoment();
  const band = m?.band ? m.look.captions : null;
  const spot: Anchor | undefined = band ? { x: (band.left + band.right) / 2 / width, y: band.y / height } : at;
  // Under the screen the captions sit on the dark desk: no shading (it would darken the screen's lower edge).
  return <Captions words={words} size={band ? Math.round(size * 0.92) : size} vertical={vertical} at={spot} look={look} {...(band ? { scrim: false } : {})} />;
};

const RAMP = 0.25;

function zoomAt(t: number, zooms: Zoom[]): number {
  let scale = 1;
  for (const z of zooms) {
    if (t < z.start || t > z.end + RAMP) continue;
    const s = interpolate(t, [z.start, z.start + RAMP, z.end, z.end + RAMP], [1, z.scale, z.scale, 1], {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
    });
    scale = Math.max(scale, s);
  }
  return scale;
}

const ZoomPlate: React.FC<{ src: string; zooms: Zoom[]; volume?: (frame: number) => number; fit?: "contain"; cut?: PlateCut }> = ({ src, zooms, volume, fit, cut }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const scale = zoomAt(frame / fps, zooms);
  return (
    <AbsoluteFill style={{ transform: scale !== 1 ? `scale(${scale})` : undefined, transformOrigin: "50% 38%" }}>
      {cut ? <CutPlate src={src} cut={cut} fit={fit} /> : <Plate src={src} volume={volume} fit={fit} />}
    </AbsoluteFill>
  );
};
