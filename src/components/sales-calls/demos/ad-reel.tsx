"use client";

import { useState } from "react";
import dynamic from "next/dynamic";
import { pauseOthers } from "@/components/sales-calls/demos/one-at-a-time";
import { Play } from "lucide-react";
import { SAMPLE_ADS } from "@/lib/sales-calls/offer";

/**
 * Real Nexli video ads to watch (Dec 8 2026, Marcel: "show the Abby ad … I'm
 * actually going to share with you the playback IDs of those ads"): vertical
 * (1080 × 1920) Mux videos, side by side, one playing at a time with sound.
 */

const AvatarVideo = dynamic(() => import("@/components/launch-pad/avatar-video"), { ssr: false });
const poster = (id: string) => `https://image.mux.com/${id}/thumbnail.webp?time=2&width=540`;

export function AdReel() {
  const [playing, setPlaying] = useState<string | null>(null);
  return (
    <div className="-mx-1 flex snap-x snap-mandatory gap-3 overflow-x-auto px-1 pb-1 sm:mx-0 sm:grid sm:grid-cols-3 sm:overflow-visible sm:px-0" style={{ scrollbarWidth: "none" }}>
      {SAMPLE_ADS.map((ad) => (
        <figure key={ad.playbackId} className="w-[62%] shrink-0 snap-center sm:w-auto">
          <div className="relative aspect-[9/16] overflow-hidden rounded-2xl border border-white/10 bg-black shadow-xl shadow-black/40">
            {playing === ad.playbackId ? (
              <AvatarVideo playbackId={ad.playbackId} name={`${ad.name} ad`} mode="full" autoPlay poster={poster(ad.playbackId)} onPlaying={pauseOthers} />
            ) : (
              <button type="button" onClick={() => setPlaying(ad.playbackId)} className="group absolute inset-0" aria-label={`Play the ${ad.name} ad`}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={poster(ad.playbackId)} alt="" loading="lazy" className="h-full w-full object-cover transition duration-500 group-hover:scale-[1.03]" />
                <span className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent" />
                <span className="absolute left-1/2 top-1/2 flex h-12 w-12 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-white/90 shadow-xl transition group-hover:scale-110">
                  <Play className="ml-0.5 h-5 w-5 fill-[#020617] text-[#020617]" />
                </span>
              </button>
            )}
          </div>
          <figcaption className="mt-2 text-center text-xs font-semibold text-white/70">{ad.name}</figcaption>
        </figure>
      ))}
    </div>
  );
}
