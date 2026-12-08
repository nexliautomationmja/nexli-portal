"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Eraser, Highlighter, PenLine, Plus, Redo2, Trash2, Undo2 } from "lucide-react";
import { PAD_MAX_HEIGHT, PAD_WIDTH, type Stroke } from "@/lib/sales-calls/types";

/**
 * A page to write on with the Apple Pencil (Dec 8 2026, Marcel: "write the
 * notes … using my Apple Pencil, no different from the notes section in the
 * actual Notes app"). Like Notes with "Only Draw with Apple Pencil": the
 * pencil (or a mouse) writes, a finger scrolls the page, and a resting palm
 * is ignored. Strokes are kept in the pad's own units (PAD_WIDTH wide), so the
 * writing looks the same at any screen size.
 */

type Tool = "pen" | "highlighter" | "eraser";
const INKS = [
  { c: "#0b1f44", label: "Navy" },
  { c: "#1d4ed8", label: "Blue" },
  { c: "#dc2626", label: "Red" },
];
const HIGHLIGHT = "#facc15";
const LINE_GAP = 48;
const ERASE_R = 16;

/** One stroke onto the canvas (in pad units; the context is already scaled). */
function drawStroke(ctx: CanvasRenderingContext2D, s: Stroke, from = 0) {
  const p = s.p;
  ctx.strokeStyle = s.c;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.globalAlpha = s.hl ? 0.35 : 1;
  if (p.length < 6) {
    if (from > 0 || p.length < 3) return;
    ctx.beginPath();
    ctx.fillStyle = s.c;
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

export function InkPad({
  ink,
  height,
  onChange,
}: {
  ink: Stroke[];
  height: number;
  /** After every finished stroke, erase, undo, More room or Clear. */
  onChange: (ink: Stroke[], height: number) => void;
}) {
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [cssWidth, setCssWidth] = useState(0);
  const [strokes, setStrokes] = useState<Stroke[]>(ink);
  const [padH, setPadH] = useState(height);
  const [tool, setTool] = useState<Tool>("pen");
  const [color, setColor] = useState(INKS[0].c);
  const [thick, setThick] = useState(false);
  const undo = useRef<Stroke[][]>([]);
  const redo = useRef<Stroke[][]>([]);
  /** How many undos and redos there are (the stacks live in refs). */
  const [counts, setCounts] = useState({ u: 0, r: 0 });
  const recount = () => setCounts({ u: undo.current.length, r: redo.current.length });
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

  useLayoutEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setCssWidth(el.clientWidth));
    ro.observe(el);
    setCssWidth(el.clientWidth);
    return () => ro.disconnect();
  }, []);

  /** Paper, ruled lines, the highlighter, then the ink. */
  const redraw = useCallback(() => {
    const cv = canvas.current;
    if (!cv || !cssWidth) return;
    const dpr = window.devicePixelRatio || 1;
    const ctx = cv.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, cv.width, cv.height);
    ctx.setTransform(scale * dpr, 0, 0, scale * dpr, 0, 0);
    ctx.fillStyle = "#fdfdfa";
    ctx.fillRect(0, 0, PAD_WIDTH, padH);
    ctx.strokeStyle = "rgba(59,130,246,0.13)";
    ctx.lineWidth = 1.5;
    for (let y = LINE_GAP * 1.5; y < padH; y += LINE_GAP) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(PAD_WIDTH, y);
      ctx.stroke();
    }
    for (const s of strokes) if (s.hl) drawStroke(ctx, s);
    for (const s of strokes) if (!s.hl) drawStroke(ctx, s);
  }, [strokes, padH, cssWidth, scale]);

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
      undo.current = [...undo.current.slice(-60), strokes];
      redo.current = [];
      setStrokes(next);
      setPadH(nextH);
      onChange(next, nextH);
      recount();
    },
    [strokes, padH, onChange]
  );

  const at = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: Math.round(((e.clientX - r.left) / r.width) * PAD_WIDTH), y: Math.round(((e.clientY - r.top) / r.height) * padH) };
  };
  const pressureOf = (e: PointerEvent | React.PointerEvent) => (e.pointerType === "pen" ? Math.round(Math.min(1, Math.max(0.05, e.pressure || 0.5)) * 100) : 55);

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
    const { x, y } = at(e);
    if (tool === "eraser") {
      erased.current = false;
      erase(x, y);
      live.current = { c: "", w: 0, p: [] };
      return;
    }
    live.current =
      tool === "highlighter" ? { c: HIGHLIGHT, w: 26, hl: true, p: [x, y, 50] } : { c: color, w: thick ? 7 : 4, p: [x, y, pressureOf(e)] };
    const ctx = canvas.current?.getContext("2d");
    if (ctx) drawStroke(ctx, live.current);
  }

  function erase(x: number, y: number) {
    const before = current.current;
    const keep = before.filter((s) => !hits(s, x, y));
    if (keep.length === before.length) return;
    if (!erased.current) {
      undo.current = [...undo.current.slice(-60), before];
      redo.current = [];
      erased.current = true;
      recount();
    }
    current.current = keep;
    setStrokes(keep);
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
    if (tool === "eraser") {
      for (const ev of events) erase(Math.round(((ev.clientX - r.left) / r.width) * PAD_WIDTH), Math.round(((ev.clientY - r.top) / r.height) * padH));
      return;
    }
    const from = s.p.length;
    for (const ev of events) {
      const x = Math.round(((ev.clientX - r.left) / r.width) * PAD_WIDTH);
      const y = Math.round(((ev.clientY - r.top) / r.height) * padH);
      const n = s.p.length;
      if (Math.abs(x - s.p[n - 3]) + Math.abs(y - s.p[n - 2]) < 2) continue;
      s.p.push(Math.min(PAD_WIDTH, Math.max(0, x)), Math.min(padH, Math.max(0, y)), s.hl ? 50 : pressureOf(ev));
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
    if (tool === "eraser") {
      if (erased.current) {
        onChange(current.current, padH);
        recount();
      }
      return;
    }
    if (s.p.length >= 3) commit([...strokes, s]);
  }

  function doUndo() {
    const prev = undo.current.pop();
    if (!prev) return;
    redo.current.push(strokes);
    setStrokes(prev);
    onChange(prev, padH);
    recount();
  }
  function doRedo() {
    const next = redo.current.pop();
    if (!next) return;
    undo.current.push(strokes);
    setStrokes(next);
    onChange(next, padH);
    recount();
  }

  const toolBtn = (on: boolean) =>
    `inline-flex h-10 min-w-10 items-center justify-center gap-1.5 rounded-xl border px-2.5 text-xs font-bold transition ${
      on ? "border-cyan-400/60 bg-cyan-500/15 text-white" : "border-white/10 bg-white/[0.04] text-neutral-300 hover:text-white"
    }`;

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-1.5">
        <button type="button" aria-pressed={tool === "pen"} onClick={() => setTool("pen")} className={toolBtn(tool === "pen")} title="Pen">
          <PenLine className="h-4 w-4" />
        </button>
        {INKS.map((k) => (
          <button
            key={k.c}
            type="button"
            aria-label={`${k.label} ink`}
            aria-pressed={tool === "pen" && color === k.c}
            onClick={() => {
              setTool("pen");
              setColor(k.c);
            }}
            className={toolBtn(tool === "pen" && color === k.c)}
          >
            <span className="h-4 w-4 rounded-full border border-white/40" style={{ background: k.c }} />
          </button>
        ))}
        <button type="button" aria-pressed={thick} onClick={() => setThick((t) => !t)} className={toolBtn(thick)} title="Thicker pen">
          {thick ? "Thick" : "Fine"}
        </button>
        <button type="button" aria-pressed={tool === "highlighter"} onClick={() => setTool("highlighter")} className={toolBtn(tool === "highlighter")} title="Highlighter">
          <Highlighter className="h-4 w-4" />
        </button>
        <button type="button" aria-pressed={tool === "eraser"} onClick={() => setTool("eraser")} className={toolBtn(tool === "eraser")} title="Eraser">
          <Eraser className="h-4 w-4" />
        </button>
        <span className="mx-1 h-6 w-px bg-white/10" />
        <button type="button" onClick={doUndo} disabled={!counts.u} className={`${toolBtn(false)} disabled:opacity-30`} title="Undo">
          <Undo2 className="h-4 w-4" />
        </button>
        <button type="button" onClick={doRedo} disabled={!counts.r} className={`${toolBtn(false)} disabled:opacity-30`} title="Redo">
          <Redo2 className="h-4 w-4" />
        </button>
        <span className="ml-auto flex gap-1.5">
          <button type="button" onClick={() => commit(strokes, Math.min(PAD_MAX_HEIGHT, padH + 420))} disabled={padH >= PAD_MAX_HEIGHT} className={`${toolBtn(false)} disabled:opacity-30`}>
            <Plus className="h-4 w-4" /> More room
          </button>
          <button
            type="button"
            onClick={() => {
              if (strokes.length && window.confirm("Clear the writing in this section? (Undo brings it back.)")) commit([]);
            }}
            disabled={!strokes.length}
            className={`${toolBtn(false)} disabled:opacity-30`}
            title="Clear"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        </span>
      </div>
      <div ref={wrap} className="overflow-hidden rounded-2xl border border-white/15 shadow-inner shadow-black/20" style={{ WebkitUserSelect: "none", userSelect: "none", WebkitTouchCallout: "none" }}>
        <canvas
          ref={canvas}
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={up}
          onContextMenu={(e) => e.preventDefault()}
          className="block w-full"
          style={{ height: cssWidth ? padH * scale : padH * 0.6, touchAction: "none", cursor: tool === "eraser" ? "cell" : "crosshair" }}
        />
      </div>
    </div>
  );
}
