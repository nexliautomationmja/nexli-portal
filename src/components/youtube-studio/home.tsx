"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { RainmakerCanvas } from "@/components/rainmaker/canvas";
import { GradientText } from "@/components/creative-studio/canvas";
import { PresenterPicker } from "@/components/creative-studio/presenter-picker";
import { SYNE } from "@/components/launch-pad";
import { NUM_FONT } from "@/components/engagement-launch-pad/styles";
import { LENGTHS, estimate, fmtHours, type Length } from "@/lib/youtube-studio/shared";
import type { YoutubeVideoCard } from "@/lib/youtube-studio/view";
import { YouTubeLogo } from "@/components/youtube-studio/youtube-logo";
import { YT_CTA_CLASSES, YT_GHOST, ytApi, ytHref, ytSend } from "@/components/youtube-studio/ui";
import { uploadVideoFrame } from "@/components/youtube-studio/upload";

const NEXLI = { key: "nexli", kind: "nexli" as const, name: "Nexli" };
/** A new AWS account's Lambda limit (10) leaves 7 renderers; used until the real limit loads. */
const FALLBACK_RENDERERS = 7;

/**
 * YouTube Studio's home (Nov 29 2026): what the video is about, how long it
 * is after cuts (5–60 minutes, with what that takes), who presents, Daniela
 * only or with stock B-roll, an optional frame; then the recent videos.
 */
export function YoutubeHome() {
  const router = useRouter();
  const [topic, setTopic] = useState("");
  const [minutes, setMinutes] = useState<Length>(10);
  const [broll, setBroll] = useState(true);
  const [presenter, setPresenter] = useState<{ id: string; name: string } | null>(null);
  const [frame, setFrame] = useState<{ file: File; url: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [renderers, setRenderers] = useState<{ value: number; limit: number | null; known: boolean }>({ value: FALLBACK_RENDERERS, limit: null, known: false });
  const [credits, setCredits] = useState<number | null>(null);
  const [videos, setVideos] = useState<YoutubeVideoCard[] | null>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let off = false;
    fetch("/api/dashboard/creative-studio/aws")
      .then((r) => r.json())
      .then((b) => !off && b?.connected && typeof b.renderers === "number" && setRenderers({ value: b.renderers, limit: b.limit ?? null, known: Boolean(b.known) }))
      .catch(() => {});
    fetch("/api/dashboard/creative-studio/kling/status")
      .then((r) => r.json())
      .then((b) => !off && setCredits(typeof b?.credits === "number" ? b.credits : null))
      .catch(() => {});
    fetch(ytApi())
      .then((r) => r.json())
      .then((b) => !off && setVideos(Array.isArray(b?.videos) ? b.videos : []))
      .catch(() => !off && setVideos([]));
    return () => {
      off = true;
    };
  }, []);

  const pickFrame = useCallback((file: File | undefined) => {
    if (!file || !file.type.startsWith("image/")) return;
    setFrame((old) => {
      if (old) URL.revokeObjectURL(old.url);
      return { file, url: URL.createObjectURL(file) };
    });
  }, []);

  // Paste a frame anywhere on the page.
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const file = [...(e.clipboardData?.files ?? [])].find((f) => f.type.startsWith("image/"));
      if (file) pickFrame(file);
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [pickFrame]);

  const est = estimate(minutes, renderers.value);
  const short = credits !== null && credits < est.creditsWithRedos;

  async function create() {
    setError(null);
    setBusy("Creating the video…");
    const r = await ytSend<{ id: string }>(ytApi(), "POST", { topic, targetMinutes: minutes, presenterId: presenter?.id ?? null, broll });
    if (!r.ok) {
      setBusy(null);
      return setError(r.error);
    }
    if (frame) {
      setBusy("Uploading the frame…");
      try {
        await uploadVideoFrame(r.data.id, frame.file);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Couldn't upload the frame. Add it on the video's page.");
      }
    }
    router.push(ytHref(r.data.id));
  }

  return (
    <RainmakerCanvas glow="red">
      <div className="mx-auto max-w-3xl px-4 pb-16 pt-10 sm:px-6 sm:pt-16">
        <div className="lp-card flex justify-center">
          <span className="inline-flex items-center gap-2 rounded-full border border-red-500/30 bg-red-500/10 px-3.5 py-1.5 text-xs font-bold text-red-100">
            <YouTubeLogo className="h-4 w-4" /> YouTube Studio
          </span>
        </div>
        <h1 className="lp-card mt-5 text-center text-4xl font-bold tracking-tight text-white sm:text-5xl" style={{ ...SYNE, animationDelay: "0.05s" }}>
          What&apos;s the <GradientText tone="red">video</GradientText> about?
        </h1>
        <p className="lp-card mx-auto mt-3 max-w-xl text-center text-sm text-neutral-400 sm:text-base" style={{ animationDelay: "0.1s" }}>
          Pick the length and the topic. Claude plans the chapters, Kling makes {presenter ? `${presenter.name}'s` : "Daniela's"} clips, and each chapter is cut and edited like your VSLs, then joined into one video for YouTube.
        </p>

        <div className="lp-card mt-8 space-y-5 rounded-3xl border border-white/10 bg-white/[0.04] p-4 backdrop-blur-sm sm:p-6" style={{ animationDelay: "0.15s" }}>
          <div>
            <label htmlFor="yt-topic" className="text-[11px] font-bold uppercase tracking-[0.15em] text-neutral-400">
              Topic and angle
            </label>
            <textarea
              id="yt-topic"
              rows={3}
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              placeholder="e.g. Why CPA firms doing $1M–$5M stall, and the planning-first model that gets them to $5M: real numbers, three firm examples"
              className="lp-input mt-1.5 resize-none text-sm"
            />
          </div>

          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.15em] text-neutral-400">How long, after cuts?</p>
            <div className="mt-2 flex flex-wrap gap-2" role="radiogroup" aria-label="Length after cuts">
              {LENGTHS.map((m) => (
                <button
                  key={m}
                  type="button"
                  role="radio"
                  aria-checked={minutes === m}
                  onClick={() => setMinutes(m)}
                  className={`min-h-10 rounded-full px-4 text-sm font-bold transition-colors ${minutes === m ? "bg-red-600 text-white shadow-lg shadow-red-600/25" : "border border-white/10 bg-white/5 text-neutral-300 hover:bg-white/10 hover:text-white"}`}
                  style={NUM_FONT}
                >
                  {m === 60 ? "1 hour" : `${m} min`}
                </button>
              ))}
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
              <Stat label="Chapters" value={`${est.chapters}`} sub={`about ${est.chapterMinutes} min each`} />
              <Stat label="Kling clips" value={`${est.clips[0]}–${est.clips[1]}`} sub={`≈ ${est.words.toLocaleString("en-US")} words`} />
              <Stat
                label="Kling credits"
                value={`≈ ${est.credits.toLocaleString("en-US")}`}
                sub={credits === null ? "+ about 10% for redos" : `you have ${credits.toLocaleString("en-US")}`}
                warn={short}
              />
              <Stat label="Kling time" value={`${fmtHours(est.klingHours[0])}–${fmtHours(est.klingHours[1])}`} sub="depends on how many it runs at once" />
            </div>
            <p className="mt-2 text-[11px] leading-relaxed text-neutral-500">
              Each chapter is a VSL-sized video, so every step (script, Kling, cut, edit) stays within what&apos;s proven. Uses about {est.storageGb} GB of storage.
              {!renderers.known || renderers.value < 14
                ? ` Your AWS limit${renderers.limit ? ` (${renderers.limit})` : ""} keeps chapters short; raise it (Creative Studio shows how) for ~5-minute chapters.`
                : ""}
              {short ? " Your Kling balance won't cover it all: the clips it covers go first, the rest wait for a top-up." : ""}
            </p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-[0.15em] text-neutral-400">Look</p>
              <div className="mt-2 grid grid-cols-2 gap-2" role="radiogroup" aria-label="Look">
                {[
                  { v: false, title: "Presenter only", sub: "One setup, to camera" },
                  { v: true, title: "+ Stock B-roll", sub: "Claude cuts in real footage" },
                ].map((o) => (
                  <button
                    key={String(o.v)}
                    type="button"
                    role="radio"
                    aria-checked={broll === o.v}
                    onClick={() => setBroll(o.v)}
                    className={`rounded-2xl border px-3 py-2.5 text-left transition-colors ${broll === o.v ? "border-red-500/60 bg-red-500/10" : "border-white/10 bg-white/[0.03] hover:bg-white/[0.06]"}`}
                  >
                    <span className="block text-sm font-bold text-white">{o.title}</span>
                    <span className="block text-[11px] text-neutral-400">{o.sub}</span>
                  </button>
                ))}
              </div>
            </div>
            <div>
              <p className="text-[11px] font-bold uppercase tracking-[0.15em] text-neutral-400">Who presents</p>
              <div className="mt-2">
                <PresenterPicker studio={NEXLI} value={presenter} label="Presenter" onPick={(id, option) => setPresenter(id && option ? { id, name: option.name } : null)} />
              </div>
            </div>
          </div>

          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.15em] text-neutral-400">Frame (optional)</p>
            <div className="mt-2 flex flex-wrap items-center gap-3">
              {frame ? (
                <>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={frame.url} alt="The frame" className="h-20 w-36 rounded-xl border border-white/10 object-cover" />
                  <button type="button" onClick={() => setFrame(null)} className={YT_GHOST}>
                    Remove
                  </button>
                </>
              ) : (
                <button type="button" onClick={() => input.current?.click()} className={YT_GHOST}>
                  Add a 16:9 frame
                </button>
              )}
              <span className="text-[11px] text-neutral-500">Paste or pick one, or leave it: Manus makes the look from the outline.</span>
              <input ref={input} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => pickFrame(e.target.files?.[0])} />
            </div>
          </div>

          {error && <p className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-sm text-rose-200">{error}</p>}
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" onClick={() => void create()} disabled={Boolean(busy)} className={`${YT_CTA_CLASSES} !inline-flex`}>
              {busy ?? "Plan the video"}
            </button>
            <span className="text-xs text-neutral-500">Next: Claude writes the outline. Nothing goes to Kling until you approve.</span>
          </div>
        </div>

        <section className="lp-card mt-10" style={{ animationDelay: "0.2s" }}>
          <h2 className="text-sm font-bold uppercase tracking-[0.15em] text-neutral-400">Your YouTube videos</h2>
          {videos === null ? (
            <p className="mt-3 text-sm text-neutral-500">Loading…</p>
          ) : videos.length === 0 ? (
            <p className="mt-3 text-sm text-neutral-500">None yet. Your first one shows up here.</p>
          ) : (
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              {videos.map((v) => (
                <Link key={v.id} href={ytHref(v.id)} className="group flex gap-3 rounded-2xl border border-white/10 bg-white/[0.03] p-2.5 transition-colors hover:border-red-500/40">
                  <div className="relative h-16 w-28 shrink-0 overflow-hidden rounded-xl bg-black">
                    {v.frameUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={v.frameUrl} alt="" className="h-full w-full object-cover" />
                    ) : (
                      <span className="flex h-full items-center justify-center">
                        <YouTubeLogo className="h-6 w-6 opacity-70" />
                      </span>
                    )}
                    <span className="absolute bottom-1 right-1 rounded bg-black/80 px-1 text-[10px] font-bold text-white" style={NUM_FONT}>
                      {v.targetMinutes === 60 ? "1:00:00" : `${v.targetMinutes}:00`}
                    </span>
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="line-clamp-2 text-sm font-bold text-white group-hover:text-red-100">{v.title}</p>
                    <p className="mt-1 text-[11px] text-neutral-400">
                      {v.kind === "training" ? <span className="mr-1 rounded bg-blue-500/20 px-1.5 py-0.5 font-bold text-blue-200">Free training</span> : null}
                      {v.stage}
                      {v.broll ? " · B-roll" : ""}
                    </p>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </section>
      </div>
    </RainmakerCanvas>
  );
}

function Stat({ label, value, sub, warn = false }: { label: string; value: string; sub: string; warn?: boolean }) {
  return (
    <div className={`rounded-2xl border px-3 py-2 ${warn ? "border-amber-400/40 bg-amber-500/10" : "border-white/10 bg-black/20"}`}>
      <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-neutral-500">{label}</p>
      <p className={`text-base font-extrabold ${warn ? "text-amber-200" : "text-white"}`} style={NUM_FONT}>
        {value}
      </p>
      <p className="text-[11px] leading-snug text-neutral-400">{sub}</p>
    </div>
  );
}
