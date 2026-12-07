import React from "react";
import { AbsoluteFill, Audio, interpolate, Sequence, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import { loadFont as loadInterTight } from "@remotion/google-fonts/InterTight";
import { loadFont as loadInter } from "@remotion/google-fonts/Inter";
import type { Anchor, CaptionWord, MediaTrack } from "../types";
import { displayWord } from "../components/Captions";
import { useStage } from "../stage";
import { useScreenMoment } from "../components/ScreenStage";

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

/**
 * Where the new way's pieces sit on this video (Dec 6 2026, Marcel: the
 * same Cinematic, Keynote and Mix for the VSLs). Vertical (9:16, and its 4:5
 * feed version on the same stage): as designed, captions and cards on her
 * chest. A 16:9 VSL (Dec 7 2026, Marcel: "look exactly the same … whether
 * it's a VSL format or an ad format", after the first version put the cards
 * beside her and the captions along the bottom like the old VSL rig): the
 * ad's own layout on her, centre-frame — captions and cards on her chest,
 * the same line breaks — scaled to her size in a 16:9 shot.
 */
export interface CreatorFrame {
  wide: boolean;
  /** The captions' centre line, their side margins, type scale and widest lines. */
  captionY: number;
  captionInset: number;
  captionScale: number;
  topMax: number;
  bigMax: number;
  /** Where the cards' centre sits, and their size against the vertical design. */
  cardX: number;
  cardY: number;
  cardScale: number;
  /** The captions' own left and right edges (the band under a screen recording). Absence = captionInset either side. */
  captionLeft?: number;
  captionRight?: number;
}

const TALL: CreatorFrame = { wide: false, captionY: CAPTION_Y, captionInset: 60, captionScale: 1, topMax: 900, bigMax: 960, cardX: 540, cardY: CARD_Y, cardScale: 1 };
/** The ad's design at this size on a 16:9 VSL: her shoulders span about three quarters of what they do in a vertical ad. */
const WIDE_K = 0.75;
const WIDE: CreatorFrame = {
  wide: true,
  captionY: 680,
  captionInset: 140,
  captionScale: WIDE_K,
  topMax: Math.round(900 * WIDE_K),
  bigMax: Math.round(960 * WIDE_K),
  cardX: 960,
  cardY: 660,
  cardScale: WIDE_K,
};

export function useCreatorFrame(): CreatorFrame {
  const { width, height } = useStage();
  const base = width > height ? WIDE : TALL;
  const screen = useScreenMoment();
  const hand = React.useContext(CaptionHandCtx);
  let f = base;
  if (screen?.band) {
    // Your screen recording on: the captions sit in the band under it (ScreenStage.tsx).
    const c = screen.look.captions;
    const room = Math.max(200, c.right - c.left);
    f = { ...base, captionY: c.y, captionScale: c.scale, captionLeft: c.left, captionRight: width - c.right, topMax: room * 0.94, bigMax: room };
  } else if (hand?.at) {
    // Placed by hand: the block centred on the spot, as wide as fits around it.
    const cx = hand.at.x * width;
    const half = Math.max(160, Math.min((width - 2 * base.captionInset) / 2, cx - 24, width - cx - 24));
    f = { ...base, captionY: hand.at.y * height, captionLeft: cx - half, captionRight: width - (cx + half), topMax: Math.min(base.topMax, 2 * half), bigMax: Math.min(base.bigMax, 2 * half) };
  }
  // Sized by hand (everywhere, under a screen recording too).
  if (hand?.scale && hand.scale !== 1) f = { ...f, captionScale: f.captionScale * hand.scale };
  // The cards (and the closing button) placed and sized by hand: their spot's centre moves there.
  if (hand?.cardsAt) f = { ...f, cardX: hand.cardsAt.x * width, cardY: hand.cardsAt.y * height };
  if (hand?.cardScale && hand.cardScale !== 1) f = { ...f, cardScale: f.cardScale * hand.cardScale };
  return f;
}

/**
 * Captions placed or sized by hand (✥ Move things, Dec 7 2026: Marcel
 * couldn't move a new-way edit's captions): where the block's centre sits
 * (fractions of the frame) and its size against the style's. Absence = the
 * style's spot and size, exactly as before.
 */
interface CaptionHand {
  at?: Anchor;
  scale?: number;
  /** The cards' spot (their centre, fractions of the frame) and size, by hand. Absence = the style's. */
  cardsAt?: Anchor;
  cardScale?: number;
}
const CaptionHandCtx = React.createContext<CaptionHand | null>(null);

/** What was placed or sized by hand in a new-way edit: the captions, and the cards (overlays.layout / captionStyle / sizes). */
export const CaptionsByHand: React.FC<{ at?: Anchor; scale?: number; cardsAt?: Anchor; cardScale?: number; children: React.ReactNode }> = ({
  at,
  scale,
  cardsAt,
  cardScale,
  children,
}) => {
  const value = React.useMemo<CaptionHand | null>(
    () => (at || cardsAt || (scale && scale !== 1) || (cardScale && cardScale !== 1) ? { at, scale, cardsAt, cardScale } : null),
    [at, scale, cardsAt, cardScale]
  );
  if (!value) return <>{children}</>;
  return <CaptionHandCtx.Provider value={value}>{children}</CaptionHandCtx.Provider>;
};

/**
 * The layer the cards and the CTA draw on. Vertical: the frame itself. 16:9:
 * the vertical design (1080×1920), scaled so its card spot lands on her
 * chest — the same cards, cursor and button as the ad.
 */
export const CardSpace: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const f = useCreatorFrame();
  // Vertical, where the design puts them: the frame itself (moved or sized by hand, the same layer as 16:9).
  if (!f.wide && f.cardX === 540 && f.cardY === CARD_Y && f.cardScale === 1) return <>{children}</>;
  return (
    <div
      style={{
        position: "absolute",
        left: 0,
        top: 0,
        width: 1080,
        height: 1920,
        transformOrigin: `540px ${CARD_Y}px`,
        transform: `translate(${f.cardX - 540}px, ${f.cardY - CARD_Y}px) scale(${f.cardScale})`,
        pointerEvents: "none",
      }}
    >
      {children}
    </div>
  );
};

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
export type SfxName = "whoosh" | "swoosh-soft" | "pop" | "click" | "tick" | "chime" | "thump" | "count";

export interface SfxCue {
  at: number;
  src: SfxName;
  volume: number;
}

/**
 * Clips on screen (uploaded clips, an AI avatar popping up where she
 * mentions them): a soft swoosh and a pop as a window springs up, a whoosh as
 * a full-screen clip cuts in.
 */
export function mediaSfx(media: MediaTrack | undefined): SfxCue[] {
  return (media?.cues ?? []).flatMap((c): SfxCue[] =>
    c.layout === "window"
      ? [
          { at: Math.max(0, c.start - 0.04), src: "swoosh-soft", volume: 0.2 },
          { at: c.start + 0.1, src: "pop", volume: 0.2 },
        ]
      : [{ at: Math.max(0, c.start - 0.1), src: "whoosh", volume: 0.24 }]
  );
}

/** How long each sound plays (seconds): its Sequence — and the audio tag it holds — lasts just that long. */
const SFX_LENGTH: Record<SfxName, number> = {
  whoosh: 0.45,
  "swoosh-soft": 0.52,
  pop: 0.14,
  click: 0.08,
  tick: 0.05,
  chime: 1.12,
  thump: 0.37,
  count: 0.64,
};

/**
 * Sounds playing at once, at most. The live preview (@remotion/player) plays
 * audio through a small pool of shared audio tags and stops with an error —
 * a black screen — when more are mounted together (Dec 4 2026: counter ticks
 * stacked six). Renders have no pool, but keep the same sounds.
 */
const MAX_AT_ONCE = 3;

/** The cues that fit: in time order, a cue that would make a fourth sound at once is left out. */
export function fittedCues(cues: SfxCue[]): SfxCue[] {
  const out: SfxCue[] = [];
  const ends: number[] = [];
  for (const c of [...cues].sort((a, b) => a.at - b.at)) {
    const playing = ends.filter((e) => e > c.at).length;
    if (playing >= MAX_AT_ONCE) continue;
    out.push(c);
    ends.push(c.at + SFX_LENGTH[c.src]);
  }
  return out;
}

/** Every sound effect of an edit, each in its own Sequence as long as the sound. */
export const SfxTrack: React.FC<{ cues: SfxCue[] }> = ({ cues }) => {
  const { fps, durationInFrames } = useVideoConfig();
  const fitted = React.useMemo(() => fittedCues(cues), [cues]);
  return (
    <>
      {fitted.map((c, i) => {
        const from = Math.max(0, Math.round(c.at * fps));
        if (from >= durationInFrames - 1) return null;
        return (
          <Sequence key={i} from={from} durationInFrames={Math.min(Math.ceil(SFX_LENGTH[c.src] * fps) + 1, durationInFrames - from)} layout="none">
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

