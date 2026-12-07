"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { SYNE } from "@/components/launch-pad";
import { NUM_FONT } from "@/components/engagement-launch-pad/styles";
import { AssistantCard, CAPTIONS_ICON, Chip, ErrorStrip, GradientText, SP, StudioCanvas, StudioTabs, SvgIcon } from "@/components/creative-studio/canvas";
import { StudioSwitch } from "@/components/creative-studio/home";
import { inStudioQs, studioHref } from "@/components/creative-studio/client";
import { uploadFinalCut } from "@/components/creative-studio/final-cut-card";
import { clearRenderCopies, forUpload } from "@/components/creative-studio/render-copy";
import type { CreativeFormat } from "@/lib/creative-studio/tables";
import type { StudioView } from "@/lib/creative-studio/studios";

/**
 * The Remotion tab: drop a video you made yourself and Remotion puts captions
 * and a title on it. No presenter, frame, script or Kling: the upload is the
 * video's final cut, and its page goes straight to the edit.
 */

type StudioProp = Pick<StudioView, "key" | "kind" | "name">;

interface OwnRow {
  id: string;
  title: string;
  format: CreativeFormat;
  previewUrl: string | null;
  updatedAt: string;
  edit: { status: string; version: number } | null;
}

/**
 * The biggest video the tab takes (the bucket's limit; Supabase → Storage →
 * Settings must allow it too — Marcel set it to 3 GB on Dec 7 2026). Renders
 * have the disk for it (remotion.ts LAMBDA_DISK_MB).
 */
export const OWN_MAX_BYTES = 3 * 1024 * 1024 * 1024;

/** "Uploading IMG_4821.MOV · 980 MB… 42%" */
export const uploadingLabel = (file: File, done: number) =>
  `Uploading ${file.name} · ${Math.round(file.size / 1e6)} MB… ${Math.floor(done * 100)}%`;

export type VideoShape = { width: number; height: number; durationS: number | null };

/** A video file's size and length as the browser reads them (null when it can't play the file). */
export function readVideoShape(file: File): Promise<VideoShape | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const v = document.createElement("video");
    let settled = false;
    const done = (shape: VideoShape | null) => {
      if (settled) return;
      settled = true;
      v.removeAttribute("src");
      v.load();
      URL.revokeObjectURL(url);
      resolve(shape);
    };
    v.preload = "metadata";
    v.muted = true;
    v.onloadedmetadata = () =>
      done(v.videoWidth && v.videoHeight ? { width: v.videoWidth, height: v.videoHeight, durationS: Number.isFinite(v.duration) ? v.duration : null } : null);
    v.onerror = () => done(null);
    setTimeout(() => done(null), 15_000);
    v.src = url;
  });
}

/** Wider than tall = a 16:9 frame; anything else (or unknown) = 9:16. */
export const formatForShape = (shape: VideoShape | null): CreativeFormat => (shape && shape.width > shape.height ? "vsl_16x9" : "ad_9x16");

/** The video's type for the upload (some browsers leave a .mov's type empty). */
export function videoMime(file: File): string {
  const t = file.type || (/\.mov$/i.test(file.name) ? "video/quicktime" : /\.mp4$/i.test(file.name) ? "video/mp4" : "");
  return t === "video/mp4" || t === "video/quicktime" ? t : "";
}

const when = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });

function editChip(edit: OwnRow["edit"]) {
  if (!edit) return <Chip>Not edited yet</Chip>;
  if (edit.status === "done") return <Chip tone="green">✓ Rendered</Chip>;
  if (edit.status === "rendering") return <Chip tone="blue">Rendering…</Chip>;
  if (edit.status === "failed") return <Chip tone="red">Render failed</Chip>;
  return <Chip tone="amber">Edit ready to render</Chip>;
}

export function OwnVideos({ studio }: { studio: StudioProp }) {
  const router = useRouter();
  const qs = inStudioQs(studio.key);
  const [videos, setVideos] = useState<OwnRow[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const working = useRef(false);

  useEffect(() => {
    let alive = true;
    fetch(`/api/dashboard/creative-studio/projects${qs}&own=1`)
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null)
      .then((d) => {
        if (alive) setVideos(d?.projects ?? []);
      });
    return () => {
      alive = false;
    };
  }, [qs]);

  const upload = useCallback(
    async (file: File) => {
      if (working.current) return;
      setError(null);
      if (!videoMime(file)) return setError("Drop an MP4 or MOV video.");
      working.current = true;
      let id: string | null = null;
      try {
        // Too heavy to render (4K, very high bitrate)? A 1080p copy goes up instead (render-copy.ts).
        const ready = await forUpload(file, setBusy);
        file = ready.file;
        const mime = videoMime(file);
        if (file.size > OWN_MAX_BYTES) throw new Error(`That file is ${Math.round(file.size / 1e6)} MB. Drop one under 3 GB (export it at 1080p).`);
        if (ready.note) console.warn(ready.note);
        const shape = await readVideoShape(file);
        const r = await fetch(`/api/dashboard/creative-studio/projects${qs}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ownVideo: true, title: file.name.replace(/\.[a-z0-9]+$/i, "").replace(/[_-]+/g, " ").trim() || "My video", format: formatForShape(shape) }),
        });
        const d = await r.json().catch(() => null);
        if (!r.ok || !d?.id) throw new Error(d?.error || "Couldn't start the edit.");
        id = d.id as string;
        setBusy(uploadingLabel(file, 0));
        await uploadFinalCut(id, new File([file], file.name, { type: mime }), "", shape, (done) => setBusy(uploadingLabel(file, done)));
        if (ready.copied) void clearRenderCopies();
        setBusy("Opening your video…");
        router.push(`/dashboard/creative-studio/${id}`);
      } catch (err) {
        // Don't leave an empty video behind.
        if (id) void fetch(`/api/dashboard/creative-studio/projects/${id}`, { method: "DELETE" }).catch(() => null);
        setError(err instanceof Error ? err.message : "Upload failed.");
        setBusy(null);
        working.current = false;
        if (fileRef.current) fileRef.current.value = "";
      }
    },
    [qs, router]
  );

  // A video pasted anywhere on the page starts an edit.
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const file = [...(e.clipboardData?.files ?? [])].find((f) => f.type.startsWith("video/") || /\.(mp4|mov)$/i.test(f.name));
      if (!file) return;
      e.preventDefault();
      void upload(file);
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [upload]);

  return (
    <StudioCanvas>
      <div className="mx-auto max-w-4xl px-4 pb-16 sm:px-6">
        <header className="lp-card flex justify-center pb-2 pt-8 sm:pt-12">
          <div className="flex max-w-full flex-col items-center gap-4">
            <StudioSwitch studio={studio} />
            <StudioTabs active="remotion" studioKey={studio.key} />
          </div>
        </header>

        <div className="space-y-5 py-6">
          <div className="text-center">
            <h1 className="text-3xl font-bold tracking-tight text-white sm:text-5xl" style={SYNE}>
              Your video, <GradientText>captioned.</GradientText>
            </h1>
            <p className="mx-auto mt-3 max-w-2xl text-sm leading-relaxed text-neutral-400 sm:text-base">
              Drop a video you made yourself. Remotion adds captions and your title, you check it in the live preview, then render. No presenter, no script, no Kling.
            </p>
          </div>

          {error && <ErrorStrip onClose={() => setError(null)}>{error}</ErrorStrip>}

          <AssistantCard accent="cyan" icon={CAPTIONS_ICON} title="Start with your video">
            <input
              ref={fileRef}
              type="file"
              accept="video/mp4,video/quicktime,.mp4,.mov"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void upload(f);
              }}
            />
            <button
              type="button"
              disabled={Boolean(busy)}
              onClick={() => fileRef.current?.click()}
              onDragOver={(e) => {
                e.preventDefault();
                setOver(true);
              }}
              onDragLeave={() => setOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setOver(false);
                const f = [...(e.dataTransfer.files ?? [])].find((x) => x.type.startsWith("video/") || /\.(mp4|mov)$/i.test(x.name));
                if (f) void upload(f);
              }}
              className={`flex w-full flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed px-4 py-10 text-center transition disabled:opacity-60 ${
                over ? "border-cyan-300 bg-cyan-500/10" : "border-white/15 bg-black/20 hover:border-cyan-400/50 hover:bg-white/[0.04]"
              }`}
            >
              {busy ? (
                <>
                  <span className="h-6 w-6 animate-spin rounded-full border-2 border-cyan-300 border-t-transparent" aria-hidden="true" />
                  <span className="text-sm font-semibold text-white">{busy}</span>
                </>
              ) : (
                <>
                  <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-blue-600 to-cyan-500 text-white shadow-lg shadow-blue-600/30">
                    <SvgIcon d={SP.upload} size={20} />
                  </span>
                  <span className="text-sm font-bold text-white">
                    <span className="[@media(hover:none)]:hidden">Drop or paste your video</span>
                    <span className="[@media(hover:hover)]:hidden">Tap to pick your video</span>
                  </span>
                  <span className="text-xs text-neutral-400">MP4 or MOV, up to 3 GB. Vertical videos come out 9:16, wide ones 16:9.</span>
                </>
              )}
            </button>
          </AssistantCard>

          <AssistantCard accent="violet" icon={SP.film} title="Your edits" right={videos?.length ? <Chip>{videos.length}</Chip> : null} delay={0.05}>
            {videos === null ? (
              <div className="h-28 animate-pulse rounded-2xl bg-white/[0.04]" />
            ) : videos.length === 0 ? (
              <p className="text-sm text-neutral-400">Nothing yet. Your first video shows up here.</p>
            ) : (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {videos.map((v) => (
                  <Link
                    key={v.id}
                    href={`/dashboard/creative-studio/${v.id}`}
                    className="group relative overflow-hidden rounded-xl border border-white/10 bg-black transition hover:border-cyan-400/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300/60"
                  >
                    <div className="aspect-[9/16]">
                      {v.previewUrl ? (
                        <video
                          src={`${v.previewUrl}#t=0.1`}
                          muted
                          playsInline
                          preload="metadata"
                          className={`h-full w-full ${v.format === "vsl_16x9" ? "object-contain" : "object-cover"}`}
                          onMouseEnter={(e) => void e.currentTarget.play().catch(() => null)}
                          onMouseLeave={(e) => e.currentTarget.pause()}
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center text-neutral-600">
                          <SvgIcon d={SP.film} size={22} />
                        </div>
                      )}
                    </div>
                    <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/95 via-black/75 to-transparent p-2.5 pt-10">
                      <p className="line-clamp-2 text-xs font-bold leading-tight text-white">{v.title}</p>
                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                        {editChip(v.edit)}
                        <span className="text-[10px] text-neutral-400" style={NUM_FONT}>
                          {v.format === "vsl_16x9" ? "16:9" : "9:16"} · {when(v.updatedAt)}
                        </span>
                      </div>
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </AssistantCard>

          <p className="text-center text-xs text-neutral-500">
            Want a presenter in it?{" "}
            <Link href={studioHref(studio.key)} className="font-bold text-cyan-300 hover:text-white">
              Make a video with Kling instead
            </Link>
          </p>
        </div>
      </div>
    </StudioCanvas>
  );
}
