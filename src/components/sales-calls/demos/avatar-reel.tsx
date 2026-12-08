"use client";

import { useState } from "react";
import dynamic from "next/dynamic";
import { pauseOthers } from "@/components/sales-calls/demos/one-at-a-time";
import { ChevronLeft, ChevronRight, Play } from "lucide-react";
import { AI_AVATAR_ROSTER, portraitUrl } from "@/lib/ai-avatar-roster";

/**
 * The AI avatar library to click through (Dec 8 2026, Marcel: "Show the AI
 * avatars … I want them to have the ability to click through it"): the
 * library on the portal's roster (the same as nexli.net/ai-avatars), one at a
 * time with her intro video on a tap, arrows, and every portrait in a strip.
 */

const AvatarVideo = dynamic(() => import("@/components/launch-pad/avatar-video"), { ssr: false });

export function AvatarReel() {
  const list = AI_AVATAR_ROSTER;
  const [i, setI] = useState(0);
  const [playing, setPlaying] = useState(false);
  const a = list[i];
  const go = (n: number) => {
    setI((n + list.length) % list.length);
    setPlaying(false);
  };

  return (
    <div className="rounded-2xl border border-white/10 bg-[linear-gradient(160deg,#101c33_0%,#0a1020_100%)] p-4 sm:p-5">
      <div className="flex flex-col items-center gap-5 sm:flex-row sm:items-center">
        <div className="relative aspect-[9/16] w-[200px] shrink-0 overflow-hidden rounded-2xl border border-white/10 bg-black shadow-2xl shadow-violet-900/30 sm:w-[220px]">
          {playing ? (
            <AvatarVideo key={a.slug} playbackId={a.playbackId} name={a.name} mode="full" autoPlay poster={portraitUrl(a.slug)} onPlaying={pauseOthers} />
          ) : (
            <button type="button" onClick={() => setPlaying(true)} className="group absolute inset-0" aria-label={`Play ${a.name}'s intro`}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={portraitUrl(a.slug)} alt={`${a.name}, AI avatar`} className="h-full w-full object-cover transition duration-500 group-hover:scale-[1.03]" />
              <span className="absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-transparent" />
              <span className="absolute left-1/2 top-1/2 flex h-14 w-14 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-white/90 shadow-xl transition group-hover:scale-110">
                <Play className="ml-0.5 h-6 w-6 fill-[#020617] text-[#020617]" />
              </span>
              <span className="absolute bottom-3 left-3 text-left">
                <span className="block text-lg font-bold text-white">{a.name}</span>
                <span className="block text-[10px] font-black uppercase tracking-[0.18em] text-white/70">Tap to hear her</span>
              </span>
            </button>
          )}
        </div>

        <div className="min-w-0 flex-1 text-center sm:text-left">
          <p className="text-[10px] font-black uppercase tracking-[0.2em] text-violet-300">
            The AI avatar library · {i + 1} of {list.length}
          </p>
          <p className="mt-1 text-2xl font-bold text-white">{a.name}</p>
          <p className="mt-2 text-[13.5px] leading-relaxed text-white/65">
            Each avatar has her own face and voice. One becomes your firm&apos;s: she fronts your ads and teaches your training. One avatar, one firm: while she&apos;s yours, no other firm can have her.
          </p>
          <div className="mt-4 flex items-center justify-center gap-2 sm:justify-start">
            <button type="button" onClick={() => go(i - 1)} className="flex h-11 w-11 items-center justify-center rounded-full border border-white/15 bg-white/5 text-white transition hover:bg-white/10" aria-label="Previous avatar">
              <ChevronLeft className="h-5 w-5" />
            </button>
            <button type="button" onClick={() => go(i + 1)} className="flex h-11 w-11 items-center justify-center rounded-full border border-white/15 bg-white/5 text-white transition hover:bg-white/10" aria-label="Next avatar">
              <ChevronRight className="h-5 w-5" />
            </button>
            {!playing && (
              <button type="button" onClick={() => setPlaying(true)} className="ml-1 inline-flex min-h-11 items-center gap-1.5 rounded-full bg-violet-600 px-4 text-sm font-bold text-white transition hover:bg-violet-500">
                <Play className="h-4 w-4 fill-white" /> Play her intro
              </button>
            )}
          </div>
        </div>
      </div>

      <div className="mt-4 flex gap-2 overflow-x-auto pb-1" style={{ scrollbarWidth: "none" }} role="list" aria-label="Every avatar">
        {list.map((x, j) => (
          <button
            key={x.slug}
            type="button"
            role="listitem"
            onClick={() => go(j)}
            aria-label={x.name}
            aria-current={j === i}
            className={`relative aspect-[9/16] w-12 shrink-0 overflow-hidden rounded-lg border-2 transition ${j === i ? "border-violet-400" : "border-transparent opacity-60 hover:opacity-100"}`}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={portraitUrl(x.slug)} alt="" loading="lazy" className="h-full w-full object-cover" />
          </button>
        ))}
      </div>
    </div>
  );
}
