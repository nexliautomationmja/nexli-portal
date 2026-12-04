import React from "react";
import { AbsoluteFill, Audio, interpolate, Sequence, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import { loadFont as loadInterTight } from "@remotion/google-fonts/InterTight";
import { loadFont as loadInter } from "@remotion/google-fonts/Inter";
import type { CaptionWord } from "../types";
import { displayWord } from "../components/Captions";

/** The new way's type: Inter Tight for headlines and captions, Inter for labels. */
export const { fontFamily: TIGHT } = loadInterTight("normal", { weights: ["600", "700", "800"], subsets: ["latin"] });
export const { fontFamily: INTER } = loadInter("normal", { weights: ["500", "600", "700"], subsets: ["latin"] });

export const NEXLI = {
  blue: "#2563EB",
  cyan: "#06B6D4",
  gradient: "linear-gradient(90deg, #2563EB, #06B6D4)",
  ink: "#0B0F1A",
};

/** Where the captions and cards sit on a vertical video: the chest, clear of the face and inside the safe band. */
export const CAPTION_Y = 1150;
export const CARD_Y = 1120;

export const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;

export function useT(): number {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  return frame / fps;
}

/** Ease-out 0 → 1 between a and b (seconds). */
export function ramp(t: number, a: number, b: number): number {
  const p = interpolate(t, [a, b], [0, 1], clamp);
  return 1 - Math.pow(1 - p, 3);
}

export const easeOut = (x: number) => 1 - Math.pow(1 - x, 3);

/** The sound effects (src/remotion/public/sfx, and the portal's public/sfx for the live preview). */
export type SfxName = "whoosh" | "swoosh-soft" | "pop" | "click" | "tick" | "chime" | "thump";

export interface SfxCue {
  at: number;
  src: SfxName;
  volume: number;
}

/** Every sound effect of an edit, each in its own short Sequence. */
export const SfxTrack: React.FC<{ cues: SfxCue[] }> = ({ cues }) => {
  const { fps, durationInFrames } = useVideoConfig();
  return (
    <>
      {cues.map((c, i) => {
        const from = Math.max(0, Math.round(c.at * fps));
        if (from >= durationInFrames - 1) return null;
        return (
          <Sequence key={i} from={from} durationInFrames={Math.min(Math.round(1.3 * fps), durationInFrames - from)} layout="none">
            <Audio src={staticFile(`sfx/${c.src}.wav`)} volume={c.volume} />
          </Sequence>
        );
      })}
    </>
  );
};

/** A horizontal-only blur (SVG filter) for whips and motion streaks: filter: url(#id). */
export const HBlurDefs: React.FC<{ id: string; amount: number; vertical?: number }> = ({ id, amount, vertical = 0 }) => (
  <svg width="0" height="0" style={{ position: "absolute" }}>
    <filter id={id} x="-20%" y="-20%" width="140%" height="140%" colorInterpolationFilters="sRGB">
      <feGaussianBlur stdDeviation={`${Math.max(0, amount).toFixed(2)} ${vertical.toFixed(2)}`} edgeMode="duplicate" />
    </filter>
  </svg>
);

const GRAIN_SVG = `data:image/svg+xml;utf8,${encodeURIComponent(
  `<svg xmlns='http://www.w3.org/2000/svg' width='512' height='512'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='2' stitchTiles='stitch'/><feColorMatrix type='saturate' values='0'/></filter><rect width='100%' height='100%' filter='url(#n)'/></svg>`
)}`;

/** Fine film grain: one noise tile, moved every frame. */
export const Grain: React.FC<{ opacity?: number }> = ({ opacity = 0.06 }) => {
  const frame = useCurrentFrame();
  return (
    <AbsoluteFill
      style={{
        backgroundImage: `url("${GRAIN_SVG}")`,
        backgroundSize: "512px 512px",
        backgroundPosition: `${(frame * 137) % 512}px ${(frame * 271) % 512}px`,
        opacity,
        mixBlendMode: "overlay",
        pointerEvents: "none",
      }}
    />
  );
};

/**
 * The words as the new captions show them: the script's own casing and
 * punctuation ("You're flatlining,") when the edit has it (CaptionWord.display),
 * else lower case with acronyms and figures kept, capitalised at the start
 * and after a sentence ends.
 */
export function shownWords(words: CaptionWord[]): string[] {
  const out: string[] = [];
  words.forEach((w, i) => {
    if (w.display) {
      out.push(w.display);
      return;
    }
    let s = displayWord(w.word, "lower");
    const prev = out[i - 1];
    if (i === 0 || (prev && /[.?!]$/.test(prev))) s = s.charAt(0).toUpperCase() + s.slice(1);
    out.push(s);
  });
  return out;
}
