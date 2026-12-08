"use client";

import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from "react";
import { Eraser, Highlighter, PenLine, Plus, Redo2, Trash2, Undo2 } from "lucide-react";
import { HIGHLIGHT, INKS, inkOnDark } from "@/lib/sales-calls/doc-style";
import { PAD_MAX_HEIGHT, PAD_WIDTH, type Stroke } from "@/lib/sales-calls/types";

/**
 * A blank space in the Nexli document to write in with the Apple Pencil
 * (Dec 8 2026). Marcel: "leave a blank space for me to write … the same
 * background … the writing … in white". Like Notes with "Only Draw with
 * Apple Pencil": the pencil (or a mouse) writes, a finger scrolls the page,
 * a resting palm is ignored. The pen is chosen once for the whole document
 * (PenBar); undo works on the space written in last. Strokes are kept in pad
 * units (PAD_WIDTH wide), so the writing looks the same at any width.
 */

export type PenTool = "pen" | "highlighter" | "eraser";
export interface PenSettings {
  tool: PenTool;
  color: string;
  thick: boolean;
}
export const DEFAULT_PEN: PenSettings = { tool: "pen", color: INKS[0].c, thick: false };

export interface WritingSpaceHandle {
  undo: () => void;
  redo: () => void;
}

const ERASE_R = 16;

function drawStroke(ctx: CanvasRenderingContext2D, s: Stroke, from = 0) {
  const p = s.p;
  const color = s.hl ? s.c : inkOnDark(s.c);
  ctx.strokeStyle = color;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.globalAlpha = s.hl ? 0.32 : 1;
  if (p.length < 6) {
    if (from > 0 || p.length < 3) return;
    ctx.beginPath();
    ctx.fillStyle = color;
    ctx.arc(p[0], p[1], (s.w * (0.4 + (p[2] / 100) * 0.8)) / 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
    return;
  }
  for (let i = Math.max(3, from); i + 2 < p.length; i += 3) {
    ctx.lineWidth = s.hl ? s.w : s.w * (0.4 + (p[i + 2] / 100) * 0.8);
    ctx.beginPath();
    ctx.moveTo(p[i - 3], p[i - 2]);
    ctx.lineTo(p[i], p[i + 1]);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

function hits(s: Stroke, x: number, y: number): boolean {
  const r2 = (ERASE_R + s.w / 2) ** 2;
  for (let i = 0; i + 2 < s.p.length; i += 3) {
    const dx = s.p[i] - x;
    const dy = s.p[i + 1] - y;
    if (dx * dx + dy * dy <= r2) return true;
  }
  return false;
}

export function WritingSpace({
  ink,
  height,
  pen,
  onChange,
  onUsed,
  onHistory,
  ref,
}: {
  ink: Stroke[];
  height: number;
  pen: PenSettings;
  /** After every finished stroke, erase, undo, More room or Clear. */
  onChange: (ink: Stroke[], height: number) => void;
  /** The pencil touched this space (it becomes the one undo works on). */
  onUsed: () => void;
  /** How many undos and redos this space has. */
  onHistory: (undo: number, redo: number) => void;
  ref?: React.Ref<WritingSpaceHandle>;
}) {
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [cssWidth, setCssWidth] = useState(0);
  const [strokes, setStrokes] = useState<Stroke[]>(ink);
  const [padH, setPadH] = useState(height);
  const undoStack = useRef<Stroke[][]>([]);
  const redoStack = useRef<Stroke[][]>([]);
  const live = useRef<Stroke | null>(null);
  const penDownAt = useRef(0);
  const touch = useRef<{ id: number; y: number; moved: boolean } | null>(null);
  const erased = useRef(false);
  /** The strokes as they are this instant (an erase swipe removes several between renders). */
  const current = useRef<Stroke[]>(ink);
  useEffect(() => {
    current.current = strokes;
  }, [strokes]);

  const scale = cssWidth > 0 ? cssWidth / PAD_WIDTH : 1;
  const history = useCallback(() => onHistory(undoStack.current.length, redoStack.current.length), [onHistory]);

  useLayoutEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setCssWidth(el.clientWidth));
    ro.observe(el);
    setCssWidth(el.clientWidth);
    return () => ro.disconnect();
  }, []);

  /** The highlighter, then the ink, on the page's own background (the canvas is clear). */
  const redraw = useCallback(() => {
    const cv = canvas.current;
    if (!cv || !cssWidth) return;
    const dpr = window.devicePixelRatio || 1;
    const ctx = cv.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, cv.width, cv.height);
    ctx.setTransform(scale * dpr, 0, 0, scale * dpr, 0, 0);
    for (const s of strokes) if (s.hl) drawStroke(ctx, s);
    for (const s of strokes) if (!s.hl) drawStroke(ctx, s);
  }, [strokes, cssWidth, scale]);

  useEffect(() => {
    const cv = canvas.current;
    if (!cv || !cssWidth) return;
    const dpr = window.devicePixelRatio || 1;
    const w = Math.round(cssWidth * dpr);
    const h = Math.round(padH * scale * dpr);
    if (cv.width !== w || cv.height !== h) {
      cv.width = w;
      cv.height = h;
    }
    redraw();
  }, [cssWidth, padH, scale, redraw]);

  const commit = useCallback(
    (next: Stroke[], nextH = padH) => {
      undoStack.current = [...undoStack.current.slice(-60), current.current];
      redoStack.current = [];
      current.current = next;
      setStrokes(next);
      setPadH(nextH);
      onChange(next, nextH);
      history();
    },
    [padH, onChange, history]
  );

  useImperativeHandle(
    ref,
    () => ({
      undo() {
        const prev = undoStack.current.pop();
        if (!prev) return;
        redoStack.current.push(current.current);
        current.current = prev;
        setStrokes(prev);
        onChange(prev, padH);
        history();
      },
      redo() {
        const next = redoStack.current.pop();
        if (!next) return;
        undoStack.current.push(current.current);
        current.current = next;
        setStrokes(next);
        onChange(next, padH);
        history();
      },
    }),
    [onChange, padH, history]
  );

  const pressureOf = (e: PointerEvent | React.PointerEvent) => (e.pointerType === "pen" ? Math.round(Math.min(1, Math.max(0.05, e.pressure || 0.5)) * 100) : 55);
  const pointAt = (ev: { clientX: number; clientY: number }, r: DOMRect) => ({
    x: Math.min(PAD_WIDTH, Math.max(0, Math.round(((ev.clientX - r.left) / r.width) * PAD_WIDTH))),
    y: Math.min(padH, Math.max(0, Math.round(((ev.clientY - r.top) / r.height) * padH))),
  });

  function erase(x: number, y: number) {
    const before = current.current;
    const keep = before.filter((s) => !hits(s, x, y));
    if (keep.length === before.length) return;
    if (!erased.current) {
      undoStack.current = [...undoStack.current.slice(-60), before];
      redoStack.current = [];
      erased.current = true;
      history();
    }
    current.current = keep;
    setStrokes(keep);
  }

  function down(e: React.PointerEvent<HTMLCanvasElement>) {
    if (e.pointerType === "touch") {
      // A finger scrolls; a palm (a big contact, or any touch while the pencil is writing) does nothing.
      const palm = e.width > 40 || e.height > 40 || live.current !== null || e.timeStamp - penDownAt.current < 600;
      if (!palm && !touch.current) touch.current = { id: e.pointerId, y: e.clientY, moved: false };
      return;
    }
    if (e.button !== 0 && e.pointerType === "mouse") return;
    e.preventDefault();
    touch.current = null;
    penDownAt.current = e.timeStamp;
    e.currentTarget.setPointerCapture(e.pointerId);
    onUsed();
    const { x, y } = pointAt(e, e.currentTarget.getBoundingClientRect());
    if (pen.tool === "eraser") {
      erased.current = false;
      erase(x, y);
      live.current = { c: "", w: 0, p: [] };
      return;
    }
    live.current = pen.tool === "highlighter" ? { c: HIGHLIGHT, w: 26, hl: true, p: [x, y, 50] } : { c: pen.color, w: pen.thick ? 7 : 4, p: [x, y, pressureOf(e)] };
    const ctx = canvas.current?.getContext("2d");
    if (ctx) drawStroke(ctx, live.current);
  }

  function move(e: React.PointerEvent<HTMLCanvasElement>) {
    if (e.pointerType === "touch") {
      const t = touch.current;
      if (!t || t.id !== e.pointerId || live.current) return;
      const dy = t.y - e.clientY;
      if (!t.moved && Math.abs(dy) < 8) return;
      t.moved = true;
      window.scrollBy(0, dy);
      t.y = e.clientY;
      return;
    }
    const s = live.current;
    if (!s) return;
    penDownAt.current = e.timeStamp;
    const events = typeof e.nativeEvent.getCoalescedEvents === "function" ? e.nativeEvent.getCoalescedEvents() : [e.nativeEvent];
    const r = e.currentTarget.getBoundingClientRect();
    if (pen.tool === "eraser") {
      for (const ev of events) {
        const { x, y } = pointAt(ev, r);
        erase(x, y);
      }
      return;
    }
    const from = s.p.length;
    for (const ev of events) {
      const { x, y } = pointAt(ev, r);
      const n = s.p.length;
      if (Math.abs(x - s.p[n - 3]) + Math.abs(y - s.p[n - 2]) < 2) continue;
      s.p.push(x, y, s.hl ? 50 : pressureOf(ev));
    }
    const ctx = canvas.current?.getContext("2d");
    if (ctx && s.p.length > from) drawStroke(ctx, s, from);
  }

  function up(e: React.PointerEvent<HTMLCanvasElement>) {
    if (e.pointerType === "touch") {
      if (touch.current?.id === e.pointerId) touch.current = null;
      return;
    }
    const s = live.current;
    live.current = null;
    penDownAt.current = e.timeStamp;
    if (!s) return;
    if (pen.tool === "eraser") {
      if (erased.current) onChange(current.current, padH);
      return;
    }
    if (s.p.length >= 3) commit([...current.current, s]);
  }

  return (
    <div>
      <div
        ref={wrap}
        className="relative rounded-2xl border border-dashed border-white/[0.12]"
        style={{ WebkitUserSelect: "none", userSelect: "none", WebkitTouchCallout: "none" }}
      >
        <canvas
          ref={canvas}
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={up}
          onContextMenu={(e) => e.preventDefault()}
          className="block w-full"
          style={{ height: cssWidth ? padH * scale : padH * 0.6, touchAction: "none", cursor: pen.tool === "eraser" ? "cell" : "crosshair" }}
          aria-label="Write your notes here"
        />
      </div>
      <div className="mt-1.5 flex justify-end gap-1">
        <button
          type="button"
          onClick={() => commit(current.current, Math.min(PAD_MAX_HEIGHT, padH + 420))}
          disabled={padH >= PAD_MAX_HEIGHT}
          className="inline-flex min-h-9 items-center gap-1 rounded-full px-2.5 text-[11px] font-semibold text-white/45 hover:text-white disabled:opacity-30"
        >
          <Plus className="h-3.5 w-3.5" /> More room
        </button>
        <button
          type="button"
          onClick={() => {
            if (strokes.length && window.confirm("Clear the writing in this section? (Undo brings it back.)")) commit([]);
          }}
          disabled={!strokes.length}
          className="inline-flex min-h-9 items-center gap-1 rounded-full px-2.5 text-[11px] font-semibold text-white/45 hover:text-rose-300 disabled:opacity-30"
        >
          <Trash2 className="h-3.5 w-3.5" /> Clear
        </button>
      </div>
    </div>
  );
}

/** The one pen bar for the whole document, floating at the bottom while you write. */
export function PenBar({
  pen,
  onPen,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
}: {
  pen: PenSettings;
  onPen: (p: PenSettings) => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
}) {
  const btn = (on: boolean) =>
    `inline-flex h-10 min-w-10 items-center justify-center rounded-full px-2.5 text-xs font-bold transition ${on ? "bg-white/20 text-white" : "text-white/70 hover:bg-white/10 hover:text-white"}`;
  return (
    <div className="pointer-events-none sticky bottom-4 z-20 mt-6 flex justify-center">
      <div className="pointer-events-auto flex flex-wrap items-center justify-center gap-0.5 rounded-full border border-white/15 bg-[#0A1628]/90 p-1 shadow-2xl shadow-black/50 backdrop-blur">
        {INKS.map((k) => (
          <button
            key={k.c}
            type="button"
            aria-label={`${k.label} ink`}
            aria-pressed={pen.tool === "pen" && pen.color === k.c}
            onClick={() => onPen({ ...pen, tool: "pen", color: k.c })}
            className={btn(pen.tool === "pen" && pen.color === k.c)}
          >
            <span className="h-4 w-4 rounded-full border border-white/30" style={{ background: k.c }} />
          </button>
        ))}
        <button type="button" aria-pressed={pen.thick} onClick={() => onPen({ ...pen, tool: "pen", thick: !pen.thick })} className={btn(false)} title="Pen size">
          <PenLine className="h-4 w-4" />
          <span className="ml-1">{pen.thick ? "Thick" : "Fine"}</span>
        </button>
        <button type="button" aria-label="Highlighter" aria-pressed={pen.tool === "highlighter"} onClick={() => onPen({ ...pen, tool: "highlighter" })} className={btn(pen.tool === "highlighter")}>
          <Highlighter className="h-4 w-4" />
        </button>
        <button type="button" aria-label="Eraser" aria-pressed={pen.tool === "eraser"} onClick={() => onPen({ ...pen, tool: "eraser" })} className={btn(pen.tool === "eraser")}>
          <Eraser className="h-4 w-4" />
        </button>
        <span className="mx-1 h-6 w-px bg-white/15" />
        <button type="button" aria-label="Undo" onClick={onUndo} disabled={!canUndo} className={`${btn(false)} disabled:opacity-30`}>
          <Undo2 className="h-4 w-4" />
        </button>
        <button type="button" aria-label="Redo" onClick={onRedo} disabled={!canRedo} className={`${btn(false)} disabled:opacity-30`}>
          <Redo2 className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
