import React from "react";
import { AbsoluteFill, OffthreadVideo } from "remotion";
import { CutPlate } from "../rigs/Plate";
import type { PlateCut } from "../cut";
import { HBlurDefs, useT } from "./shared";

/**
 * The cut with "camera" moves, for the new way. Each shot is a framing of
 * the same video: as shot (scale 1) or pushed in on the presenter. A shot can
 * arrive with a whip: the old framing streaks off sideways with motion blur
 * and the new one streaks in. Zooms are anchored on the chest, so the face
 * grows and rises a little, clear of the captions.
 */
export interface PlateShot {
  at: number;
  scale: number;
  whip?: boolean;
  /** A slow push across the shot (0.04 = 4% by its end). */
  push?: number;
}

const ORIGIN = "50% 60%";
/** Seconds of the old framing streaking away, and of the new one streaking in. */
const OUT = 0.08;
const IN = 0.13;

export const CreatorPlate: React.FC<{
  src: string;
  shots: PlateShot[];
  durationS: number;
  grade?: string;
  cut?: PlateCut;
  fit?: "contain";
}> = ({ src, shots, durationS, grade, cut, fit }) => {
  const t = useT();
  const list = shots.length ? shots : [{ at: 0, scale: 1 }];
  let k = 0;
  for (let i = 0; i < list.length; i++) if (list[i].at <= t) k = i;
  const shot = list[k];
  const next = list[k + 1];
  const end = next ? next.at : durationS;
  const prog = Math.min(1, Math.max(0, (t - shot.at) / Math.max(0.01, end - shot.at)));
  let scale = shot.scale * (1 + (shot.push ?? 0) * prog);

  let w = 0;
  let dir = 0;
  if (next?.whip && t >= next.at - OUT) {
    w = (t - (next.at - OUT)) / OUT;
    dir = -1;
  } else if (shot.whip && t < shot.at + IN) {
    w = 1 - (t - shot.at) / IN;
    dir = 1;
  }
  w = Math.max(0, Math.min(1, w));
  const eased = w * w;
  scale *= 1 + 0.16 * eased;
  const blur = eased * 70;
  const filter = `${blur > 0.5 ? "url(#creator-whip) " : ""}${grade ?? ""}`.trim();

  return (
    <AbsoluteFill style={{ backgroundColor: "#000", overflow: "hidden" }}>
      <HBlurDefs id="creator-whip" amount={blur} vertical={blur * 0.08} />
      <AbsoluteFill style={{ transform: `translateX(${dir * eased * 6}%) scale(${scale})`, transformOrigin: ORIGIN, ...(filter ? { filter } : {}) }}>
        {cut ? (
          <CutPlate src={src} cut={cut} fit={fit} />
        ) : src ? (
          <OffthreadVideo src={src} style={{ width: "100%", height: "100%", objectFit: fit ?? "cover" }} />
        ) : null}
      </AbsoluteFill>
    </AbsoluteFill>
  );
};
