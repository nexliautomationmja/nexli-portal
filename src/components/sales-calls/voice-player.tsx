"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AudioLines, Pause, Play, RotateCcw, RotateCw } from "lucide-react";
import { pauseOthers } from "@/components/sales-calls/demos/one-at-a-time";
import type { VoiceCue } from "@/lib/sales-calls/types";

/**
 * Daniela's voice note on the prospect's analysis (Dec 8 2026): her portrait,
 * a voice-note waveform to play and scrub, 15-second skips, speed, and the
 * read-along under it, each sentence lit as she says it (tap one to jump
 * there).
 */

/** Her profile photo (Dec 8 2026, Marcel's picture of her at the desk), cropped square to her face and shown as a circle. */
export const DANIELA_PORTRAIT = "/sales-calls/daniela.webp";
const SPEEDS = [1, 1.25, 1.5, 2];
const BARS = 64;

const clock = (s: number) => {
  const t = Math.max(0, Math.floor(s));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`;
};

/** The same voice-note shape every time (no audio analysis needed). */
function bars(n: number): number[] {
  let seed = 7;
  const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  return Array.from({ length: n }, (_, i) => {
    const swell = 0.55 + 0.45 * Math.sin((i / n) * Math.PI * 3.1 + 0.6) ** 2;
    return Math.max(0.18, Math.min(1, swell * (0.45 + rand() * 0.75)));
  });
}

export function VoicePlayer({ src, seconds, cues, firstName }: { src: string; seconds: number; cues: VoiceCue[]; firstName?: string }) {
  const audio = useRef<HTMLAudioElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [t, setT] = useState(0);
  const [dur, setDur] = useState(seconds);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [failed, setFailed] = useState(false);
  const shape = useMemo(() => bars(BARS), []);
  const progress = dur > 0 ? Math.min(1, t / dur) : 0;

  // The sentence she's saying.
  let active = -1;
  for (let i = 0; i < cues.length; i++) if (cues[i].t <= t + 0.05) active = i;
  if (!playing && t === 0) active = -1;

  // Smooth progress while playing (timeupdate alone ticks ~4 times a second).
  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    const tick = () => {
      if (audio.current) setT(audio.current.currentTime);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing]);

  // Keep the lit sentence in view inside the read-along (never scrolls the page).
  useEffect(() => {
    if (!playing || active < 0 || !list.current) return;
    const el = list.current.querySelector<HTMLElement>(`[data-cue="${active}"]`);
    if (!el) return;
    const box = list.current;
    const top = el.offsetTop - box.offsetTop;
    if (top < box.scrollTop + 24 || top > box.scrollTop + box.clientHeight - 64) box.scrollTo({ top: Math.max(0, top - box.clientHeight / 3), behavior: "smooth" });
  }, [active, playing]);

  const toggle = useCallback(() => {
    const a = audio.current;
    if (!a) return;
    if (a.paused) void a.play().catch(() => setFailed(true));
    else a.pause();
  }, []);
  const seek = (to: number) => {
    const a = audio.current;
    if (!a) return;
    a.currentTime = Math.max(0, Math.min(dur || a.duration || 0, to));
    setT(a.currentTime);
  };
  const seekAt = (clientX: number, el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    seek(((clientX - r.left) / r.width) * dur);
  };
  const jump = (i: number) => {
    seek(cues[i].t);
    if (audio.current?.paused) void audio.current.play().catch(() => setFailed(true));
  };
  const nextSpeed = () => {
    const s = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length];
    setSpeed(s);
    if (audio.current) audio.current.playbackRate = s;
  };

  // Paragraphs of sentences, for the read-along.
  const paras: { i: number; text: string }[][] = [];
  cues.forEach((c, i) => {
    if (c.p || !paras.length) paras.push([]);
    paras[paras.length - 1].push({ i, text: c.text });
  });

  return (
    <div>
      <audio
        ref={audio}
        src={src}
        preload="metadata"
        data-solo=""
        onLoadedMetadata={(e) => Number.isFinite(e.currentTarget.duration) && e.currentTarget.duration > 0 && setDur(e.currentTarget.duration)}
        onPlay={(e) => {
          pauseOthers(e);
          setPlaying(true);
        }}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
        onTimeUpdate={(e) => setT(e.currentTarget.currentTime)}
        onError={() => setFailed(true)}
      />

      <div className="flex items-center gap-4 sm:gap-5">
        <div className="relative shrink-0">
          {playing && <span aria-hidden="true" className="absolute -inset-1.5 animate-pulse rounded-full ring-4 ring-cyan-400/30 motion-reduce:animate-none" />}
          <span className={`relative block aspect-square h-[72px] w-[72px] overflow-hidden rounded-full ring-2 ring-offset-2 ring-offset-[#0b1430] sm:h-24 sm:w-24 ${playing ? "ring-cyan-300" : "ring-white/25"}`}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={DANIELA_PORTRAIT} alt="Daniela, Nexli's AI avatar" width={480} height={480} className="h-full w-full rounded-full object-cover" />
          </span>
        </div>
        <div className="min-w-0">
          <p className="text-lg font-bold leading-tight text-white sm:text-xl">Daniela</p>
          <p className="mt-0.5 text-[13px] text-neutral-400">Nexli&apos;s AI avatar</p>
          <p className="mt-1.5 inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.16em] text-cyan-300">
            <AudioLines className="h-3.5 w-3.5" /> Voice note · {clock(dur)}
          </p>
        </div>
      </div>

      <div className="mt-5 rounded-2xl border border-white/10 bg-black/25 p-3 sm:p-4">
        <div className="flex items-center gap-3 sm:gap-4">
          <button
            type="button"
            onClick={toggle}
            aria-label={playing ? "Pause" : `Play Daniela's voice note${firstName ? ` for ${firstName}` : ""}`}
            className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-blue-600 to-cyan-500 text-white shadow-xl shadow-cyan-500/25 transition hover:scale-105 active:scale-95"
          >
            {playing ? <Pause className="h-6 w-6 fill-white" /> : <Play className="ml-0.5 h-6 w-6 fill-white" />}
          </button>
          <div
            role="slider"
            tabIndex={0}
            aria-label="Where you are in the voice note"
            aria-valuemin={0}
            aria-valuemax={Math.round(dur)}
            aria-valuenow={Math.round(t)}
            aria-valuetext={`${clock(t)} of ${clock(dur)}`}
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              seekAt(e.clientX, e.currentTarget);
            }}
            onPointerMove={(e) => {
              if (e.currentTarget.hasPointerCapture(e.pointerId)) seekAt(e.clientX, e.currentTarget);
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowRight") seek(t + 5);
              else if (e.key === "ArrowLeft") seek(t - 5);
              else if (e.key === " " || e.key === "Enter") {
                e.preventDefault();
                toggle();
              } else return;
              e.preventDefault();
            }}
            className="flex h-14 min-w-0 flex-1 cursor-pointer touch-none select-none items-center gap-[2px] outline-none focus-visible:rounded-lg focus-visible:ring-2 focus-visible:ring-cyan-400/60 sm:gap-[3px]"
          >
            {shape.map((h, i) => (
              <span
                key={i}
                aria-hidden="true"
                className={`min-w-0 flex-1 rounded-full transition-colors duration-150 ${(i + 0.5) / BARS <= progress ? "bg-cyan-300" : "bg-white/20"} ${i % 2 ? "max-[420px]:hidden" : ""}`}
                style={{ height: `${Math.round(h * 100)}%` }}
              />
            ))}
          </div>
        </div>
        <div className="mt-2 flex items-center justify-between gap-2 pl-[4.25rem] sm:pl-[4.5rem]">
          <span className="text-xs font-semibold tabular-nums text-neutral-400">
            {clock(t)} / {clock(dur)}
          </span>
          <span className="flex items-center gap-1">
            <button type="button" onClick={() => seek(t - 15)} aria-label="Back 15 seconds" className="flex h-9 w-9 items-center justify-center rounded-full text-neutral-300 transition hover:bg-white/10 hover:text-white">
              <RotateCcw className="h-4 w-4" />
            </button>
            <button type="button" onClick={() => seek(t + 15)} aria-label="Forward 15 seconds" className="flex h-9 w-9 items-center justify-center rounded-full text-neutral-300 transition hover:bg-white/10 hover:text-white">
              <RotateCw className="h-4 w-4" />
            </button>
            <button type="button" onClick={nextSpeed} aria-label={`Speed ${speed}×`} className="min-h-9 min-w-12 rounded-full border border-white/15 px-2.5 text-xs font-bold tabular-nums text-white transition hover:bg-white/10">
              {speed}×
            </button>
          </span>
        </div>
        {failed && <p className="mt-2 text-xs text-rose-300">The voice note didn&apos;t load. Refresh the page and try again.</p>}
      </div>

      {paras.length > 0 && (
        <div className="mt-5">
          <p className="text-[10px] font-black uppercase tracking-[0.2em] text-neutral-400">Read along · tap a line to hear it</p>
          <div ref={list} className="relative mt-2 max-h-[420px] overflow-y-auto overscroll-contain rounded-2xl border border-white/10 bg-white/[0.03] px-4 py-3 sm:px-5 sm:py-4" style={{ scrollbarWidth: "thin" }}>
            {paras.map((p, k) => (
              <p key={k} className="mt-3 text-[15px] leading-relaxed first:mt-0">
                {p.map(({ i, text }) => (
                  <span
                    key={i}
                    data-cue={i}
                    role="button"
                    tabIndex={0}
                    onClick={() => jump(i)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        jump(i);
                      }
                    }}
                    className={`cursor-pointer rounded px-0.5 transition-colors duration-200 hover:text-white ${i === active ? "bg-cyan-400/15 text-white" : active >= 0 && i < active ? "text-neutral-300" : "text-neutral-400"}`}
                  >
                    {text}{" "}
                  </span>
                ))}
              </p>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
