"use client";

import { useMemo, useState } from "react";
import type { ProjectDetail } from "@/lib/creative-studio/service";
import { api, send } from "@/components/creative-studio/client";
import { NUM_FONT } from "@/components/engagement-launch-pad/styles";
import { screenSpansOnCut, type ScreenCorner, type ScreenLayout } from "@/remotion/screen";
import { LayoutMock } from "@/components/creative-studio/own-edit-questions";

/**
 * Your screen recording in the edit you're looking at (screen-edit route):
 * when it shows (whole video / while you write), how (corner, side by side,
 * screen only), each stretch on its own, and your bubble's corner. Every
 * change is a new version (Undo brings the old one back); no Claude.
 */

type Edit = ProjectDetail["edits"][number];

const LOOKS: { id: ScreenLayout; label: string }[] = [
  { id: "corner", label: "Me in the corner" },
  { id: "side", label: "Side by side" },
  { id: "screen", label: "Screen only" },
];
const CORNERS: { id: ScreenCorner; label: string }[] = [
  { id: "tl", label: "↖" },
  { id: "tr", label: "↗" },
  { id: "bl", label: "↙" },
  { id: "br", label: "↘" },
];
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

export function ScreenEditPanel({
  detail,
  latest,
  disabled,
  onChange,
  onError,
  onSeek,
}: {
  detail: ProjectDetail;
  latest: Edit;
  disabled: boolean;
  onChange: (d: ProjectDetail) => void;
  onError: (msg: string) => void;
  onSeek: (t: number) => void;
}) {
  const p = detail.project;
  const track = latest.props?.screen;
  const [busy, setBusy] = useState(false);
  // Each stretch on the edit's cut (null = too short to show once cut).
  const onCut = useMemo(
    () => (track && latest.props ? track.spans.map((s) => screenSpansOnCut([s], latest.props!.cut, latest.props!.durationS)[0] ?? null) : []),
    [track, latest.props]
  );
  const shown = onCut.filter(Boolean).length;
  const mainLook: ScreenLayout = track?.spans[0]?.layout ?? "corner";
  const writingFound = Boolean(detail.screen?.activity.writing?.length);
  const usable = Boolean(detail.screen?.sync);

  async function change(body: Record<string, unknown>) {
    setBusy(true);
    const r = await send(api(`${p.id}/edit/screen`), "POST", body);
    setBusy(false);
    if (r.ok) onChange(r.data);
    else onError(r.error);
  }
  const off = disabled || busy;

  if (!track) {
    if (!usable) return null;
    return (
      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-violet-400/25 bg-violet-500/[0.06] p-3 text-xs text-neutral-300">
        <span className="font-semibold text-white">Your screen recording isn&apos;t in this edit.</span>
        {LOOKS.map((l) => (
          <button
            key={l.id}
            type="button"
            disabled={off}
            onClick={() => void change({ layout: l.id, when: writingFound ? "writing" : "all" })}
            className="min-h-8 rounded-full border border-violet-400/30 bg-violet-500/10 px-3 text-xs font-bold text-violet-100 hover:bg-violet-500/20 disabled:opacity-50"
          >
            Add it: {l.label.toLowerCase()}
          </button>
        ))}
      </div>
    );
  }

  return (
    <div className="space-y-3 rounded-2xl border border-violet-400/25 bg-violet-500/[0.06] p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-bold text-white">Your screen recording</p>
        <button type="button" disabled={off} onClick={() => void change({ off: true })} className="text-xs font-semibold text-neutral-400 hover:text-rose-300 disabled:opacity-50">
          Take it out
        </button>
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-neutral-400">
        <span className="inline-flex items-center gap-2">
          When
          <span className="inline-flex rounded-full border border-white/10 bg-black/30 p-0.5">
            {(
              [
                { id: "writing", label: "While I write" },
                { id: "all", label: "Whole video" },
              ] as const
            ).map((w) => (
              <button
                key={w.id}
                type="button"
                disabled={off || (w.id === "writing" && !writingFound)}
                aria-pressed={track.when === w.id}
                onClick={() => (track.when === w.id ? undefined : void change({ layout: mainLook, when: w.id }))}
                className={`min-h-8 rounded-full px-3 text-xs font-bold disabled:opacity-40 ${track.when === w.id ? "bg-violet-500 text-white" : "text-neutral-300 hover:text-white"}`}
              >
                {w.label}
              </button>
            ))}
          </span>
        </span>
        <span className="inline-flex items-center gap-2">
          Look
          <span className="inline-flex rounded-full border border-white/10 bg-black/30 p-0.5">
            {LOOKS.map((l) => {
              const on = track.spans.length > 0 && track.spans.every((s) => s.layout === l.id);
              return (
                <button
                  key={l.id}
                  type="button"
                  disabled={off}
                  aria-pressed={on}
                  onClick={() => (on ? undefined : void change({ layout: l.id, when: track.when }))}
                  className={`min-h-8 rounded-full px-3 text-xs font-bold disabled:opacity-40 ${on ? "bg-violet-500 text-white" : "text-neutral-300 hover:text-white"}`}
                >
                  {l.label}
                </button>
              );
            })}
          </span>
        </span>
        {track.spans.some((s) => s.layout !== "screen") && (
          <span className="inline-flex items-center gap-2">
            {track.spans.some((s) => s.layout === "corner") ? "Your corner" : "Your side"}
            <span className="inline-flex rounded-full border border-white/10 bg-black/30 p-0.5">
              {CORNERS.map((c) => {
                const on = (track.corner ?? "br") === c.id;
                return (
                  <button
                    key={c.id}
                    type="button"
                    disabled={off}
                    aria-pressed={on}
                    aria-label={`Corner ${c.id}`}
                    onClick={() => (on ? undefined : void change({ corner: c.id }))}
                    className={`min-h-8 min-w-8 rounded-full px-2 text-xs font-bold disabled:opacity-40 ${on ? "bg-violet-500 text-white" : "text-neutral-300 hover:text-white"}`}
                  >
                    {c.label}
                  </button>
                );
              })}
            </span>
          </span>
        )}
      </div>
      {shown > 0 ? (
        <div className="space-y-1.5">
          <p className="text-[10px] font-black uppercase tracking-[0.16em] text-neutral-500">
            {shown} stretch{shown === 1 ? "" : "es"} with the screen on · tap a time to watch it
          </p>
          <div className="max-h-56 space-y-1 overflow-y-auto pr-1">
            {track.spans.map((s, i) => {
              const at = onCut[i];
              if (!at) return null;
              return (
                <div key={`${s.from}-${i}`} className="flex flex-wrap items-center gap-2 rounded-xl bg-black/20 px-2.5 py-1.5 text-xs">
                  <button type="button" onClick={() => onSeek(at.start + 0.6)} className="font-semibold text-white hover:text-violet-200" style={NUM_FONT}>
                    {clock(at.start)}–{clock(at.end)}
                  </button>
                  <span className="hidden sm:inline">
                    <LayoutMock layout={s.layout} vertical={latest.props?.format !== "vsl_16x9"} />
                  </span>
                  <select
                    value={s.layout}
                    disabled={off}
                    onChange={(e) => void change({ index: i, layout: e.target.value })}
                    className="min-h-8 rounded-lg border border-white/10 bg-white/5 px-2 text-xs text-white"
                    aria-label="How this stretch shows"
                  >
                    {LOOKS.map((l) => (
                      <option key={l.id} value={l.id} className="bg-slate-900">
                        {l.label}
                      </option>
                    ))}
                  </select>
                  <button type="button" disabled={off} onClick={() => void change({ index: i, remove: true })} className="ml-auto text-[11px] font-semibold text-neutral-500 hover:text-rose-300 disabled:opacity-50">
                    Me full screen here
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <p className="text-xs text-neutral-400">No stretch with the screen on is left in this edit. Pick “While I write” or “Whole video” to bring it back.</p>
      )}
    </div>
  );
}
