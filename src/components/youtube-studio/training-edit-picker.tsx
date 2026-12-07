"use client";

import { useState } from "react";
import { Chip } from "@/components/creative-studio/canvas";
import type { TrainingEditStyle } from "@/lib/youtube-studio/shared";

/**
 * How every part of a free training is edited (Dec 7 2026, Marcel: "cinematic
 * edits, keynote, or mix no different from the ads just in horizontal
 * format"). Picked once on the training card: each part's edit then starts in
 * it by itself. A part can still be restyled on its own page.
 */

export const TRAINING_EDIT_LOOKS: { id: TrainingEditStyle; label: string; blurb: string; isNew: boolean }[] = [
  {
    id: "cinematic",
    label: "Cinematic",
    blurb: "Two-tone captions over her chest, a wide and a close camera with whips, frosted-glass cards, the calendar that turns into the button.",
    isNew: true,
  },
  {
    id: "keynote",
    label: "Keynote",
    blurb: "Kinetic captions and punch-ins on her, then bright full-screen slides: huge numbers, charts that build as she says them.",
    isNew: true,
  },
  {
    id: "mix",
    label: "Mix",
    blurb: "Cinematic over her (captions, whips, glass cards, the calendar button) with Keynote's full-screen slides for the numbers.",
    isNew: true,
  },
  {
    id: "custom",
    label: "The old way",
    blurb: "The training's rulebook edit: captions, a “Part N” banner, cards for the key numbers, gentle zooms.",
    isNew: false,
  },
];

export const trainingEditLabel = (s: TrainingEditStyle) => TRAINING_EDIT_LOOKS.find((l) => l.id === s)?.label ?? s;

export function TrainingEditPicker({
  current,
  needed,
  disabled,
  onPick,
}: {
  current: TrainingEditStyle | null;
  /** Approved cuts are waiting on the pick. */
  needed: boolean;
  disabled: boolean;
  onPick: (s: TrainingEditStyle) => void;
}) {
  // Once picked it folds to one line (the card has a lot on it); "Change" opens it again.
  const [open, setOpen] = useState(!current);
  if (current && !open) {
    return (
      <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-white/10 bg-black/20 p-3">
        <div className="w-20 shrink-0">
          <WideMock style={current} />
        </div>
        <p className="min-w-0 flex-1 text-sm text-neutral-200">
          Every part is edited in <b className="text-white">{trainingEditLabel(current)}</b>. One part can still be restyled on its own page.
        </p>
        <button type="button" onClick={() => setOpen(true)} disabled={disabled} className="min-h-9 rounded-full border border-white/15 bg-white/5 px-3.5 text-xs font-bold text-white hover:border-cyan-400/40 disabled:opacity-50">
          Change
        </button>
      </div>
    );
  }
  return (
    <div className={`rounded-2xl border p-3 ${needed ? "border-amber-400/40 bg-amber-500/[0.07]" : "border-white/10 bg-black/20"}`}>
      <p className="text-sm text-neutral-200">
        <b className="text-white">How every part is edited.</b>{" "}
        {needed
          ? "Pick one: the approved cuts are waiting for it."
          : current
            ? "Each part is edited this way by itself. Change it any time, or restyle one part on its own page."
            : "Pick one, and each part is edited that way by itself once its cut is approved. One part can still be restyled on its own page."}
      </p>
      <div className="mt-2.5 grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="How every part is edited">
        {TRAINING_EDIT_LOOKS.map((s) => {
          const on = current === s.id;
          return (
            <button
              key={s.id}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => {
                onPick(s.id);
                setOpen(false);
              }}
              disabled={disabled}
              className={`flex items-start gap-3 rounded-2xl border p-2.5 text-left transition disabled:opacity-50 ${
                on ? "border-cyan-400/70 bg-cyan-500/15" : "border-white/10 bg-white/[0.03] hover:border-cyan-400/40 hover:bg-white/[0.06]"
              }`}
            >
              <span className="w-28 shrink-0">
                <WideMock style={s.id} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-1.5">
                  <span className="text-sm font-bold text-white">{s.label}</span>
                  {s.isNew && <Chip tone="blue">New way</Chip>}
                  {on && <Chip tone="green">✓ Picked</Chip>}
                </span>
                <span className="mt-1 block text-xs leading-relaxed text-neutral-400">{s.blurb}</span>
              </span>
            </button>
          );
        })}
      </div>
      <p className="mt-2 text-[11px] leading-relaxed text-neutral-400">
        The same edits as the ads, laid out for 16:9: the same captions and cards on her chest, the slides across the screen. Only the last part ends on the &ldquo;See if you qualify&rdquo; button.
      </p>
    </div>
  );
}

/** Each look, drawn small in 16:9. */
function WideMock({ style }: { style: TrainingEditStyle }) {
  const bright = style === "keynote";
  return (
    <div
      aria-hidden
      className={`relative aspect-video w-full overflow-hidden rounded-lg border border-white/15 ${
        bright ? "bg-gradient-to-br from-slate-100 to-slate-300" : "bg-gradient-to-b from-[#3a2a1f] to-[#0e0b12]"
      }`}
    >
      {style === "keynote" ? (
        <>
          {/* A full-screen slide, tilted: a big number and bars building. */}
          <div className="absolute inset-[12%] rounded-md bg-white shadow-lg" style={{ transform: "perspective(200px) rotateY(-8deg)" }}>
            <div className="absolute left-[10%] top-[14%] h-[16%] w-[34%] rounded-sm bg-[#2563eb]" />
            <div className="absolute bottom-[14%] left-[10%] flex h-[46%] w-[60%] items-end gap-[6%]">
              {[40, 62, 80, 100].map((h) => (
                <div key={h} className="flex-1 rounded-t-sm bg-[#3b82f6]" style={{ height: `${h}%` }} />
              ))}
            </div>
          </div>
        </>
      ) : (
        <>
          {/* Her, centre frame. */}
          <div className="absolute bottom-0 left-[38%] h-[58%] w-[24%] rounded-t-full bg-slate-400/40" />
          <div className="absolute bottom-[50%] left-[44.5%] aspect-square w-[11%] rounded-full bg-slate-300/50" />
          {/* A frosted card on her chest (the old way's sits beside her). */}
          {style === "custom" ? (
            <div className="absolute left-[7%] top-[22%] h-[34%] w-[24%] rounded-md border border-white/30 bg-white/20 backdrop-blur-sm" />
          ) : (
            <div className="absolute left-[34%] top-[56%] h-[22%] w-[32%] rounded-md border border-white/40 bg-gradient-to-br from-white/35 to-indigo-300/25 backdrop-blur-sm" />
          )}
          {style === "mix" && (
            // Keynote's slide, coming in for the numbers.
            <div className="absolute right-[5%] top-[12%] h-[40%] w-[26%] rounded-md bg-white/90">
              <div className="absolute bottom-[14%] left-[12%] flex h-[56%] w-[70%] items-end gap-[8%]">
                {[45, 70, 100].map((h) => (
                  <div key={h} className="flex-1 rounded-t-sm bg-[#3b82f6]" style={{ height: `${h}%` }} />
                ))}
              </div>
            </div>
          )}
          {style === "custom" && <div className="absolute left-[6%] top-[8%] h-[11%] w-[40%] rounded-sm bg-white/85" />}
        </>
      )}
      {/* The old way's captions along the bottom; the new way's are on her chest (where the card is, between cards). */}
      {style === "custom" && (
        <div className="absolute bottom-[7%] left-1/2 flex h-[9%] w-[46%] -translate-x-1/2 gap-[4%]">
          <div className="h-full flex-[3] rounded-sm bg-white/90" />
          <div className="h-full flex-[2] rounded-sm bg-[#facc15]" />
        </div>
      )}
    </div>
  );
}
