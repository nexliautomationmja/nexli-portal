"use client";

import { useState } from "react";
import type { YoutubeVideoView } from "@/lib/youtube-studio/view";
import { SYNE } from "@/components/launch-pad";
import { Chip } from "@/components/creative-studio/canvas";
import { YT_CTA_CLASSES, YT_GHOST, ytApi, ytSend } from "@/components/youtube-studio/ui";

const BASE_KEY = "yt-studio-editor-folder";

function readBase(): string {
  try {
    return localStorage.getItem(BASE_KEY) ?? "";
  } catch {
    return "";
  }
}

/** What a folder handle needs (the File System Access API; Chrome and Edge have it, Safari doesn't). */
type DirHandle = {
  getDirectoryHandle: (name: string, opts?: { create?: boolean }) => Promise<DirHandle>;
  getFileHandle: (name: string, opts?: { create?: boolean }) => Promise<{ createWritable: () => Promise<WritableStream<Uint8Array> & { close: () => Promise<void> }> }>;
};

/**
 * Everything that goes up with the video (Nov 29 2026): title options, the
 * description with chapter timestamps (editable), tags, the captions file,
 * and the editor timeline (Final Cut / DaVinci Resolve, and Premiere) with
 * a button that saves every media file into the folder the timeline points at.
 */
export function PackageCard({ video, onVideo }: { video: YoutubeVideoView; onVideo: (v: YoutubeVideoView) => void }) {
  const pkg = video.package;
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [booking, setBooking] = useState(pkg?.bookingUrl ?? "");
  const [desc, setDesc] = useState(pkg?.description ?? "");
  const [tags, setTags] = useState((pkg?.tags ?? []).join(", "));
  const [base, setBase] = useState(readBase);
  const [copied, setCopied] = useState<string | null>(null);
  const [saving, setSaving] = useState<string | null>(null);

  async function call(body: Record<string, unknown>, label: string) {
    setBusy(label);
    setError(null);
    const r = await ytSend<YoutubeVideoView>(ytApi(`${video.id}/package`), "POST", body);
    setBusy(null);
    if (r.ok) {
      onVideo(r.data);
      setDesc(r.data.package?.description ?? "");
      setTags((r.data.package?.tags ?? []).join(", "));
    } else setError(r.error);
  }

  async function copy(text: string, what: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(what);
      setTimeout(() => setCopied(null), 1500);
    } catch {
      setError("Couldn't copy: select the text and copy it by hand.");
    }
  }

  function keepBase(v: string) {
    setBase(v);
    try {
      localStorage.setItem(BASE_KEY, v);
    } catch {
      /* not kept; fine */
    }
  }

  async function saveFolder() {
    const picker = (window as unknown as { showDirectoryPicker?: (o?: object) => Promise<DirHandle> }).showDirectoryPicker;
    if (!picker) return setError("This browser can't save into a folder (Safari). Use Chrome, or download the files from the list below.");
    setError(null);
    let dir: DirHandle;
    try {
      dir = await picker({ mode: "readwrite" });
    } catch {
      return; // cancelled
    }
    const r = await ytSend<{ files: { relPath: string; url: string }[] }>(ytApi(`${video.id}/export/files.json`), "GET");
    if (!r.ok) return setError(r.error);
    const q = base ? `?base=${encodeURIComponent(base)}` : "";
    const extra = [
      { relPath: "captions.srt", url: ytApi(`${video.id}/export/captions.srt`) },
      { relPath: "timeline.fcpxml", url: ytApi(`${video.id}/export/timeline.fcpxml${q}`) },
      { relPath: "timeline-premiere.xml", url: ytApi(`${video.id}/export/timeline-premiere.xml${q}`) },
      ...(pkg ? [{ relPath: "description.txt", url: ytApi(`${video.id}/export/description.txt`) }] : []),
    ];
    const all = [...r.data.files, ...extra];
    try {
      for (let i = 0; i < all.length; i++) {
        const f = all[i];
        setSaving(`Saving ${i + 1} of ${all.length}: ${f.relPath}`);
        const parts = f.relPath.split("/");
        let folder = dir;
        for (const p of parts.slice(0, -1)) folder = await folder.getDirectoryHandle(p, { create: true });
        const handle = await folder.getFileHandle(parts[parts.length - 1], { create: true });
        const res = await fetch(f.url);
        if (!res.ok || !res.body) throw new Error(`Couldn't download ${f.relPath} (${res.status})`);
        const out = await handle.createWritable();
        await res.body.pipeTo(out);
      }
      setSaving(`Saved ${all.length} files. Open timeline.fcpxml in DaVinci Resolve or Final Cut, or timeline-premiere.xml in Premiere.`);
    } catch (err) {
      setSaving(null);
      setError(err instanceof Error ? err.message : "Saving the files failed");
    }
  }

  const q = base ? `?base=${encodeURIComponent(base)}` : "";
  return (
    <div className="rounded-3xl border border-white/10 bg-white/[0.04] p-4 backdrop-blur-sm sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[15px] font-bold text-white" style={SYNE}>
          For YouTube
        </p>
        {pkg && <Chip tone={pkg.final ? "green" : "amber"}>{pkg.final ? "Timestamps from the joined video" : "Timestamps estimated: join, then rebuild"}</Chip>}
      </div>

      <div className="mt-3 grid gap-2 sm:grid-cols-[1fr_auto]">
        <input value={booking} onChange={(e) => setBooking(e.target.value)} placeholder="Your booking link (goes in the description)" className="lp-input text-sm" aria-label="Booking link" />
        {pkg ? (
          <button type="button" disabled={Boolean(busy)} onClick={() => void call({ action: "save", bookingUrl: booking, rebuild: true }, "Rebuilding…")} className={YT_GHOST}>
            {busy === "Rebuilding…" ? busy : "Rebuild the description"}
          </button>
        ) : (
          <button type="button" disabled={Boolean(busy)} onClick={() => void call({ action: "write", bookingUrl: booking }, "Writing…")} className={`${YT_CTA_CLASSES} !inline-flex !min-h-10 !px-4 !py-2 !text-xs`}>
            {busy === "Writing…" ? "Claude is writing…" : "Write the title, description and tags"}
          </button>
        )}
      </div>

      {pkg && (
        <div className="mt-4 space-y-4">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.15em] text-neutral-400">Title</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {pkg.titles.map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => void call({ action: "save", title: t }, "Saving…")}
                  className={`rounded-full px-3 py-1.5 text-left text-xs font-semibold ${t === pkg.title ? "bg-red-600 text-white" : "border border-white/10 bg-white/5 text-neutral-300 hover:text-white"}`}
                >
                  {t} <span className="opacity-60">· {t.length}</span>
                </button>
              ))}
              <button type="button" onClick={() => void copy(pkg.title, "title")} className={YT_GHOST}>
                {copied === "title" ? "Copied" : "Copy title"}
              </button>
            </div>
          </div>
          <div>
            <div className="flex items-center justify-between gap-2">
              <p className="text-[11px] font-bold uppercase tracking-[0.15em] text-neutral-400">Description</p>
              <span className="flex gap-1.5">
                {desc !== pkg.description && (
                  <button type="button" onClick={() => void call({ action: "save", description: desc }, "Saving…")} className={YT_GHOST}>
                    Save
                  </button>
                )}
                <button type="button" onClick={() => void copy(desc, "description")} className={YT_GHOST}>
                  {copied === "description" ? "Copied" : "Copy"}
                </button>
              </span>
            </div>
            <textarea value={desc} onChange={(e) => setDesc(e.target.value)} rows={12} className="lp-input mt-2 font-mono text-xs leading-relaxed" aria-label="Description" />
          </div>
          <div>
            <div className="flex items-center justify-between gap-2">
              <p className="text-[11px] font-bold uppercase tracking-[0.15em] text-neutral-400">Tags</p>
              <span className="flex gap-1.5">
                {tags !== pkg.tags.join(", ") && (
                  <button type="button" onClick={() => void call({ action: "save", tags: tags.split(",") }, "Saving…")} className={YT_GHOST}>
                    Save
                  </button>
                )}
                <button type="button" onClick={() => void copy(pkg.tags.join(", "), "tags")} className={YT_GHOST}>
                  {copied === "tags" ? "Copied" : "Copy"}
                </button>
              </span>
            </div>
            <textarea value={tags} onChange={(e) => setTags(e.target.value)} rows={3} className="lp-input mt-2 text-xs" aria-label="Tags, separated by commas" />
          </div>
        </div>
      )}

      <div className="mt-4 flex flex-wrap gap-2">
        <a href={ytApi(`${video.id}/export/captions.srt`)} className={YT_GHOST}>
          Captions file (.srt)
        </a>
        {pkg && (
          <a href={ytApi(`${video.id}/export/description.txt`)} className={YT_GHOST}>
            Description (.txt)
          </a>
        )}
      </div>

      <div className="mt-4 rounded-2xl border border-white/10 bg-black/20 p-3">
        <p className="text-sm font-bold text-white">Editor timeline</p>
        <p className="mt-0.5 text-[11px] leading-relaxed text-neutral-400">
          Every chapter&apos;s clean cut (no graphics) with an edit point at each clip, the B-roll on the track above, and a marker at each chapter. Type the folder you&apos;ll keep the media in, then save the media into that same folder.
        </p>
        <input value={base} onChange={(e) => keepBase(e.target.value)} placeholder="/Users/marcel/Movies/YouTube/this-video" className="lp-input mt-2 font-mono text-xs" aria-label="Folder for the editor media" />
        <div className="mt-2 flex flex-wrap gap-2">
          <button type="button" onClick={() => void saveFolder()} className={`${YT_CTA_CLASSES} !inline-flex !min-h-10 !px-4 !py-2 !text-xs`}>
            Save the media to a folder
          </button>
          <a href={ytApi(`${video.id}/export/timeline.fcpxml${q}`)} className={YT_GHOST}>
            DaVinci Resolve / Final Cut (.fcpxml)
          </a>
          <a href={ytApi(`${video.id}/export/timeline-premiere.xml${q}`)} className={YT_GHOST}>
            Premiere (.xml)
          </a>
        </div>
        {saving && <p className="mt-2 text-[11px] text-neutral-300">{saving}</p>}
        <p className="mt-2 text-[10px] text-neutral-500">If you move the folder, your editor asks to relink the media: point it at the new folder.</p>
      </div>
      {error && <p className="mt-2 text-xs text-rose-200">{error}</p>}
    </div>
  );
}
