"use client";

import { useEffect, useRef, useState } from "react";
import type { ProjectDetail } from "@/lib/creative-studio/service";
import { NUM_FONT } from "@/components/engagement-launch-pad/styles";
import { api, send } from "@/components/creative-studio/client";
import { AssistantCard, Chip, ErrorStrip, SP, SvgIcon } from "@/components/creative-studio/canvas";
import { uploadToTarget } from "@/components/creative-studio/upload";
import { clearRenderCopies, forUpload, heavyNote } from "@/components/creative-studio/render-copy";
import { OWN_MAX_BYTES, readVideoShape, uploadingLabel, videoMime } from "@/components/creative-studio/own-videos";

/**
 * Your own video's screen recording (the Remotion tab, Dec 7 2026, Marcel:
 * a VSL he recorded himself while writing on his tablet, with the tablet's
 * screen recorded too). Upload it here; it's lined up with your video by
 * what you said in both (or by hand, when the screen recording has no
 * sound), and the writing in it is found, so the edit can show it beside
 * you in sync — the whole video, or only while you write.
 */

export const SCREEN_ICON = (
  <>
    <rect x="3" y="4" width="18" height="13" rx="2" />
    <path d="M8 21h8M12 17v4M7 13l3-3 2 2 4-4" />
  </>
);

/** "0:12.4" — a moment, to a tenth of a second. */
export function clockTenths(s: number): string {
  const neg = s < 0;
  const t = Math.abs(s);
  const m = Math.floor(t / 60);
  const sec = t - m * 60;
  return `${neg ? "−" : ""}${m}:${sec.toFixed(1).padStart(4, "0")}`;
}
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

/** Where the screen recording starts against your video, in words. */
export function offsetWords(offsetS: number): string {
  if (Math.abs(offsetS) < 0.05) return "starts the same moment as your video";
  return offsetS > 0 ? `starts ${clockTenths(offsetS)} into your video` : `started ${clockTenths(-offsetS)} before your video`;
}

/** Windows of the recording measured at once (each a server request). */
const AT_ONCE = 3;

export function OwnScreenCard({ detail, onChange }: { detail: ProjectDetail; onChange: (d: ProjectDetail) => void }) {
  const p = detail.project;
  const screen = detail.screen;
  const camera = detail.finalCuts[detail.finalCuts.length - 1];
  const [error, setError] = useState<string | null>(null);
  const [uploading, setUploading] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [checking, setChecking] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const latest = detail.edits[detail.edits.length - 1];
  const rendering = latest?.status === "rendering";

  async function upload(original: File) {
    if (!videoMime(original)) return setError("Upload an MP4 or MOV video.");
    setError(null);
    setUploading("Reading your screen recording…");
    try {
      // Bigger than the frame (a 2388×1668 iPad, 4K)? A copy that fits goes up instead (render-copy.ts).
      const ready = await forUpload(original, setUploading);
      const file = ready.file;
      const mime = videoMime(file);
      if (file.size > OWN_MAX_BYTES) throw new Error(`That file is ${Math.round(file.size / 1e6)} MB. Upload one under 3 GB (export it at 1080p).`);
      if (ready.note) console.warn(ready.note);
      const shape = await readVideoShape(file);
      if (!shape?.durationS) throw new Error("Your browser couldn't read that video. Export it as an MP4 and try again.");
      const sign = await fetch(api(`${p.id}/screen`), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "sign", mime }) });
      const target = await sign.json().catch(() => null);
      if (!sign.ok || !target?.token) throw new Error(target?.error || "Couldn't start the upload");
      await uploadToTarget(target, new File([file], file.name, { type: mime }), mime, (done) => setUploading(uploadingLabel(file, done)));
      const r = await send(api(`${p.id}/screen`), "POST", {
        action: "register",
        path: target.path,
        mime,
        filename: file.name,
        width: shape.width,
        height: shape.height,
        durationS: shape.durationS,
        sizeBytes: file.size,
      });
      if (!r.ok) throw new Error(r.error);
      onChange(r.data);
      if (ready.copied) void clearRenderCopies();
    } catch (err) {
      setError(err instanceof Error ? `Upload failed: ${err.message}` : "Upload failed");
    } finally {
      setUploading(null);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  async function remove() {
    if (!screen || !confirm("Remove your screen recording? Edits that use it will need to be made again.")) return;
    const r = await send(api(`${p.id}/screen`), "DELETE");
    if (r.ok) onChange(r.data);
    else setError(r.error);
  }

  // Line it up by voice once, when it's new.
  const syncTried = useRef(new Set<string>());
  useEffect(() => {
    if (!screen || !camera || screen.sync || screen.syncNote || screen.heard || syncTried.current.has(screen.id)) return;
    syncTried.current.add(screen.id);
    setSyncing(true);
    void send(api(`${p.id}/screen/sync`), "POST").then((r) => {
      setSyncing(false);
      if (r.ok) onChange(r.data);
      else setError(r.error);
    });
  }, [screen, camera, p.id, onChange]);

  // Find when you're writing: the windows not measured yet, a few at a time.
  const measuring = useRef<string | null>(null);
  const [measureError, setMeasureError] = useState<string | null>(null);
  const activity = screen?.activity;
  const pending = activity ? activity.windows.filter((w) => !activity.measured.includes(w)) : [];
  const needsMeasure = Boolean(screen && pending.length > 0 && !activity?.error && !measureError);
  useEffect(() => {
    if (!screen || !needsMeasure || measuring.current === screen.id) return;
    measuring.current = screen.id;
    const queue = [...pending];
    let failed: string | null = null;
    const worker = async () => {
      while (queue.length && !failed) {
        const from = queue.shift()!;
        const r = await send(api(`${p.id}/screen/activity`), "POST", { from });
        if (r.ok) onChange(r.data);
        else failed = r.error;
      }
    };
    void Promise.all(Array.from({ length: Math.min(AT_ONCE, queue.length) }, worker)).then(() => {
      measuring.current = null;
      if (failed) setMeasureError(failed);
    });
    // Runs once per recording; the list of windows left is read when it starts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [screen?.id, needsMeasure, p.id, onChange]);

  const writing = activity?.writing ?? null;
  const writingS = writing ? writing.reduce((t, s) => t + (s.end - s.start), 0) : 0;
  const shape = screen?.width && screen?.height ? `${screen.width}×${screen.height}` : null;

  return (
    <AssistantCard
      accent="violet"
      icon={SCREEN_ICON}
      title="Your screen recording"
      right={
        screen ? (
          <span className="flex flex-wrap items-center gap-1.5" style={NUM_FONT}>
            {shape && <Chip>{shape}</Chip>}
            <Chip>{clock(screen.lengthS)}</Chip>
          </span>
        ) : (
          <Chip>Optional</Chip>
        )
      }
    >
      {!screen ? (
        <div className="space-y-3">
          <p className="text-sm text-neutral-300">
            Recorded your tablet or computer screen while you talked (writing, drawing, showing something)? Add it here. It&apos;s lined up with your video, so the edit can show the
            screen with you in the corner or beside it, in sync with what you&apos;re saying.
          </p>
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            disabled={Boolean(uploading) || rendering || !camera}
            className="flex w-full flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-white/15 px-6 py-8 text-center hover:border-violet-400/50 hover:bg-white/[0.02] disabled:opacity-50"
          >
            <SvgIcon d={SP.upload} size={20} />
            <span className="text-sm font-semibold text-white">{uploading ?? "Add your screen recording"}</span>
            <span className="text-xs text-neutral-500">MP4 or MOV, up to 3 GB. With the microphone on, it lines up by itself.</span>
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="flex flex-wrap items-start gap-3">
            {screen.url && (
              <video
                src={`${screen.url}#t=1`}
                controls
                playsInline
                muted
                preload="metadata"
                className={`rounded-xl bg-black ${screen.width && screen.height && screen.width < screen.height ? "h-44 w-auto" : "w-full sm:w-64"}`}
              />
            )}
            <div className="min-w-0 flex-1 space-y-2 text-xs">
              <p className="truncate font-semibold text-white">{screen.filename}</p>
              {heavyNote({ width: screen.width, height: screen.height, sizeBytes: screen.sizeBytes, durationS: screen.lengthS }) && (
                <p className="text-amber-200">{heavyNote({ width: screen.width, height: screen.height, sizeBytes: screen.sizeBytes, durationS: screen.lengthS })}</p>
              )}
              {/* Lined up? */}
              {screen.sync ? (
                <p className="text-emerald-200">
                  ✓ Lined up {screen.sync.by === "voice" ? "by your voice" : "by hand"}: it {offsetWords(screen.sync.offsetS)}.
                </p>
              ) : syncing || (!screen.heard && !screen.syncNote) ? (
                <p className="text-neutral-300">Lining it up by listening for your voice in both recordings…</p>
              ) : (
                <p className="text-amber-200">{screen.syncNote ?? "Line it up with your video by hand."}</p>
              )}
              {/* Writing found? */}
              {writing ? (
                <p className="text-neutral-300">
                  {writing.length
                    ? `Writing found in ${writing.length} stretch${writing.length === 1 ? "" : "es"} (${clock(writingS)} of ${clock(screen.lengthS)}).`
                    : "No writing found: the screen barely changes. It can still show for the whole video."}
                </p>
              ) : activity?.error || measureError ? (
                <p className="text-rose-200">
                  Finding when you&apos;re writing didn&apos;t finish.{" "}
                  <button
                    type="button"
                    className="font-bold text-white underline"
                    onClick={() => {
                      setMeasureError(null);
                      // The server's note clears when a window measures fine.
                      if (activity?.error) onChange({ ...detail, screen: { ...screen, activity: { ...screen.activity, error: null } } });
                    }}
                  >
                    Try again
                  </button>
                </p>
              ) : (
                <p className="text-neutral-400">
                  Finding when you&apos;re writing… {activity ? `${activity.done} of ${activity.total}` : ""}
                </p>
              )}
              {writing && writing.length > 0 && <WritingBar writing={writing} lengthS={screen.lengthS} />}
              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setChecking((c) => !c)}
                  disabled={!camera?.url || !screen.url}
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-violet-400/30 bg-violet-500/10 px-3.5 text-xs font-bold text-violet-100 hover:bg-violet-500/20 disabled:opacity-50"
                >
                  {screen.sync ? (checking ? "Close the check" : "Check the line-up") : checking ? "Close" : "Line it up by hand"}
                </button>
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  disabled={Boolean(uploading) || rendering}
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-white/10 bg-white/5 px-3.5 text-xs font-bold text-neutral-200 hover:bg-white/10 hover:text-white disabled:opacity-50"
                >
                  <SvgIcon d={SP.upload} size={13} /> {uploading ?? "Replace"}
                </button>
                <button
                  type="button"
                  onClick={remove}
                  disabled={rendering}
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-full px-3 text-xs font-bold text-neutral-500 hover:bg-rose-500/10 hover:text-rose-300 disabled:opacity-50"
                >
                  <SvgIcon d={SP.trash} size={13} /> Remove
                </button>
              </div>
            </div>
          </div>
          {(checking || (!screen.sync && !syncing && (screen.heard || screen.syncNote))) && camera?.url && screen.url && (
            <LineUp
              key={screen.sync ? `${screen.id}:${screen.sync.offsetS}` : screen.id}
              cameraUrl={camera.url}
              screenUrl={screen.url}
              offsetS={screen.sync?.offsetS ?? 0}
              lined={Boolean(screen.sync)}
              onSave={async (offsetS) => {
                const r = await send(api(`${p.id}/screen`), "PATCH", { offsetS });
                if (r.ok) {
                  onChange(r.data);
                  setChecking(false);
                } else setError(r.error);
              }}
            />
          )}
          {camera?.url && <FacePicker cameraUrl={camera.url} me={screen.me} onPick={async (me) => {
            const r = await send(api(`${p.id}/screen`), "PATCH", { me });
            if (r.ok) onChange(r.data);
            else setError(r.error);
          }} />}
        </div>
      )}
      <input
        ref={fileRef}
        type="file"
        accept="video/mp4,video/quicktime,.mp4,.mov"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void upload(f);
        }}
      />
      {error && (
        <div className="mt-3">
          <ErrorStrip onClose={() => setError(null)}>{error}</ErrorStrip>
        </div>
      )}
    </AssistantCard>
  );
}

/** Where the writing is, along the screen recording. */
function WritingBar({ writing, lengthS }: { writing: { start: number; end: number }[]; lengthS: number }) {
  return (
    <div className="relative h-2.5 w-full overflow-hidden rounded-full bg-white/10" aria-label="Where you're writing in the screen recording">
      {writing.map((s, i) => (
        <span
          key={i}
          className="absolute top-0 h-full rounded-full bg-violet-400/80"
          style={{ left: `${(s.start / lengthS) * 100}%`, width: `${Math.max(0.6, ((s.end - s.start) / lengthS) * 100)}%` }}
        />
      ))}
    </div>
  );
}

/**
 * Lining the two up by hand: pause your video the moment your pen touches
 * the screen, pause the screen recording the moment that stroke appears, and
 * "These two match". Nudge it, play both together to check, then save.
 */
function LineUp({ cameraUrl, screenUrl, offsetS, lined, onSave }: { cameraUrl: string; screenUrl: string; offsetS: number; lined: boolean; onSave: (offsetS: number) => Promise<void> }) {
  const cam = useRef<HTMLVideoElement>(null);
  const scr = useRef<HTMLVideoElement>(null);
  const [draft, setDraft] = useState(offsetS);
  const [playing, setPlaying] = useState(false);
  const [saving, setSaving] = useState(false);

  function together() {
    const c = cam.current;
    const s = scr.current;
    if (!c || !s) return;
    if (playing) {
      c.pause();
      s.pause();
      setPlaying(false);
      return;
    }
    const at = c.currentTime - draft;
    if (at < 0 || at > (s.duration || Infinity)) {
      // Your video's here is outside the screen recording: start where both run.
      c.currentTime = Math.max(0, draft);
      s.currentTime = 0;
    } else s.currentTime = at;
    s.muted = true;
    void c.play();
    void s.play();
    setPlaying(true);
  }

  const nudge = (d: number) => {
    setDraft((x) => Math.round((x + d) * 100) / 100);
    if (playing && cam.current && scr.current) scr.current.currentTime = Math.max(0, cam.current.currentTime - (draft + d));
  };

  return (
    <div className="space-y-3 rounded-2xl border border-violet-400/30 bg-violet-500/[0.06] p-3">
      <p className="text-xs leading-relaxed text-neutral-300">
        {lined ? "Check it: play both together and watch your pen and the ink. " : ""}Pause your video the moment your pen touches the screen, pause the screen recording the moment that
        stroke appears, then tap <span className="font-bold text-white">These two match</span>.
      </p>
      <div className="grid gap-2 sm:grid-cols-2">
        <div className="space-y-1">
          <p className="text-[10px] font-black uppercase tracking-[0.16em] text-neutral-400">Your video</p>
          <video ref={cam} src={cameraUrl} controls playsInline preload="metadata" onPause={() => setPlaying(false)} className="w-full rounded-xl bg-black" />
        </div>
        <div className="space-y-1">
          <p className="text-[10px] font-black uppercase tracking-[0.16em] text-neutral-400">Screen recording</p>
          <video ref={scr} src={screenUrl} controls playsInline muted preload="metadata" className="w-full rounded-xl bg-black" />
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => {
            if (cam.current && scr.current) setDraft(Math.round((cam.current.currentTime - scr.current.currentTime) * 100) / 100);
          }}
          className="inline-flex min-h-9 items-center rounded-full bg-violet-500 px-4 text-xs font-bold text-white hover:bg-violet-400"
        >
          These two match
        </button>
        <button type="button" onClick={together} className="inline-flex min-h-9 items-center rounded-full border border-white/10 bg-white/5 px-3.5 text-xs font-bold text-white hover:bg-white/10">
          {playing ? "Pause" : "Play both together"}
        </button>
        <span className="inline-flex items-center gap-1 rounded-full border border-white/10 bg-black/30 p-0.5" style={NUM_FONT}>
          {[-1, -0.1, 0.1, 1].map((d) => (
            <button key={d} type="button" onClick={() => nudge(d)} className="min-h-8 rounded-full px-2.5 text-xs font-bold text-neutral-300 hover:bg-white/10 hover:text-white">
              {d > 0 ? "+" : "−"}
              {Math.abs(d)} s
            </button>
          ))}
        </span>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-neutral-300">
          The screen recording <span className="font-semibold text-white">{offsetWords(draft)}</span>.
        </p>
        <button
          type="button"
          disabled={saving || (lined && Math.abs(draft - offsetS) < 0.005)}
          onClick={async () => {
            setSaving(true);
            await onSave(draft);
            setSaving(false);
          }}
          className="inline-flex min-h-9 items-center rounded-full bg-white px-4 text-xs font-bold text-[#04121f] hover:bg-neutral-200 disabled:opacity-50"
        >
          {saving ? "Saving…" : "Save this line-up"}
        </button>
      </div>
    </div>
  );
}

/** Tap your face in a still of your video, so your window shows you (it starts in the middle, a little high). */
function FacePicker({ cameraUrl, me, onPick }: { cameraUrl: string; me: { x: number; y: number } | null; onPick: (me: { x: number; y: number }) => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [aspect, setAspect] = useState(16 / 9);
  const spot = me ?? { x: 0.5, y: 0.42 };
  if (!open)
    return (
      <button type="button" onClick={() => setOpen(true)} className="text-xs font-semibold text-neutral-400 hover:text-white">
        {me ? "Your window follows the spot you tapped. Change it" : "Not in the middle of your video? Show where you are"} →
      </button>
    );
  return (
    <div className="space-y-2 rounded-2xl border border-white/10 bg-white/[0.03] p-3">
      <p className="text-xs text-neutral-300">Tap your face. Your corner or side window is cropped around it.</p>
      <div
        className="relative w-full max-w-md cursor-crosshair overflow-hidden rounded-xl bg-black"
        style={{ aspectRatio: String(aspect) }}
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          void onPick({ x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height });
        }}
      >
        <video
          src={`${cameraUrl}#t=2`}
          muted
          playsInline
          preload="metadata"
          onLoadedMetadata={(e) => {
            const v = e.currentTarget;
            if (v.videoWidth && v.videoHeight) setAspect(v.videoWidth / v.videoHeight);
          }}
          className="pointer-events-none h-full w-full object-fill"
        />
        <span
          className="pointer-events-none absolute h-7 w-7 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_0_0_3px_rgba(139,92,246,0.7)]"
          style={{ left: `${spot.x * 100}%`, top: `${spot.y * 100}%` }}
        />
      </div>
      <button type="button" onClick={() => setOpen(false)} className="text-xs font-semibold text-neutral-400 hover:text-white">
        Done
      </button>
    </div>
  );
}
