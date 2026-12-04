import React from "react";
import { AbsoluteFill, Freeze, interpolate, OffthreadVideo, Sequence, spring, useCurrentFrame, useVideoConfig } from "remotion";
import type { MediaCue, MediaTrack } from "../types";
import { FB_SAFE_TOP } from "../theme";
import { windowRect } from "../media-box";
import { intoBand, useStage } from "../stage";

/**
 * Clips on screen: each cue shows one uploaded clip over the plate while the
 * presenter keeps talking (the plate's sound carries on; clips are muted).
 * • window — the presenter stays full screen; the clip plays in a 9:16 frame
 *   on top, placed and sized in the editor;
 * • full — the clip fills the frame;
 * • split — the clip on the top half (left for a VSL), the presenter on the
 *   other half;
 * • corner — the clip fills the frame, the presenter in a rounded bubble.
 * In split and corner the presenter is a muted copy of the cut at the same
 * moment. Rigs draw this right after the plate, so captions and text
 * overlays stay on top.
 *
 * look="creator" (the new way's rigs only): a window springs up with a
 * frosted edge instead of the white frame, and a full-screen clip settles
 * in from a slight zoom. Absence = exactly as before.
 */

const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;
const COVER: React.CSSProperties = { width: "100%", height: "100%", objectFit: "cover" };
/** Fade in and out (seconds). */
const EASE = 0.15;

/** The clip for one cue: plays its part, then holds the last frame if the line runs longer. */
const ClipVideo: React.FC<{ src: string; cue: MediaCue; fps: number; total: number; style: React.CSSProperties }> = ({ src, cue, fps, total, style }) => {
  const play = Math.max(1, Math.min(total, Math.round((cue.to - cue.from) * fps)));
  const startAt = Math.round(cue.from * fps);
  return (
    <>
      <Sequence durationInFrames={play} layout="none">
        <OffthreadVideo src={src} muted trimBefore={startAt} style={style} />
      </Sequence>
      {play < total && (
        <Sequence from={play} durationInFrames={total - play} layout="none">
          <Freeze frame={0}>
            <OffthreadVideo src={src} muted trimBefore={Math.max(startAt, startAt + play - 1)} style={style} />
          </Freeze>
        </Sequence>
      )}
    </>
  );
};

/** The presenter during a split / corner cue: the cut at the same moment, muted (the plate is heard). */
const PresenterCopy: React.FC<{ src: string; startFrame: number; style: React.CSSProperties }> = ({ src, startFrame, style }) => (
  <OffthreadVideo src={src} muted trimBefore={startFrame} style={style} />
);

export type MediaLook = "creator";

/** The new way's window: springs up (a touch of tilt), glass edge, and sinks away at the end. */
const CreatorWindow: React.FC<{ cue: MediaCue; src: string; total: number; rect: { left: number; top: number; width: number; height: number } }> = ({ cue, src, total, rect }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const up = spring({ frame, fps, config: { damping: 13, stiffness: 170, mass: 0.8 } });
  const out = Math.max(1, Math.round(0.22 * fps));
  const leave = total > out * 2 ? interpolate(frame, [total - out, total], [0, 1], clamp) : 0;
  const scale = (0.55 + 0.45 * up) * (1 - 0.12 * leave);
  const radius = Math.round(rect.width * 0.1);
  return (
    <AbsoluteFill style={{ opacity: Math.min(1, frame / Math.max(1, Math.round(0.08 * fps))) * (1 - leave) }}>
      <div
        style={{
          position: "absolute",
          ...rect,
          borderRadius: radius,
          overflow: "hidden",
          background: "#000",
          boxShadow: "0 34px 90px rgba(0,0,0,0.55), 0 0 0 1.5px rgba(255,255,255,0.4)",
          transform: `translateY(${Math.round((1 - up) * 70 + leave * 30)}px) rotate(${((1 - up) * -5).toFixed(2)}deg) scale(${scale.toFixed(4)})`,
        }}
      >
        <ClipVideo src={src} cue={cue} fps={fps} total={total} style={{ ...COVER, objectFit: cue.fit === "fit" ? "contain" : "cover" }} />
        <div style={{ position: "absolute", inset: 0, borderRadius: radius, boxShadow: "inset 0 0 0 3px rgba(255,255,255,0.28), inset 0 2px 0 rgba(255,255,255,0.55)" }} />
      </div>
    </AbsoluteFill>
  );
};

const Cue: React.FC<{ cue: MediaCue; src: string; plateSrc: string; vertical: boolean; total: number; look?: MediaLook }> = ({ cue, src, plateSrc, vertical, total, look }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const stage = useStage();
  const { width, height } = stage;
  // The part of the frame that's seen: all of it, except on a feed version (its 4:5 window).
  const bandTop = stage.top;
  const band = stage.bottom - stage.top;
  const ease = Math.max(1, Math.round(EASE * fps));
  const opacity = total > ease * 2 ? interpolate(frame, [0, ease, total - ease, total], [0, 1, 1, 0], clamp) : 1;
  const startFrame = Math.round(cue.start * fps);

  if (cue.layout === "window") {
    // The presenter stays the main picture; the clip plays in a 9:16 frame on top, popping in slightly.
    const r = intoBand(windowRect(cue.box, vertical, width, height), stage);
    if (look === "creator") return <CreatorWindow cue={cue} src={src} total={total} rect={r} />;
    const pop = total > ease * 2 ? interpolate(frame, [0, ease * 2], [0.92, 1], clamp) : 1;
    const radius = Math.round(r.width * 0.07);
    return (
      <AbsoluteFill style={{ opacity }}>
        <div
          style={{
            position: "absolute",
            ...r,
            borderRadius: radius,
            overflow: "hidden",
            border: `${vertical ? 5 : 4}px solid rgba(255,255,255,0.92)`,
            boxShadow: "0 28px 70px rgba(0,0,0,0.55)",
            background: "#000",
            transform: `scale(${pop})`,
          }}
        >
          <ClipVideo src={src} cue={cue} fps={fps} total={total} style={{ ...COVER, objectFit: cue.fit === "fit" ? "contain" : "cover" }} />
        </div>
      </AbsoluteFill>
    );
  }

  if (cue.layout === "split") {
    // Vertical: clip on top, presenter below (cropped to the face's usual height). VSL: side by side.
    const clipBox: React.CSSProperties = vertical
      ? { position: "absolute", left: 0, top: bandTop, width, height: band / 2 }
      : { position: "absolute", left: 0, top: 0, width: width / 2, height };
    const meBox: React.CSSProperties = vertical
      ? { position: "absolute", left: 0, top: bandTop + band / 2, width, height: band / 2 }
      : { position: "absolute", left: width / 2, top: 0, width: width / 2, height };
    return (
      <AbsoluteFill style={{ opacity, background: "#000" }}>
        <div style={{ ...clipBox, overflow: "hidden", background: "#000" }}>
          <ClipVideo src={src} cue={cue} fps={fps} total={total} style={{ ...COVER, objectFit: "contain" }} />
        </div>
        <div style={{ ...meBox, overflow: "hidden" }}>
          <PresenterCopy src={plateSrc} startFrame={startFrame} style={{ ...COVER, objectPosition: vertical ? "50% 30%" : "50% 50%" }} />
        </div>
        <div style={{ position: "absolute", left: 0, ...(vertical ? { top: bandTop + band / 2 - 2, width, height: 4 } : { top: 0, left: width / 2 - 2, width: 4, height }), background: "rgba(255,255,255,0.9)" }} />
      </AbsoluteFill>
    );
  }

  const bubble =
    cue.layout === "corner"
      ? (() => {
          const w = Math.round(width * (vertical ? 0.34 : 0.22));
          const h = Math.round(w * (vertical ? 1.25 : 0.9));
          return { left: width - 40 - w, top: vertical ? FB_SAFE_TOP + 24 : 40, width: w, height: h };
        })()
      : null;
  // The new way: a full-screen clip settles in from a slight zoom.
  const settle = look === "creator" && !bubble ? interpolate(frame, [0, Math.round(0.5 * fps)], [1.08, 1], { ...clamp, easing: (t) => 1 - Math.pow(1 - t, 3) }) : 1;
  return (
    <AbsoluteFill style={{ opacity, background: "#000", ...(settle !== 1 ? { transform: `scale(${settle.toFixed(4)})` } : {}) }}>
      {stage.feed ? (
        // A feed version: the clip fills the 4:5 window (more of a wide clip shows than in the 9:16's crop).
        <div style={{ position: "absolute", left: 0, top: bandTop, width, height: band, overflow: "hidden" }}>
          <ClipVideo src={src} cue={cue} fps={fps} total={total} style={COVER} />
        </div>
      ) : (
        <ClipVideo src={src} cue={cue} fps={fps} total={total} style={COVER} />
      )}
      {bubble && (
        <div
          style={{
            position: "absolute",
            ...bubble,
            borderRadius: Math.round(bubble.width * 0.12),
            overflow: "hidden",
            border: `${vertical ? 5 : 4}px solid rgba(255,255,255,0.92)`,
            boxShadow: "0 24px 60px rgba(0,0,0,0.5)",
            background: "#000",
          }}
        >
          <PresenterCopy src={plateSrc} startFrame={startFrame} style={{ ...COVER, objectPosition: "50% 30%" }} />
        </div>
      )}
    </AbsoluteFill>
  );
};

export const MediaLayer: React.FC<{ media: MediaTrack; plateSrc: string; vertical: boolean; look?: MediaLook }> = ({ media, plateSrc, vertical, look }) => {
  const { fps, durationInFrames } = useVideoConfig();
  return (
    <AbsoluteFill style={{ pointerEvents: "none" }}>
      {media.cues.map((cue, i) => {
        const clip = media.clips[cue.clip];
        if (!clip?.src) return null;
        const from = Math.max(0, Math.round(cue.start * fps));
        const total = Math.min(durationInFrames - from, Math.round((cue.end - cue.start) * fps));
        if (total <= 0) return null;
        return (
          <Sequence key={i} from={from} durationInFrames={total} premountFor={fps}>
            <Cue cue={cue} src={clip.src} plateSrc={plateSrc} vertical={vertical} total={total} {...(look ? { look } : {})} />
          </Sequence>
        );
      })}
    </AbsoluteFill>
  );
};
