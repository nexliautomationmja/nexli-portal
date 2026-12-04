"use client";

import { useEffect, useRef } from "react";
import { Player, type PlayerRef } from "@remotion/player";
import { RIGS, frameSize } from "@/remotion/Root";
import { FPS, type EditProps } from "@/remotion/types";

/**
 * Live preview of the edit: the same Remotion composition Lambda renders,
 * playing the real final cut. Loaded client-only (next/dynamic) so the
 * Remotion runtime and fonts only load on the edit step.
 */
export default function EditPreview({
  props,
  seek,
  interactive = true,
  onPlayer,
}: {
  props: EditProps;
  /** Jump to t seconds (n changes on every request); play unless `still`. */
  seek: { t: number; n: number; still?: boolean } | null;
  /** Off while placing things: no controls, no click-to-play. */
  interactive?: boolean;
  /** Hands the parent a way to read the playhead (seconds) when it needs it. */
  onPlayer?: (now: () => number) => void;
}) {
  const ref = useRef<PlayerRef>(null);
  // 9:16, its 4:5 feed version (props.feed), or 16:9.
  const { width, height } = frameSize(props);

  useEffect(() => {
    onPlayer?.(() => (ref.current?.getCurrentFrame() ?? 0) / FPS);
  }, [onPlayer]);

  useEffect(() => {
    if (!seek || !ref.current) return;
    ref.current.seekTo(Math.max(0, Math.round(seek.t * FPS)));
    if (seek.still) ref.current.pause();
    else ref.current.play();
  }, [seek]);

  return (
    <Player
      ref={ref}
      component={RIGS[props.style]}
      inputProps={props}
      durationInFrames={Math.max(1, Math.round(FPS * props.durationS))}
      fps={FPS}
      compositionWidth={width}
      compositionHeight={height}
      controls={interactive}
      clickToPlay={interactive}
      doubleClickToFullscreen={interactive}
      spaceKeyToPlayOrPause={interactive}
      // The new way's sound effects play through shared audio tags; a few spare (see creator/shared.tsx SfxTrack).
      numberOfSharedAudioTags={8}
      style={{ width: "100%", aspectRatio: `${width} / ${height}`, backgroundColor: "#000" }}
    />
  );
}
