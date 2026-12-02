import React from "react";
import { AbsoluteFill, OffthreadVideo, Sequence, useVideoConfig } from "remotion";
import { cutPieces, type PlateCut } from "../cut";

/**
 * The final cut as the plate. <OffthreadVideo>, never <Video> (rulebook). The
 * cut already carries its processed audio. `volume` only in a reaction video
 * (quiet while the corner video plays); absence = full volume, as before.
 * `fit` only for your own video whose shape isn't the frame's ("contain" =
 * all of it, black bars around); absence = cover, as before.
 */
export const Plate: React.FC<{ src: string; volume?: (frame: number) => number; fit?: "contain" }> = ({ src, volume, fit }) => (
  <AbsoluteFill style={{ backgroundColor: "#000" }}>
    {src ? <OffthreadVideo src={src} style={{ width: "100%", height: "100%", objectFit: fit ?? "cover" }} {...(volume ? { volume } : {})} /> : null}
  </AbsoluteFill>
);

/**
 * Your own video, auto-cut (the Remotion tab): only the kept parts of the
 * upload, back to back at the cut's speed with the voice's pitch kept. Each
 * part is a Sequence that starts the video where that part begins; the next
 * part is mounted a second early so the preview doesn't stall at the joins.
 */
export const CutPlate: React.FC<{ src: string; cut: PlateCut; fit?: "contain" }> = ({ src, cut, fit }) => {
  const { fps } = useVideoConfig();
  const pieces = React.useMemo(() => cutPieces(cut, fps), [cut, fps]);
  return (
    <AbsoluteFill style={{ backgroundColor: "#000" }}>
      {src
        ? pieces.map((p, i) => (
            <Sequence key={i} from={p.from} durationInFrames={p.frames} premountFor={fps} name={`Part ${i + 1}`}>
              <OffthreadVideo
                src={src}
                trimBefore={p.trimBefore}
                playbackRate={cut.speed}
                preservePitch
                style={{ width: "100%", height: "100%", objectFit: fit ?? "cover" }}
              />
            </Sequence>
          ))
        : null}
    </AbsoluteFill>
  );
};
