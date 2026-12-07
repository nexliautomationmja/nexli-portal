"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ProjectDetail } from "@/lib/creative-studio/service";
import { SYNE } from "@/components/launch-pad";
import { NUM_FONT } from "@/components/engagement-launch-pad/styles";
import { api, send, studioHref } from "@/components/creative-studio/client";
import { AssistantCard, CAPTIONS_ICON, Chip, ErrorStrip, SP, ScrollJump, StudioCanvas, SvgIcon, ThinkingCard } from "@/components/creative-studio/canvas";
import { Composer, type ComposerSubmit } from "@/components/creative-studio/composer";
import { EditCard, measureDuration } from "@/components/creative-studio/edit-card";
import { uploadFinalCut } from "@/components/creative-studio/final-cut-card";
import { OWN_MAX_BYTES, formatForShape, readVideoShape, uploadingLabel, videoMime } from "@/components/creative-studio/own-videos";
import { OwnCutCard } from "@/components/creative-studio/own-cut-card";
import { clearRenderCopies, forUpload, heavyNote } from "@/components/creative-studio/render-copy";
import { OwnScreenCard } from "@/components/creative-studio/own-screen-card";

/**
 * Your own video (the Remotion tab): the upload, its auto-cut (fillers out,
 * pauses tightened, 1.2×), your screen recording if you made one (lined up
 * and shown beside you), then the Remotion edit — asked step by step, old
 * way or new way — changed in the chat box like any edit. No frame, script
 * or Kling.
 */
export function OwnVideoThread({ detail, onChange }: { detail: ProjectDetail; onChange: (d: ProjectDetail) => void }) {
  const router = useRouter();
  const p = detail.project;
  const [error, setError] = useState<string | null>(null);
  const [working, setWorking] = useState<{ label: string; detail?: string } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const video = detail.finalCuts[detail.finalCuts.length - 1];
  const latest = detail.edits[detail.edits.length - 1];
  const rendering = latest?.status === "rendering";

  /** A new upload replaces the video (the edit card then offers to put the edit on it). */
  async function replace(original: File, note = "") {
    if (!videoMime(original)) return setError("Upload an MP4 or MOV video.");
    if (rendering) return setError("Wait for the render to finish first.");
    setError(null);
    setWorking({ label: "Reading your video…" });
    try {
      // Too heavy to render (4K, very high bitrate)? A 1080p copy goes up instead (render-copy.ts).
      const ready = await forUpload(original, (label) => setWorking({ label }));
      const file = ready.file;
      const mime = videoMime(file);
      if (file.size > OWN_MAX_BYTES) throw new Error(`That file is ${Math.round(file.size / 1e6)} MB. Upload one under 3 GB (export it at 1080p).`);
      const shape = await readVideoShape(file);
      let d = await uploadFinalCut(p.id, new File([file], file.name, { type: mime }), note, shape, (done) => setWorking({ label: uploadingLabel(file, done) }));
      // A wide video replacing a vertical one (or the other way round) changes the frame for the next edit.
      const format = formatForShape(shape);
      if (shape && format !== p.format) {
        const r = await send(api(p.id), "PATCH", { format });
        if (r.ok) d = r.data;
      }
      onChange(d);
      if (ready.copied) void clearRenderCopies();
      if (ready.note) setError(ready.note);
    } catch (err) {
      setError(err instanceof Error ? `Upload failed: ${err.message}` : "Upload failed");
    } finally {
      setWorking(null);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  async function onSubmit({ text, images, video: attached }: ComposerSubmit): Promise<boolean> {
    setError(null);
    if (attached) {
      await replace(attached, text);
      return true;
    }
    if (images.length > 0) {
      setError("This edit works on your video. Attach a video to replace it, or type what to change.");
      return false;
    }
    if (!text) return false;
    if (!video) {
      setError("Upload your video first.");
      return false;
    }
    setWorking(latest ? { label: "Claude is changing the edit…", detail: `“${text}”` } : { label: "Claude is building your edit…", detail: `“${text}”` });
    const r = latest
      ? await send(api(`${p.id}/edit/revise`), "POST", { note: text })
      : await send(api(`${p.id}/edit/start`), "POST", { style: "custom", instruction: text, finalCutId: video.id, durationS: video.url ? await measureDuration(video.url) : null });
    setWorking(null);
    if (!r.ok) {
      setError(r.error);
      return false;
    }
    onChange(r.data);
    return true;
  }

  async function remove() {
    if (!confirm(`Delete "${p.title}", its video and every edit of it? This can't be undone.`)) return;
    const r = await send(api(p.id), "DELETE");
    if (r.ok) router.push(studioHref(p.studio.key, "remotion"));
    else setError(r.error);
  }

  const shape = video?.width && video?.height ? `${video.width}×${video.height}` : null;

  return (
    <StudioCanvas>
      <div id="studio-column" className="mx-auto flex min-h-[calc(100dvh-3rem)] max-w-3xl flex-col px-3 sm:px-6">
        {/* Sticks under the fixed phone top bar (md+: to the top of the window). */}
        <header className="sticky top-[calc(3.5rem+env(safe-area-inset-top))] z-20 -mx-3 flex items-center gap-2 border-b border-white/5 bg-[#020617]/85 px-3 py-2.5 backdrop-blur-xl sm:-mx-6 sm:gap-3 sm:px-6 sm:py-3 md:top-0">
          <Link
            href={studioHref(p.studio.key, "remotion")}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-white/10 text-neutral-400 hover:bg-white/5 hover:text-white"
            aria-label="Back to the Remotion tab"
          >
            <SvgIcon d={SP.chevronLeft} />
          </Link>
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-base font-bold text-white sm:text-lg" style={SYNE}>
              {p.title}
            </h1>
            <div className="flex flex-wrap items-center gap-2">
              <Link href={studioHref(p.studio.key, "remotion")} className="inline-flex min-h-6 items-center text-[11px] font-semibold text-cyan-300 hover:text-white">
                Remotion · your own video
              </Link>
              <Link
                href={studioHref(p.studio.key)}
                className={`inline-flex min-h-6 items-center text-[11px] font-semibold hover:text-white ${p.studio.kind === "client" ? "text-violet-300" : "text-neutral-400"}`}
              >
                {p.studio.name} studio
              </Link>
            </div>
          </div>
          <button type="button" onClick={remove} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-neutral-500 hover:bg-rose-500/10 hover:text-rose-300" aria-label="Delete video" title="Delete video">
            <SvgIcon d={SP.trash} size={16} />
          </button>
        </header>

        <div className="flex-1 space-y-5 py-6">
          <AssistantCard
            accent="emerald"
            icon={CAPTIONS_ICON}
            title="Your video"
            right={
              shape ? (
                <span style={NUM_FONT}>
                  <Chip>{shape}</Chip>
                </span>
              ) : null
            }
          >
            {video ? (
              <div className="flex flex-wrap items-center gap-3">
                {video.url && (
                  <video
                    src={`${video.url}#t=0.1`}
                    controls
                    playsInline
                    preload="metadata"
                    className={`rounded-xl bg-black ${video.width && video.height && video.width > video.height ? "w-full sm:w-72" : "h-44 w-auto"}`}
                  />
                )}
                <div className="min-w-0 flex-1 space-y-2 text-xs">
                  <p className="truncate font-semibold text-white">{video.filename}</p>
                  <p className="text-neutral-400">Uploaded {new Date(video.uploadedAt).toLocaleString()}</p>
                  {heavyNote(video) && <p className="text-amber-200">{heavyNote(video)}</p>}
                  <button
                    type="button"
                    onClick={() => fileRef.current?.click()}
                    disabled={Boolean(working) || rendering}
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-white/10 bg-white/5 px-3.5 text-xs font-bold text-neutral-200 hover:bg-white/10 hover:text-white disabled:opacity-50"
                  >
                    <SvgIcon d={SP.upload} size={13} /> Replace video
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                disabled={Boolean(working)}
                className="flex w-full flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-white/15 px-6 py-10 text-center hover:border-emerald-400/50 hover:bg-white/[0.02]"
              >
                <SvgIcon d={SP.upload} size={22} />
                <span className="text-sm font-semibold text-white">Upload your video</span>
                <span className="text-xs text-neutral-500">MP4 or MOV</span>
              </button>
            )}
            <input
              ref={fileRef}
              type="file"
              accept="video/mp4,video/quicktime,.mp4,.mov"
              hidden
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void replace(f);
              }}
            />
          </AssistantCard>

          {video && <OwnCutCard detail={detail} onChange={onChange} />}

          {/* Your tablet or computer screen, recorded while you talked: lined up and shown beside you. */}
          {video && <OwnScreenCard detail={detail} onChange={onChange} />}

          {video && <EditCard detail={detail} onChange={onChange} onError={setError} />}

          {working && <ThinkingCard accent="cyan" label={working.label} detail={working.detail} />}
          {error && <ErrorStrip onClose={() => setError(null)}>{error}</ErrorStrip>}
        </div>

        <ScrollJump />
        <div
          id="studio-composer"
          className="sticky bottom-0 z-20 -mx-3 bg-gradient-to-t from-[#020617] via-[#020617]/95 to-transparent px-3 pb-4 pt-3 sm:-mx-6 sm:px-6 sm:pt-6"
          style={{ paddingBottom: "max(1rem, env(safe-area-inset-bottom))" }}
        >
          <Composer
            placeholder={
              latest
                ? "Change the edit, e.g. “shorter title” · “captions in yellow” · “zoom in when I say $15,000”"
                : "Or describe the edit, e.g. “captions, title ‘How I plan my week’ for the first 5 seconds, zoom in at 0:12”"
            }
            hint={latest ? "Enter → Claude changes the edit · attach a video to replace yours" : "Enter → Remotion builds it your way · attach a video to replace yours"}
            busy={Boolean(working)}
            allowVideo
            videoLabel="Replace video"
            format={p.format}
            maxImages={1}
            onSubmit={onSubmit}
          />
        </div>
      </div>
    </StudioCanvas>
  );
}
