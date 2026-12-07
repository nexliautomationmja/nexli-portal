"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { RainmakerCanvas } from "@/components/rainmaker/canvas";
import { SYNE } from "@/components/launch-pad";
import { NUM_FONT } from "@/components/engagement-launch-pad/styles";
import { Chip, SP, SvgIcon } from "@/components/creative-studio/canvas";
import type { YoutubeChapter, YoutubeOutline } from "@/lib/youtube-studio/shared";
import type { YoutubeVideoView } from "@/lib/youtube-studio/view";
import { YouTubeLogo } from "@/components/youtube-studio/youtube-logo";
import { YT_CTA_CLASSES, YT_GHOST, ytApi, ytHref, ytSend } from "@/components/youtube-studio/ui";
import { uploadVideoFrame } from "@/components/youtube-studio/upload";
import { ChapterBoard } from "@/components/youtube-studio/board";
import { ThumbnailCard } from "@/components/youtube-studio/thumbnail-card";

/**
 * One YouTube video (Nov 29 2026): the outline Claude writes (title options,
 * the hook, chapters with their beats and minutes), editable and revisable
 * from a note; then the chapters, made and run on the board.
 */
export function YoutubeVideo({ videoId }: { videoId: string }) {
  const router = useRouter();
  const [video, setVideo] = useState<YoutubeVideoView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [writing, setWriting] = useState<string | null>(null);
  const started = useRef(false);

  const load = useCallback(async () => {
    const r = await ytSend<YoutubeVideoView>(ytApi(videoId), "GET");
    if (r.ok) setVideo(r.data);
    else setError(r.error);
    return r.ok ? r.data : null;
  }, [videoId]);

  useEffect(() => {
    let off = false;
    void ytSend<YoutubeVideoView>(ytApi(videoId), "GET").then((r) => {
      if (off) return;
      if (r.ok) setVideo(r.data);
      else setError(r.error);
    });
    return () => {
      off = true;
    };
  }, [videoId]);

  const writeOutline = useCallback(
    async (note?: string) => {
      setError(null);
      setWriting(note ? "Claude is revising the outline…" : "Claude is planning the chapters…");
      const r = await ytSend<YoutubeVideoView>(ytApi(`${videoId}/outline`), "POST", note ? { note } : {});
      setWriting(null);
      if (r.ok) setVideo(r.data);
      else {
        setError(r.error);
        if (r.data) setVideo(r.data);
      }
    },
    [videoId]
  );

  // A free training lives in Creative Studio (Dec 7 2026): open its Part 1 there.
  const trainingPart1 = video?.kind === "training" ? (video.chapters.find((c) => c.index === 0) ?? video.chapters[0])?.id ?? null : null;
  useEffect(() => {
    if (trainingPart1) router.replace(`/dashboard/creative-studio/${trainingPart1}`);
  }, [trainingPart1, router]);

  // A new video: write its outline once.
  useEffect(() => {
    if (!video || video.outline || video.planning || writing || started.current || video.error) return;
    started.current = true;
    // Once it has started it never restarts on its own (a failure waits for the button).
    let fired = false;
    const t = setTimeout(() => {
      fired = true;
      void writeOutline();
    }, 0);
    return () => {
      clearTimeout(t);
      if (!fired) started.current = false;
    };
  }, [video, writing, writeOutline]);

  // Another tab is writing it: check back.
  useEffect(() => {
    if (!video?.planning || writing) return;
    const t = setInterval(() => void load(), 8000);
    return () => clearInterval(t);
  }, [video?.planning, writing, load]);

  async function remove() {
    if (!video || !confirm(`Delete “${video.title}”${video.chapters.length ? ` and its ${video.chapters.length} chapters` : ""}? This can't be undone.`)) return;
    const r = await ytSend(ytApi(video.id), "DELETE");
    if (r.ok) router.push(ytHref());
    else setError(r.error);
  }

  if (!video) {
    return (
      <RainmakerCanvas glow="red">
        <div className="mx-auto max-w-3xl px-4 py-16 text-center text-sm text-neutral-400">{error ?? "Loading…"}</div>
      </RainmakerCanvas>
    );
  }

  const made = video.chapters.length > 0;
  return (
    <RainmakerCanvas glow="red">
      <div className="mx-auto max-w-4xl px-3 pb-20 sm:px-6">
        <header className="sticky top-[calc(3.5rem+env(safe-area-inset-top))] z-20 -mx-3 flex items-center gap-2 border-b border-white/5 bg-[#020617]/85 px-3 py-2.5 backdrop-blur-xl sm:-mx-6 sm:gap-3 sm:px-6 sm:py-3 md:top-0">
          <Link href={ytHref()} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-white/10 text-neutral-400 hover:bg-white/5 hover:text-white" aria-label="Back to YouTube Studio">
            <SvgIcon d={SP.chevronLeft} />
          </Link>
          <YouTubeLogo className="hidden h-6 w-6 shrink-0 sm:block" />
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-base font-bold text-white sm:text-lg" style={SYNE}>
              {video.title}
            </h1>
            <p className="text-[11px] text-neutral-400">
              {video.kind === "training" ? "Free training · " : ""}
              {video.targetMinutes === 60 ? "1 hour" : `${video.targetMinutes} min`} after cuts · {video.broll ? "presenter + stock B-roll" : "presenter only"} · {video.presenter?.name ?? "Daniela"}
            </p>
          </div>
          <button type="button" onClick={() => void remove()} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-neutral-500 hover:bg-rose-500/10 hover:text-rose-300" aria-label="Delete video" title="Delete video">
            <SvgIcon d={SP.trash} size={16} />
          </button>
        </header>

        <div className="space-y-5 py-6">
          {error && <p className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-sm text-rose-200">{error}</p>}
          {!made && <FrameCard video={video} onChange={setVideo} onError={setError} />}
          {writing || (video.planning && !video.outline) ? (
            <div className="flex items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.04] px-4 py-4 text-sm text-neutral-200">
              <span className="h-5 w-5 shrink-0 animate-spin rounded-full border-2 border-red-400/30 border-t-red-400" aria-hidden="true" />
              {writing ?? "Claude is planning the chapters…"} This takes a minute or two.
            </div>
          ) : video.outline && made ? (
            <>
              {/* Made: the chapters lead; the outline they came from folds away. */}
              <ChapterBoard video={video} onVideo={setVideo} onError={setError} />
              {video.kind !== "training" && <ThumbnailCard videoId={video.id} />}
              <details className="group rounded-3xl border border-white/10 bg-white/[0.02]">
                <summary className="cursor-pointer list-none px-4 py-3 text-sm font-bold text-neutral-300 hover:text-white">
                  The outline <span className="font-normal text-neutral-500">· {video.outline.chapters.length} chapters · {video.outlineMinutes} min</span>
                </summary>
                <div className="px-2 pb-2">
                  <OutlineCard key={JSON.stringify(video.outline)} video={video} outline={video.outline} locked onChange={setVideo} onError={setError} onRevise={() => {}} />
                </div>
              </details>
            </>
          ) : video.outline ? (
            <>
              <OutlineCard key={JSON.stringify(video.outline)} video={video} outline={video.outline} locked={false} onChange={setVideo} onError={setError} onRevise={(n) => void writeOutline(n)} />
              <ChapterBoard video={video} onVideo={setVideo} onError={setError} />
            </>
          ) : (
            <button type="button" onClick={() => void writeOutline()} className={`${YT_CTA_CLASSES} !inline-flex`}>
              Write the outline
            </button>
          )}
        </div>
      </div>
    </RainmakerCanvas>
  );
}

/** The video's own frame (optional): pasted or picked; Manus makes one otherwise. */
function FrameCard({ video, onChange, onError }: { video: YoutubeVideoView; onChange: (v: YoutubeVideoView) => void; onError: (m: string) => void }) {
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  async function pick(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    try {
      onChange(await uploadVideoFrame(video.id, file));
    } catch (err) {
      onError(err instanceof Error ? err.message : "Couldn't upload the frame");
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.04] p-3">
      {video.frameUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={video.frameUrl} alt="The video's frame" className="h-20 w-36 rounded-xl border border-white/10 object-cover" />
      ) : (
        <span className="flex h-20 w-36 items-center justify-center rounded-xl border border-dashed border-white/15 text-[11px] text-neutral-500">No frame yet</span>
      )}
      <div className="min-w-0 flex-1">
        <p className="text-sm font-bold text-white">The look</p>
        <p className="text-[11px] leading-relaxed text-neutral-400">
          {video.frameUrl
            ? "Every chapter starts from this frame, so the whole video looks like one shoot."
            : "Add the presenter's 16:9 frame, or leave it: Manus makes one from the outline's shot when the chapters are made."}
        </p>
      </div>
      <button type="button" disabled={busy} onClick={() => input.current?.click()} className={YT_GHOST}>
        {busy ? "Uploading…" : video.frameUrl ? "Replace" : "Add a frame"}
      </button>
      <input ref={input} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => void pick(e.target.files?.[0])} />
    </div>
  );
}

/** The outline: title options, the hook, and the chapters (edit, reorder, add, remove), plus "revise with a note". */
function OutlineCard({
  video,
  outline,
  locked,
  onChange,
  onError,
  onRevise,
}: {
  video: YoutubeVideoView;
  outline: YoutubeOutline;
  locked: boolean;
  onChange: (v: YoutubeVideoView) => void;
  onError: (m: string) => void;
  onRevise: (note: string) => void;
}) {
  const [draft, setDraft] = useState<YoutubeChapter[]>(outline.chapters);
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const dirty = JSON.stringify(draft) !== JSON.stringify(outline.chapters);
  const total = Math.round(draft.reduce((t, c) => t + (Number(c.minutes) || 0), 0) * 10) / 10;

  const set = (i: number, patch: Partial<YoutubeChapter>) => setDraft((d) => d.map((c, j) => (j === i ? { ...c, ...patch } : c)));
  const move = (i: number, by: number) =>
    setDraft((d) => {
      const j = i + by;
      if (j < 0 || j >= d.length) return d;
      const next = [...d];
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });

  async function save() {
    setSaving(true);
    const r = await ytSend<YoutubeVideoView>(ytApi(video.id), "PATCH", { outline: { ...outline, chapters: draft } });
    setSaving(false);
    if (r.ok) onChange(r.data);
    else onError(r.error);
  }
  async function pickTitle(title: string) {
    const r = await ytSend<YoutubeVideoView>(ytApi(video.id), "PATCH", { title });
    if (r.ok) onChange(r.data);
    else onError(r.error);
  }

  return (
    <section className="rounded-3xl border border-white/10 bg-white/[0.04] p-4 backdrop-blur-sm sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-[15px] font-bold text-white" style={SYNE}>
          Outline
          <Chip tone={Math.abs(total - video.targetMinutes) <= 0.5 ? "green" : "amber"}>
            {total} of {video.targetMinutes} min · {draft.length} chapters
          </Chip>
        </h2>
        {locked && <Chip tone="neutral">Chapters made from it</Chip>}
      </div>

      {outline.titleOptions.length > 0 && (
        <div className="mt-4">
          <p className="text-[11px] font-bold uppercase tracking-[0.15em] text-neutral-400">Title</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {outline.titleOptions.map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => void pickTitle(t)}
                className={`rounded-full px-3 py-1.5 text-left text-xs font-semibold transition-colors ${t === video.title ? "bg-red-600 text-white" : "border border-white/10 bg-white/5 text-neutral-300 hover:text-white"}`}
              >
                {t}
              </button>
            ))}
          </div>
        </div>
      )}

      {outline.hook && (
        <div className="mt-4 rounded-2xl border border-red-500/20 bg-red-500/[0.06] px-3.5 py-3">
          <p className="text-[11px] font-bold uppercase tracking-[0.15em] text-red-200/80">The first 30 seconds</p>
          <p className="mt-1 text-sm leading-relaxed text-neutral-100">{outline.hook}</p>
        </div>
      )}

      <ol className="mt-4 space-y-2.5">
        {draft.map((c, i) => (
          <li key={i} className="rounded-2xl border border-white/10 bg-black/20 p-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-red-500/15 text-xs font-bold text-red-200" style={NUM_FONT}>
                {i + 1}
              </span>
              <input
                value={c.title}
                maxLength={40}
                disabled={locked}
                onChange={(e) => set(i, { title: e.target.value })}
                aria-label={`Chapter ${i + 1} title`}
                className="lp-input min-w-0 flex-1 !py-1.5 text-sm font-bold"
              />
              <label className="flex items-center gap-1 text-[11px] text-neutral-400">
                <input
                  type="number"
                  min={1}
                  max={10}
                  step={0.5}
                  value={c.minutes}
                  disabled={locked}
                  onChange={(e) => set(i, { minutes: Number(e.target.value) })}
                  aria-label={`Chapter ${i + 1} minutes`}
                  className="lp-input w-20 !py-1.5 text-sm"
                  style={NUM_FONT}
                />
                min
              </label>
              {!locked && (
                <span className="flex gap-1">
                  <button type="button" onClick={() => move(i, -1)} disabled={i === 0} className="h-8 w-8 rounded-full text-neutral-400 hover:bg-white/10 hover:text-white disabled:opacity-30" aria-label="Move up">
                    ↑
                  </button>
                  <button type="button" onClick={() => move(i, 1)} disabled={i === draft.length - 1} className="h-8 w-8 rounded-full text-neutral-400 hover:bg-white/10 hover:text-white disabled:opacity-30" aria-label="Move down">
                    ↓
                  </button>
                  <button type="button" onClick={() => setDraft((d) => d.filter((_, j) => j !== i))} disabled={draft.length <= 3} className="h-8 w-8 rounded-full text-neutral-500 hover:bg-rose-500/10 hover:text-rose-300 disabled:opacity-30" aria-label="Remove chapter">
                    ✕
                  </button>
                </span>
              )}
            </div>
            <textarea
              rows={2}
              value={c.summary}
              disabled={locked}
              onChange={(e) => set(i, { summary: e.target.value })}
              aria-label={`Chapter ${i + 1} summary`}
              className="lp-input mt-2 resize-none text-xs"
            />
            <textarea
              rows={Math.min(8, Math.max(2, c.beats.length))}
              value={c.beats.join("\n")}
              disabled={locked}
              onChange={(e) => set(i, { beats: e.target.value.split("\n") })}
              aria-label={`Chapter ${i + 1} beats, one per line`}
              className="lp-input mt-2 resize-none text-xs text-neutral-300"
            />
          </li>
        ))}
      </ol>

      {!locked && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => setDraft((d) => [...d, { title: "New chapter", summary: "", beats: [], minutes: 3 }])} className={YT_GHOST}>
            + Add a chapter
          </button>
          {dirty && (
            <>
              <button type="button" onClick={() => void save()} disabled={saving} className={`${YT_CTA_CLASSES} !inline-flex !min-h-9 !px-4 !py-2 !text-xs`}>
                {saving ? "Saving…" : "Save the outline"}
              </button>
              <button type="button" onClick={() => setDraft(outline.chapters)} className="min-h-9 px-2 text-xs font-semibold text-neutral-500 hover:text-white">
                Undo changes
              </button>
              <span className="text-[11px] text-neutral-500">Saving fits the minutes to {video.targetMinutes}.</span>
            </>
          )}
        </div>
      )}

      {!locked && (
        <form
          className="mt-4 flex flex-col gap-2 sm:flex-row"
          onSubmit={(e) => {
            e.preventDefault();
            if (note.trim()) {
              onRevise(note.trim());
              setNote("");
            }
          }}
        >
          <input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Change the plan, e.g. “add a chapter on pricing objections” · “more numbers in chapter 2”"
            aria-label="Revise the outline"
            className="lp-input min-w-0 flex-1 text-sm"
          />
          <button type="submit" disabled={!note.trim()} className={`${YT_GHOST} justify-center`}>
            Revise with Claude
          </button>
        </form>
      )}
    </section>
  );
}
