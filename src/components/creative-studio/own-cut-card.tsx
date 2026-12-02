"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { ProjectDetail } from "@/lib/creative-studio/service";
import { OWN_SPEEDS, bareWord, type FillerKind } from "@/lib/creative-studio/own-cut";
import { NUM_FONT } from "@/components/engagement-launch-pad/styles";
import { api, send } from "@/components/creative-studio/client";
import { AssistantCard, Chip, SP, SvgIcon } from "@/components/creative-studio/canvas";
import { measureDuration } from "@/components/creative-studio/edit-card";

/**
 * Your own video's auto-cut (the Remotion tab): runs by itself on the newest
 * upload — Scribe hears it, the fillers are found (um/uh always; Claude finds
 * filler "like / you know", stutters and false starts), and it's cut like the
 * Kling videos' auto-cut at 1.2×. Switch it off, change the speed, or keep a
 * filler it got wrong. The edit below plays the cut.
 */

type Video = ProjectDetail["finalCuts"][number];

const clock = (s: number) => {
  const t = Math.round(s);
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`;
};

const KIND_LABEL: Record<FillerKind, string> = { filler: "", phrase: "", repeat: "repeats", false_start: "false starts" };

/** "um ×9 · uh ×4 · like ×2 · repeats ×2": hesitations and phrases by their words, the rest by kind. */
function groups(fillers: NonNullable<Video["ownCut"]>["fillers"]) {
  const counts = new Map<string, number>();
  for (const f of fillers) {
    if (f.kept) continue;
    const key = KIND_LABEL[f.kind] || f.text.split(/\s+/).map(bareWord).filter(Boolean).join(" ") || f.text;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1]);
}

export function OwnCutCard({ detail, onChange }: { detail: ProjectDetail; onChange: (d: ProjectDetail) => void }) {
  const p = detail.project;
  const video = detail.finalCuts[detail.finalCuts.length - 1];
  const cut = video?.ownCut ?? null;
  const rendering = detail.edits[detail.edits.length - 1]?.status === "rendering";
  const [step, setStep] = useState<"listen" | "find" | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [keep, setKeep] = useState<Set<number> | null>(null);
  const started = useRef<string | null>(null);
  // "Try again" bumps this so the step runs once more for the same upload.
  const [attempt, setAttempt] = useState(0);

  // Runs by itself once per upload: hear it (unless the captions already did), then find the fillers.
  useEffect(() => {
    if (!video || cut || started.current === video.id) return;
    started.current = video.id;
    void (async () => {
      setError(null);
      const durationS = video.url ? await measureDuration(video.url) : null;
      if (!video.heard) {
        setStep("listen");
        const r = await send(api(`${p.id}/own-cut`), "POST", { action: "listen", finalCutId: video.id, durationS });
        if (!r.ok) {
          setStep(null);
          return setError(r.error);
        }
        onChange(r.data);
      }
      setStep("find");
      const r = await send(api(`${p.id}/own-cut`), "POST", { action: "find", finalCutId: video.id, durationS });
      setStep(null);
      if (r.ok) onChange(r.data);
      else setError(r.error);
    })();
  }, [video, cut, p.id, onChange, attempt]);

  const draftKeep = useMemo(() => keep ?? new Set((cut?.fillers ?? []).filter((f) => f.kept).map((f) => f.from)), [keep, cut]);
  const changed = keep !== null && cut !== null && cut.fillers.some((f) => f.kept !== keep.has(f.from));

  async function set(change: { on?: boolean; speed?: number; keep?: number[] }, label: string) {
    if (!video) return;
    setBusy(label);
    setError(null);
    const r = await send(api(`${p.id}/own-cut`), "POST", { action: "set", finalCutId: video.id, ...change });
    setBusy(null);
    if (r.ok) {
      setKeep(null);
      onChange(r.data);
    } else setError(r.error);
  }

  function retry() {
    started.current = null;
    setError(null);
    setAttempt((n) => n + 1);
  }

  if (!video) return null;
  const removed = cut ? cut.fillers.filter((f) => !f.kept).length : 0;

  return (
    <AssistantCard
      accent="violet"
      icon={SP.wand}
      title="Auto-cut"
      right={cut ? cut.on ? <Chip tone="blue">{cut.speed}×</Chip> : <Chip>Off</Chip> : step ? <Chip tone="blue">Working…</Chip> : null}
    >
      {!cut ? (
        error ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-rose-200">{error}</p>
            <button type="button" onClick={retry} className="min-h-9 rounded-full bg-violet-600 px-4 text-xs font-bold text-white hover:bg-violet-500">
              Try again
            </button>
          </div>
        ) : (
          <div className="flex items-start gap-3">
            <span className="mt-0.5 h-5 w-5 shrink-0 animate-spin rounded-full border-2 border-violet-300/30 border-t-violet-300" aria-hidden="true" />
            <div className="text-sm text-neutral-300">
              <p className="font-semibold text-white">{step === "listen" ? "Listening to every word…" : "Finding the filler words…"}</p>
              <p className="mt-1 text-xs text-neutral-400">
                {step === "listen"
                  ? "Scribe hears the whole video with each word's timing. Up to a minute or two for a long one."
                  : "Um and uh always go. Claude also finds filler “like / you know / I mean”, stutters and false starts, then it's cut like your normal videos: pauses tightened, 1.2×."}
              </p>
              <p className="mt-1 text-xs text-neutral-500">Your edit below picks it up as soon as it&apos;s ready.</p>
            </div>
          </div>
        )
      ) : (
        <div className="space-y-3">
          <p className="text-sm text-neutral-200">
            {cut.on ? (
              <>
                <b className="text-white">{removed}</b> filler{removed === 1 ? "" : "s"} out · pauses tightened · {cut.speed}× ·{" "}
                <span style={NUM_FONT}>
                  {clock(cut.sourceS)} → <b className="text-white">{clock(cut.lengthS)}</b>
                </span>
              </>
            ) : (
              <>Off: the whole video as you uploaded it, at normal speed.</>
            )}
          </p>
          {cut.by === "rules" && cut.on && (
            <p className="text-xs text-amber-200">Claude wasn&apos;t available, so only um/uh-type sounds were found this time.</p>
          )}

          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <label className="inline-flex min-h-10 cursor-pointer items-center gap-2 text-sm font-semibold text-white">
              <input
                type="checkbox"
                checked={cut.on}
                disabled={Boolean(busy) || rendering}
                onChange={(e) => void set({ on: e.target.checked }, e.target.checked ? "Cutting it…" : "Back to the whole video…")}
                className="h-4 w-4 accent-violet-400"
              />
              Auto-cut
            </label>
            {cut.on && (
              <div className="inline-flex items-center gap-2 text-xs text-neutral-400">
                Speed
                <span className="inline-flex rounded-full border border-white/10 bg-black/30 p-0.5">
                  {OWN_SPEEDS.map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => (s === cut.speed ? undefined : void set({ speed: s }, `Changing the speed to ${s}×…`))}
                      disabled={Boolean(busy) || rendering}
                      aria-pressed={s === cut.speed}
                      className={`min-h-8 rounded-full px-3 text-xs font-bold ${s === cut.speed ? "bg-violet-500 text-white" : "text-neutral-300 hover:text-white"}`}
                      style={NUM_FONT}
                    >
                      {s}×
                    </button>
                  ))}
                </span>
              </div>
            )}
          </div>

          {cut.on && cut.fillers.length > 0 && (
            <div className="rounded-2xl border border-white/10 bg-black/20 p-3">
              <div className="flex flex-wrap items-center gap-1.5">
                {groups(cut.fillers).map(([label, n]) => (
                  <Chip key={label}>
                    {label} <span style={NUM_FONT}>×{n}</span>
                  </Chip>
                ))}
                <button type="button" onClick={() => setOpen((o) => !o)} className="ml-auto min-h-8 px-1 text-xs font-bold text-violet-300 hover:text-white">
                  {open ? "Hide the list" : `See each one (${cut.fillers.length})`}
                </button>
              </div>
              {open && (
                <>
                  <ul className="mt-3 max-h-80 divide-y divide-white/5 overflow-y-auto pr-1">
                    {cut.fillers.map((f) => {
                      const kept = draftKeep.has(f.from);
                      return (
                        <li key={f.from} className="flex items-center gap-3 py-2">
                          <span className="w-10 shrink-0 text-[11px] text-neutral-500" style={NUM_FONT}>
                            {clock(f.at)}
                          </span>
                          <p className="min-w-0 flex-1 text-xs leading-relaxed text-neutral-400">
                            {f.before && <>…{f.before} </>}
                            <span className={kept ? "font-semibold text-white" : "rounded bg-rose-500/15 px-1 font-semibold text-rose-200 line-through decoration-rose-300/70"}>{f.text}</span>
                            {f.after && <> {f.after}…</>}
                          </p>
                          <button
                            type="button"
                            disabled={Boolean(busy) || rendering}
                            onClick={() =>
                              setKeep(() => {
                                const next = new Set(draftKeep);
                                if (kept) next.delete(f.from);
                                else next.add(f.from);
                                return next;
                              })
                            }
                            className={`min-h-8 shrink-0 rounded-full border px-3 text-[11px] font-bold ${
                              kept ? "border-white/15 text-neutral-300 hover:text-white" : "border-rose-400/30 bg-rose-500/10 text-rose-200 hover:bg-rose-500/20"
                            }`}
                          >
                            {kept ? "Kept" : "Cut"}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                  <div className="mt-2 flex flex-wrap items-center justify-end gap-2">
                    <span className="mr-auto text-[11px] text-neutral-500">Tap Cut to keep one it got wrong.</span>
                    {changed && (
                      <button type="button" onClick={() => setKeep(null)} className="min-h-9 px-2 text-xs font-semibold text-neutral-400 hover:text-white">
                        Reset
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={!changed || Boolean(busy) || rendering}
                      onClick={() => void set({ keep: [...draftKeep] }, "Re-cutting…")}
                      className="min-h-9 rounded-full bg-violet-600 px-4 text-xs font-bold text-white hover:bg-violet-500 disabled:opacity-40"
                    >
                      Save changes
                    </button>
                  </div>
                </>
              )}
            </div>
          )}
          {cut.on && cut.fillers.length === 0 && <p className="text-xs text-neutral-400">No filler words found. Pauses are tightened and it plays at {cut.speed}×.</p>}

          {busy && (
            <p className="flex items-center gap-2 text-xs text-violet-200">
              <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-violet-300/30 border-t-violet-300" aria-hidden="true" />
              {busy}
            </p>
          )}
          {rendering && <p className="text-xs text-neutral-500">Rendering — change the auto-cut once it&apos;s done.</p>}
          {error && (
            <p className="flex items-start gap-2 text-xs text-rose-200">
              <SvgIcon d={SP.x} size={13} /> {error}
            </p>
          )}
        </div>
      )}
    </AssistantCard>
  );
}
