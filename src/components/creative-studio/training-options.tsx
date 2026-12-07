"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { NUM_FONT } from "@/components/engagement-launch-pad/styles";
import { estimate, fmtHours, TRAINING_LENGTHS } from "@/lib/youtube-studio/shared";
import type { YoutubeVideoCard } from "@/lib/youtube-studio/view";
import { ytApi } from "@/components/youtube-studio/ui";

/**
 * A Nexli VSL in training style (Dec 7 2026, Marcel: "more of a VSL that is
 * going to be like a free training … 20, 25 to 30 minutes"): the length and
 * what it takes, Daniela only or with stock B-roll, and the trainings made so
 * far. It's built in chapters the YouTube Studio way, so it opens there.
 */

export type TrainingMinutes = (typeof TRAINING_LENGTHS)[number];

/** A new AWS account's Lambda limit (10) leaves 7 renderers; used until the real limit loads. */
const FALLBACK_RENDERERS = 7;

export function TrainingOptions({
  minutes,
  onMinutes,
  broll,
  onBroll,
}: {
  minutes: TrainingMinutes;
  onMinutes: (m: TrainingMinutes) => void;
  broll: boolean;
  onBroll: (b: boolean) => void;
}) {
  const [renderers, setRenderers] = useState(FALLBACK_RENDERERS);
  const [credits, setCredits] = useState<number | null>(null);
  const [trainings, setTrainings] = useState<YoutubeVideoCard[] | null>(null);

  useEffect(() => {
    let off = false;
    fetch("/api/dashboard/creative-studio/aws")
      .then((r) => r.json())
      .then((b) => !off && b?.connected && typeof b.renderers === "number" && setRenderers(b.renderers))
      .catch(() => {});
    fetch("/api/dashboard/creative-studio/kling/status")
      .then((r) => r.json())
      .then((b) => !off && setCredits(typeof b?.credits === "number" ? b.credits : null))
      .catch(() => {});
    fetch(`${ytApi()}?kind=training`)
      .then((r) => r.json())
      .then((b) => !off && setTrainings(Array.isArray(b?.videos) ? (b.videos as YoutubeVideoCard[]).filter((v) => v.kind === "training" && v.firstChapterId) : []))
      .catch(() => !off && setTrainings([]));
    return () => {
      off = true;
    };
  }, []);

  const est = estimate(minutes, renderers);
  const short = credits !== null && credits < est.creditsWithRedos;

  return (
    <div className="w-full max-w-3xl space-y-3 rounded-2xl border border-white/10 bg-white/[0.04] p-3 sm:p-4">
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-neutral-400">How long, after cuts?</p>
        <span className="inline-flex rounded-full border border-white/10 bg-black/30 p-0.5" role="radiogroup" aria-label="Training length">
          {TRAINING_LENGTHS.map((m) => (
            <button
              key={m}
              type="button"
              role="radio"
              aria-checked={minutes === m}
              onClick={() => onMinutes(m)}
              className={`min-h-9 rounded-full px-3.5 text-xs font-bold ${minutes === m ? "bg-blue-600 text-white" : "text-neutral-300 hover:text-white"}`}
              style={NUM_FONT}
            >
              {m} min
            </button>
          ))}
        </span>
        <span className="inline-flex rounded-full border border-white/10 bg-black/30 p-0.5" role="radiogroup" aria-label="Look">
          {[
            { v: false, label: "Daniela only" },
            { v: true, label: "+ Stock B-roll" },
          ].map((o) => (
            <button
              key={String(o.v)}
              type="button"
              role="radio"
              aria-checked={broll === o.v}
              onClick={() => onBroll(o.v)}
              className={`min-h-9 rounded-full px-3.5 text-xs font-bold ${broll === o.v ? "bg-blue-600 text-white" : "text-neutral-300 hover:text-white"}`}
            >
              {o.label}
            </button>
          ))}
        </span>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Stat label="Modules" value={`${est.chapters}`} sub={`about ${est.chapterMinutes} min each`} />
        <Stat label="Kling clips" value={`${est.clips[0]}–${est.clips[1]}`} sub={`≈ ${est.words.toLocaleString("en-US")} words`} />
        <Stat label="Kling credits" value={`≈ ${est.credits.toLocaleString("en-US")}`} sub={credits === null ? "+ about 10% for redos" : `you have ${credits.toLocaleString("en-US")}`} warn={short} />
        <Stat label="Kling time" value={`${fmtHours(est.klingHours[0])}–${fmtHours(est.klingHours[1])}`} sub="depends on how many run at once" />
      </div>
      <p className="text-[11px] leading-relaxed text-neutral-400">
        Claude plans the modules (it teaches the three pillars and the system under them unless you say otherwise), then it opens on Part 1 like any VSL: pick Daniela&apos;s frame, read the scripts, approve them, then each part is made and edited like a VSL and they&apos;re joined into one video. It ends on a soft next step: the offer stated exactly, then &ldquo;click below&rdquo;. Nothing goes to Kling until you approve.
        {short ? " Your Kling balance won't cover it all: the clips it covers go first, the rest wait for a top-up." : ""}
      </p>
      {trainings && trainings.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          <span className="font-bold uppercase tracking-[0.12em] text-neutral-500">Your trainings</span>
          {trainings.slice(0, 6).map((t) => (
            <Link key={t.id} href={`/dashboard/creative-studio/${t.firstChapterId}`} className="max-w-[16rem] truncate rounded-full border border-white/10 bg-white/5 px-2.5 py-1 font-semibold text-neutral-200 hover:border-blue-400/40 hover:text-white">
              {t.title} · {t.stage}
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

function Stat({ label, value, sub, warn = false }: { label: string; value: string; sub: string; warn?: boolean }) {
  return (
    <div className={`rounded-xl border px-3 py-2 ${warn ? "border-amber-400/40 bg-amber-500/10" : "border-white/10 bg-black/20"}`}>
      <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-neutral-500">{label}</p>
      <p className={`text-base font-extrabold ${warn ? "text-amber-200" : "text-white"}`} style={NUM_FONT}>
        {value}
      </p>
      <p className="text-[11px] leading-snug text-neutral-400">{sub}</p>
    </div>
  );
}
