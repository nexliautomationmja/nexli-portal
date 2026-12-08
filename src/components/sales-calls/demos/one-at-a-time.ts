/**
 * One video at a time on the prospect's analysis: when a video starts, every
 * other Mux player on the page pauses (an avatar intro and an ad must never
 * talk over each other).
 */
export function pauseOthers(e?: unknown) {
  const self = (e as { target?: unknown } | undefined)?.target;
  document.querySelectorAll<HTMLMediaElement>("mux-player").forEach((m) => {
    if (m !== self && !m.paused) m.pause();
  });
}
