import React from "react";
import { AbsoluteFill, OffthreadVideo, Sequence, useCurrentFrame, useVideoConfig } from "remotion";
import type { PlateCut } from "../cut";
import {
  lerpRect,
  screenLook,
  screenMoment,
  screenPieces,
  screenSpansOnCut,
  SCREEN_LAYOUTS,
  type CutSpan,
  type Rect,
  type ScreenLayout,
  type ScreenLook,
  type ScreenMoment,
  type ScreenTrack,
} from "../screen";
import { useStage } from "../stage";

/**
 * Your screen recording beside you (screen.ts): the rig wraps its whole edit
 * in <ScreenProvider> and its plate in <ScreenStage>. While a span is on,
 * the screen recording plays in its box — in sync, through the same cut —
 * and you move into your window (one copy of your video, moved and cropped,
 * so nothing else has to keep up with it). Captions read useScreenMoment()
 * to move into the band under the screen. With no screen recording, both
 * render their children exactly as before.
 */

interface ScreenInfo {
  track: ScreenTrack;
  spans: CutSpan[];
  looks: Record<ScreenLayout, ScreenLook>;
  cut?: PlateCut;
  durationS: number;
}

const ScreenCtx = React.createContext<ScreenInfo | null>(null);

export const ScreenProvider: React.FC<{
  screen?: ScreenTrack;
  cut?: PlateCut;
  durationS: number;
  /** Captions on: the screen leaves a band for them. */
  captions: boolean;
  /** A title banner on top: the screen starts under it. */
  titled: boolean;
  /** The captions' size set by hand (their band grows with it). */
  captionScale?: number;
  children: React.ReactNode;
}> = ({ screen, cut, durationS, captions, titled, captionScale, children }) => {
  const stage = useStage();
  const info = React.useMemo<ScreenInfo | null>(() => {
    if (!screen) return null;
    const looks = Object.fromEntries(
      SCREEN_LAYOUTS.map((l) => [
        l,
        screenLook(l, stage.width, stage.height, screen.aspect, {
          captions,
          titled,
          ...(captionScale ? { captionScale } : {}),
          corner: screen.corner,
          me: screen.me,
          band: { top: stage.top, bottom: stage.bottom },
        }),
      ])
    ) as Record<ScreenLayout, ScreenLook>;
    return { track: screen, spans: screenSpansOnCut(screen.spans, cut, durationS), looks, cut, durationS };
  }, [screen, cut, durationS, captions, titled, captionScale, stage.width, stage.height, stage.top, stage.bottom]);
  if (!info) return <>{children}</>;
  return <ScreenCtx.Provider value={info}>{children}</ScreenCtx.Provider>;
};

/** The screen at this moment: null with no screen recording, or while you're full screen. */
export function useScreenMoment(): ScreenMoment | null {
  const info = React.useContext(ScreenCtx);
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  if (!info) return null;
  return screenMoment(frame / fps, info.spans, (l) => info.looks[l]);
}

/** Looks drawn over your full-screen video only (a vignette): they fade away while the screen recording is on. */
export const ScreenFade: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const info = React.useContext(ScreenCtx);
  const m = useScreenMoment();
  if (!info) return <>{children}</>;
  return <AbsoluteFill style={{ opacity: 1 - (m?.on ?? 0) }}>{children}</AbsoluteFill>;
};

const DESK = "radial-gradient(ellipse 90% 80% at 50% 30%, #172036 0%, #0B1020 55%, #05070D 100%)";
const lerp = (a: number, b: number, q: number) => a + (b - a) * q;

/** The screen recording's parts in every span, in sync with the cut (muted: your camera's sound carries on). */
const ScreenVideo: React.FC<{ info: ScreenInfo }> = ({ info }) => {
  const { fps } = useVideoConfig();
  const pieces = React.useMemo(() => {
    // Spans that meet play on as one run (no restart at the join).
    const runs: { start: number; end: number }[] = [];
    for (const s of info.spans) {
      const last = runs[runs.length - 1];
      if (last && s.start - last.end < 0.05) last.end = s.end;
      else runs.push({ start: s.start, end: s.end });
    }
    return runs.flatMap((r) => screenPieces(info.cut, info.durationS, info.track, r, fps));
  }, [info, fps]);
  if (!info.track.src) return null;
  return (
    <>
      {pieces.map((p, i) => (
        <Sequence key={i} from={p.from} durationInFrames={p.frames} premountFor={fps} name={`Screen ${i + 1}`}>
          <OffthreadVideo src={info.track.src} muted trimBefore={p.trimBefore} playbackRate={info.cut?.speed ?? 1} style={{ width: "100%", height: "100%", objectFit: "contain" }} />
        </Sequence>
      ))}
    </>
  );
};

/** Your camera video (the rig's plate, `children`) and, while a span is on, the screen recording around it. */
export const ScreenStage: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const info = React.useContext(ScreenCtx);
  const m = useScreenMoment();
  const { width: W, height: H } = useStage();
  if (!info) return <>{children}</>;

  const on = m?.on ?? 0;
  const look = m?.look ?? info.looks[info.spans[0]?.layout ?? "corner"];
  const full: Rect = { x: 0, y: 0, w: W, h: H };

  // You: from the whole frame into your window (the crop of your video it shows, moved and scaled there).
  let meStyle: React.CSSProperties = {};
  let ring: (Rect & { radius: number }) | null = null;
  if (m && look.me && look.crop) {
    const R = lerpRect(full, look.me, on);
    const C = lerpRect(full, look.crop, on);
    const s = R.w / C.w;
    const radius = lerp(0, 28, on);
    meStyle = {
      transform: `translate(${(R.x - C.x * s).toFixed(2)}px, ${(R.y - C.y * s).toFixed(2)}px) scale(${s.toFixed(5)})`,
      transformOrigin: "0 0",
      clipPath: `inset(${C.y.toFixed(2)}px ${(W - C.x - C.w).toFixed(2)}px ${(H - C.y - C.h).toFixed(2)}px ${C.x.toFixed(2)}px round ${(radius / s).toFixed(2)}px)`,
      opacity: m.meOpacity,
    };
    ring = { x: R.x, y: R.y, w: R.w, h: C.h * s, radius };
  } else if (m) {
    // The screen alone: you fade out where you are.
    meStyle = { opacity: m.meOpacity };
  }

  const box = look.screen;
  const grow = 0.965 + 0.035 * on;
  return (
    <AbsoluteFill style={{ backgroundColor: "#000" }}>
      <AbsoluteFill style={{ background: DESK, opacity: on }} />
      <div
        style={{
          position: "absolute",
          left: box.x,
          top: box.y,
          width: box.w,
          height: box.h,
          borderRadius: 18,
          overflow: "hidden",
          background: "#0B0F1A",
          opacity: on,
          transform: `scale(${grow.toFixed(4)})`,
          boxShadow: "0 30px 80px rgba(0,0,0,0.55), 0 0 0 1.5px rgba(255,255,255,0.14)",
        }}
      >
        <ScreenVideo info={info} />
      </div>
      {ring && on > 0.01 && (
        <div
          style={{
            position: "absolute",
            left: ring.x,
            top: ring.y,
            width: ring.w,
            height: ring.h,
            borderRadius: ring.radius,
            boxShadow: `0 24px 64px rgba(0,0,0,${(0.55 * on).toFixed(3)})`,
            opacity: m?.meOpacity ?? 1,
          }}
        />
      )}
      <AbsoluteFill style={meStyle}>{children}</AbsoluteFill>
      {ring && on > 0.01 && (
        <div
          style={{
            position: "absolute",
            left: ring.x,
            top: ring.y,
            width: ring.w,
            height: ring.h,
            borderRadius: ring.radius,
            boxShadow: `inset 0 0 0 3px rgba(255,255,255,${(0.85 * on).toFixed(3)})`,
            opacity: m?.meOpacity ?? 1,
            pointerEvents: "none",
          }}
        />
      )}
    </AbsoluteFill>
  );
};
