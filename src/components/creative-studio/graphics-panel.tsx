"use client";

import type { Dispatch, SetStateAction } from "react";
import { CREATOR_ICONS, type CreatorIcon, type CreatorPlan } from "@/remotion/creator/plan";
import { CreatorGlyph } from "@/remotion/creator/icons";
import { clockOf } from "@/remotion/creator/comparison-timing";
import { graphicsOf, kindLabel, summaryOf, TEXT_MAX, type Graphic, type GraphicEdit, type GraphicList } from "@/remotion/creator/graphic-edit";
import { CTA_CLASSES } from "@/components/launch-pad";
import { NUM_FONT } from "@/components/engagement-launch-pad/styles";

/**
 * ✎ Edit cards (Dec 11 2026, Marcel: "can there be a way that I can actually
 * edit the cards in the edit"): every card and slide of a new-way edit, its
 * words, numbers and icon, when it shows and for how long, or taking it off.
 * The edit card keeps the draft (the preview plays it as it's typed:
 * graphic-edit.ts applyGraphicEdits, the same as the save).
 */

/** One graphic being edited: a copy of it (numbers kept as typed until saved), when it shows (typed) and for how long. */
export interface GraphicsDraftRow {
  list: GraphicList;
  from: number;
  g: Graphic;
  at: string;
  len: string;
  closing: boolean;
  start: number;
}
export interface GraphicsDraft {
  rows: GraphicsDraftRow[];
  /** The row whose words are open. */
  open: number | null;
}

/** "2.4", "0:02.4" or "1:05" → seconds (NaN if unreadable). */
function parseClock(v: string): number {
  const m = v.trim().match(/^(?:(\d+):)?(\d+(?:\.\d+)?)$/);
  return m ? Number(m[1] ?? 0) * 60 + Number(m[2]) : NaN;
}

export function graphicsDraftOf(plan: CreatorPlan, durationS: number): GraphicsDraft {
  const rows = graphicsOf(plan, durationS).map((r) => ({
    list: r.list,
    from: r.from,
    g: structuredClone(r.g),
    at: clockOf(r.start),
    len: (r.end - r.start).toFixed(1),
    closing: r.closing,
    start: r.start,
  }));
  return { rows, open: null };
}

/** The draft as the save (and the preview) takes it. */
export function editsOf(d: GraphicsDraft): GraphicEdit[] {
  return d.rows.map((r) => {
    if (r.closing) return { list: r.list, from: r.from, g: r.g };
    const start = parseClock(r.at);
    return { list: r.list, from: r.from, g: r.g, start, end: start + Number(r.len) };
  });
}

/** What the button and the panel call them: Keynote has slides, Mix both. */
export function graphicsNoun(plan: CreatorPlan): { one: string; many: string } {
  if (plan.style === "keynote") return { one: "slide", many: "slides" };
  if (plan.style === "mix") return { one: "card or slide", many: "cards & slides" };
  return { one: "card", many: "cards" };
}

const FIELD = "mt-1 h-9 w-full rounded-lg border border-white/10 bg-black/40 px-2 text-base text-white sm:text-sm";
const LABEL = "text-[11px] font-semibold text-neutral-400";

function TextField({ label, value, max, optional, onChange }: { label: string; value: string | undefined; max: number; optional?: boolean; onChange: (v: string) => void }) {
  const v = value ?? "";
  return (
    <label className="block min-w-0 flex-1">
      <span className={`flex items-baseline justify-between gap-2 ${LABEL}`}>
        <span>
          {label}
          {optional && <span className="ml-1 font-normal text-neutral-600">(optional)</span>}
        </span>
        <span className="text-[10px] font-normal text-neutral-600" style={NUM_FONT}>
          {v.length}/{max}
        </span>
      </span>
      <input value={v} maxLength={max} onChange={(e) => onChange(e.target.value)} className={FIELD} />
    </label>
  );
}

/** A number typed freely ("15,000", "$800"): kept as typed until saved, read by cleanHandGraphic. */
function NumberField({ label, value, onChange }: { label: string; value: number | string; onChange: (v: string) => void }) {
  return (
    <label className="block w-28 shrink-0">
      <span className={LABEL}>{label}</span>
      <input value={String(value)} inputMode="decimal" onChange={(e) => onChange(e.target.value)} className={FIELD} style={NUM_FONT} />
    </label>
  );
}
const typed = (v: string) => v as unknown as number;

function IconPicker({ value, onChange, label = "Icon" }: { value: CreatorIcon; onChange: (v: CreatorIcon) => void; label?: string }) {
  return (
    <div>
      <p className={LABEL}>{label}</p>
      <div className="mt-1 flex flex-wrap gap-1">
        {CREATOR_ICONS.map((icon) => (
          <button
            key={icon}
            type="button"
            onClick={() => onChange(icon)}
            aria-label={icon}
            aria-pressed={value === icon}
            className={`flex h-9 w-9 items-center justify-center rounded-lg border ${value === icon ? "border-cyan-400 bg-cyan-500/25" : "border-white/10 bg-white/5 hover:bg-white/10"}`}
          >
            <CreatorGlyph icon={icon} size={18} />
          </button>
        ))}
      </div>
    </div>
  );
}

function Toggle({ label, on, onChange }: { label: string; on: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex min-h-9 cursor-pointer items-center gap-2 text-xs font-semibold text-neutral-300">
      <input type="checkbox" checked={on} onChange={(e) => onChange(e.target.checked)} className="h-4 w-4 accent-cyan-500" />
      {label}
    </label>
  );
}

/** The fields of one graphic, by kind. `set` merges a change into it. */
function Fields({ g, set }: { g: Graphic; set: (patch: Record<string, unknown>) => void }) {
  switch (g.kind) {
    case "people":
      return (
        <>
          <TextField label="Title" value={g.title} max={TEXT_MAX.people.title} onChange={(title) => set({ title })} />
          <TextField label="Chip" optional value={g.chip} max={TEXT_MAX.people.chip} onChange={(chip) => set({ chip })} />
        </>
      );
    case "big":
      return (
        <>
          <TextField label="Small line" optional value={g.label} max={TEXT_MAX.big.label} onChange={(label) => set({ label })} />
          <TextField label="Big text" value={g.text} max={TEXT_MAX.big.text} onChange={(text) => set({ text })} />
          <IconPicker value={g.icon} onChange={(icon) => set({ icon })} />
        </>
      );
    case "counter":
      return (
        <>
          {g.steps.map((s, i) => (
            <div key={i} className="flex items-end gap-2">
              <TextField
                label={g.steps.length > 1 ? `Step ${i + 1}` : "Label"}
                value={s.label}
                max={TEXT_MAX.counter.label}
                onChange={(label) => set({ steps: g.steps.map((x, j) => (j === i ? { ...x, label } : x)) })}
              />
              <NumberField label="Number" value={s.value} onChange={(v) => set({ steps: g.steps.map((x, j) => (j === i ? { ...x, value: typed(v) } : x)) })} />
            </div>
          ))}
          <Toggle label="Money ($ in front)" on={g.prefix === "$"} onChange={(on) => set({ prefix: on ? "$" : undefined })} />
          <TextField label="Badge" optional value={g.badge} max={TEXT_MAX.counter.badge} onChange={(badge) => set({ badge })} />
          <IconPicker value={g.icon} onChange={(icon) => set({ icon })} />
        </>
      );
    case "check":
      return (
        <>
          <TextField label="Small line" optional value={g.label} max={TEXT_MAX.check.label} onChange={(label) => set({ label })} />
          <TextField label="Text" value={g.text} max={TEXT_MAX.check.text} onChange={(text) => set({ text })} />
        </>
      );
    case "calendar":
      return g.look === "training" ? (
        <>
          <TextField label="Training name" value={g.title} max={TEXT_MAX.calendar.title} onChange={(title) => set({ title })} />
          <TextField label="Button" value={g.button} max={TEXT_MAX.calendar.trainingButton} onChange={(button) => set({ button })} />
        </>
      ) : (
        <TextField label="Button" value={g.button} max={TEXT_MAX.calendar.button} onChange={(button) => set({ button })} />
      );
    case "stat":
      return (
        <>
          <TextField label="Label" optional value={g.label} max={TEXT_MAX.stat.label} onChange={(label) => set({ label })} />
          <div className="flex items-end gap-2">
            <TextField label="Big value" value={g.value} max={TEXT_MAX.stat.value} onChange={(value) => set({ value })} />
            <TextField label="Right after it" optional value={g.suffix} max={TEXT_MAX.stat.suffix} onChange={(suffix) => set({ suffix })} />
          </div>
          <TextField label="Line under it" optional value={g.sub} max={TEXT_MAX.stat.sub} onChange={(sub) => set({ sub })} />
        </>
      );
    case "bars":
      return (
        <>
          <TextField label="Label" optional value={g.label} max={TEXT_MAX.bars.label} onChange={(label) => set({ label })} />
          {g.bars.map((b, i) => (
            <div key={i} className="flex items-end gap-2">
              <TextField label={`Bar ${i + 1}`} value={b.label} max={TEXT_MAX.bars.bar} onChange={(label) => set({ bars: g.bars.map((x, j) => (j === i ? { ...x, label } : x)) })} />
              <NumberField label="Number" value={b.value} onChange={(v) => set({ bars: g.bars.map((x, j) => (j === i ? { ...x, value: typed(v) } : x)) })} />
            </div>
          ))}
          <Toggle label="Money ($ in front)" on={g.money} onChange={(money) => set({ money })} />
          <TextField label="After the numbers" optional value={g.suffix} max={TEXT_MAX.bars.suffix} onChange={(suffix) => set({ suffix })} />
        </>
      );
    case "trend":
      return (
        <>
          <TextField label="Label" optional value={g.label} max={TEXT_MAX.trend.label} onChange={(label) => set({ label })} />
          <TextField label="Big word" value={g.word} max={TEXT_MAX.trend.word} onChange={(word) => set({ word })} />
          <div>
            <p className={LABEL}>The line goes</p>
            <div className="mt-1 flex gap-1">
              {(["flat", "up", "down"] as const).map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => set({ direction: d })}
                  aria-pressed={g.direction === d}
                  className={`min-h-9 rounded-full border px-3 text-xs font-bold capitalize ${g.direction === d ? "border-cyan-400 bg-cyan-500/20 text-white" : "border-white/10 bg-white/5 text-neutral-300 hover:text-white"}`}
                >
                  {d}
                </button>
              ))}
            </div>
          </div>
          <TextField label="Tag" optional value={g.tag} max={TEXT_MAX.trend.tag} onChange={(tag) => set({ tag })} />
        </>
      );
    case "flow":
      return (
        <>
          <TextField label="Label" optional value={g.label} max={TEXT_MAX.flow.label} onChange={(label) => set({ label })} />
          {g.nodes.map((n, i) => (
            <div key={i} className="space-y-1.5 rounded-lg border border-white/5 p-2">
              <TextField label={`Step ${i + 1}`} value={n.text} max={TEXT_MAX.flow.node} onChange={(text) => set({ nodes: g.nodes.map((x, j) => (j === i ? { ...x, text } : x)) })} />
              <IconPicker label={`Step ${i + 1} icon`} value={n.icon} onChange={(icon) => set({ nodes: g.nodes.map((x, j) => (j === i ? { ...x, icon } : x)) })} />
            </div>
          ))}
        </>
      );
    case "pill":
      return g.look === "training" ? (
        <>
          <TextField label="Training name" value={g.title} max={TEXT_MAX.pill.title} onChange={(title) => set({ title })} />
          <TextField label="Button" value={g.text} max={TEXT_MAX.pill.trainingText} onChange={(text) => set({ text })} />
        </>
      ) : (
        <TextField label="Words" value={g.text} max={TEXT_MAX.pill.text} onChange={(text) => set({ text })} />
      );
  }
}

export function GraphicsPanel({
  draft,
  setDraft,
  noun,
  error,
  busy,
  onWatch,
  onShow,
  now,
  onSave,
  onCancel,
}: {
  draft: GraphicsDraft;
  setDraft: Dispatch<SetStateAction<GraphicsDraft | null>>;
  noun: { one: string; many: string };
  error: string | null;
  busy: boolean;
  /** Play the preview from there. */
  onWatch: (t: number) => void;
  /** Hold the preview on that moment. */
  onShow: (t: number) => void;
  /** Where the preview is now (seconds). */
  now: () => number;
  onSave: () => void;
  onCancel: () => void;
}) {
  const setRow = (i: number, change: Partial<GraphicsDraftRow>) => setDraft((d) => (d ? { ...d, rows: d.rows.map((x, j) => (j === i ? { ...x, ...change } : x)) } : d));
  const setG = (i: number, patch: Record<string, unknown>) =>
    setDraft((d) => (d ? { ...d, rows: d.rows.map((x, j) => (j === i ? { ...x, g: { ...x.g, ...patch } as Graphic } : x)) } : d));
  const open = (i: number) => {
    const row = draft.rows[i];
    setDraft((d) => (d ? { ...d, open: d.open === i ? null : i } : d));
    if (row && draft.open !== i) {
      const start = row.closing ? row.start : parseClock(row.at);
      if (Number.isFinite(start)) onShow(start + (row.closing ? 1.2 : 0.6));
    }
  };
  const remove = (i: number) => setDraft((d) => (d ? { rows: d.rows.filter((_, j) => j !== i), open: null } : d));

  return (
    <div className="min-w-0 space-y-3 max-sm:order-first">
      <p className="text-sm text-neutral-200">
        Change what each {noun.one} says, <b className="text-white">when it shows</b> and for how long, or take it off. The preview plays it as you type. Play it and tap{" "}
        <b className="text-white">Now</b> to use where it is.
      </p>
      {!draft.rows.length && <p className="text-xs text-neutral-400">No {noun.many} left. Save to take them all off, or Cancel to keep them.</p>}
      <div className="space-y-2">
        {draft.rows.map((row, i) => {
          const isOpen = draft.open === i;
          const start = row.closing ? row.start : parseClock(row.at);
          const len = Number(row.len);
          return (
            <div key={`${row.list}:${row.from}`} className={`rounded-xl border p-2.5 ${isOpen ? "border-cyan-400/40 bg-cyan-500/[0.04]" : "border-white/10 bg-white/[0.03]"}`}>
              <div className="flex items-center gap-1.5">
                <button type="button" onClick={() => open(i)} className="min-h-9 min-w-0 flex-1 text-left">
                  <span className="flex min-w-0 items-center gap-2">
                    <span className="shrink-0 rounded bg-cyan-500/20 px-1.5 py-0.5 text-[10px] font-bold text-cyan-200">{kindLabel(row.g)}</span>
                    <span className="truncate text-xs font-bold text-white">{summaryOf(row.g) || "—"}</span>
                  </span>
                  <span className="mt-0.5 block text-[11px] text-neutral-500" style={NUM_FONT}>
                    {Number.isFinite(start) ? clockOf(start) : "?"}
                    {row.closing ? " to the end" : Number.isFinite(len) ? ` · ${len} s` : ""}
                  </span>
                </button>
                {Number.isFinite(start) && (
                  <button type="button" onClick={() => onWatch(Math.max(0, start - 0.3))} className="min-h-9 shrink-0 px-1.5 text-[11px] font-semibold text-cyan-300 hover:text-white">
                    ▶ Watch
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => open(i)}
                  className={`min-h-9 shrink-0 rounded-full border px-2.5 text-[11px] font-bold ${isOpen ? "border-cyan-400 bg-cyan-500/20 text-white" : "border-white/10 bg-white/5 text-neutral-200 hover:text-white"}`}
                  aria-expanded={isOpen}
                >
                  {isOpen ? "Close" : "✎"}
                </button>
                <button type="button" onClick={() => remove(i)} className="min-h-9 shrink-0 px-1.5 text-sm text-neutral-500 hover:text-rose-300" aria-label="Take it off" title="Take it off">
                  🗑
                </button>
              </div>
              {isOpen && (
                <div className="mt-2 space-y-2.5">
                  <Fields g={row.g} set={(patch) => setG(i, patch)} />
                  {row.closing ? (
                    <p className="text-[11px] text-neutral-500">It stays up from {clockOf(row.start)} to the end.</p>
                  ) : (
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-white/5 pt-2.5">
                      <label className="flex items-center gap-1.5 text-[11px] font-semibold text-neutral-400">
                        Shows at
                        <input
                          value={row.at}
                          onChange={(e) => setRow(i, { at: e.target.value })}
                          inputMode="decimal"
                          className="h-9 w-20 rounded-lg border border-white/10 bg-black/40 px-2 text-base text-white sm:text-sm"
                          style={NUM_FONT}
                          aria-label="Shows at (minutes:seconds)"
                        />
                      </label>
                      <button
                        type="button"
                        onClick={() => setRow(i, { at: clockOf(Math.round(now() * 10) / 10) })}
                        className="min-h-9 rounded-full border border-white/10 bg-white/5 px-2.5 text-[11px] font-bold text-neutral-200 hover:text-white"
                      >
                        Now
                      </button>
                      <label className="flex items-center gap-1.5 text-[11px] font-semibold text-neutral-400">
                        For
                        <input
                          type="number"
                          min={0.5}
                          max={30}
                          step={0.1}
                          value={row.len}
                          onChange={(e) => setRow(i, { len: e.target.value })}
                          className="h-9 w-16 rounded-lg border border-white/10 bg-black/40 px-2 text-base text-white sm:text-sm"
                          style={NUM_FONT}
                          aria-label="How long it shows (seconds)"
                        />
                        s
                      </label>
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
      {error && <p className="rounded-xl border border-amber-400/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-100">{error}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={onSave} disabled={busy || Boolean(error)} className={`${CTA_CLASSES} disabled:opacity-50`}>
          Save
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="rounded-full border border-white/10 bg-white/5 px-4 py-2.5 text-sm font-semibold text-neutral-300 hover:bg-white/10 hover:text-white"
        >
          Cancel
        </button>
      </div>
    </div>
  );
}
