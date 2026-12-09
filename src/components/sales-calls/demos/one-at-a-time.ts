/**
 * One voice at a time on the prospect's analysis: when a video or Daniela's
 * voice note starts, everything else playing on the page pauses (an avatar
 * intro, an ad and the voice note must never talk over each other).
 */
export function pauseOthers(e?: unknown) {
  const self = (e as { target?: unknown } | undefined)?.target;
  document.querySelectorAll<HTMLMediaElement>("mux-player, audio[data-solo]").forEach((m) => {
    if (m !== self && !m.paused) m.pause();
  });
}
