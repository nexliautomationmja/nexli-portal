"use client";

import { useEffect, useRef, useState } from "react";

/**
 * The prospect's documents' table of contents (Dec 8 2026), like the
 * engagement letter page: a reading bar across the top, the sections in the
 * left gutter on wide screens (with how much they've read), and a row of
 * chips that stays at the top on phones and tablets.
 */

export interface DocNavItem {
  id: string;
  label: string;
  /** Numbered under the one before it (an area under "What we found"). */
  num?: number;
}

const GRADIENT = "linear-gradient(90deg, #3B82F6, #8B5CF6, #06B6D4)";

export function DocNav({ items, label }: { items: DocNavItem[]; label: string }) {
  const [active, setActive] = useState(items[0]?.id ?? "");
  const [pct, setPct] = useState(0);
  const chips = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let frame = 0;
    const measure = () => {
      frame = 0;
      const vh = window.innerHeight;
      let current = items[0]?.id ?? "";
      for (const it of items) {
        const el = document.getElementById(it.id);
        if (el && el.getBoundingClientRect().top <= vh * 0.3) current = it.id;
      }
      setActive(current);
      const max = document.documentElement.scrollHeight - vh;
      setPct((prev) => Math.max(prev, max <= 4 ? 100 : Math.round(Math.min(1, window.scrollY / max) * 100)));
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(measure);
    };
    frame = requestAnimationFrame(measure);
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      if (frame) cancelAnimationFrame(frame);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, [items]);

  // Keep the active chip in view (sideways only; the page never jumps).
  useEffect(() => {
    const row = chips.current;
    const chip = row?.querySelector<HTMLElement>(`[data-id="${CSS.escape(active)}"]`);
    if (!row || !chip) return;
    const left = chip.offsetLeft - row.clientWidth / 2 + chip.clientWidth / 2;
    row.scrollTo({ left: Math.max(0, left), behavior: "smooth" });
  }, [active]);

  return (
    <>
      <div aria-hidden="true" className="fixed inset-x-0 top-0 z-40 h-[3px] bg-white/[0.04]">
        <div className="h-full transition-[width] duration-300 ease-out" style={{ width: `${pct}%`, background: GRADIENT }} />
      </div>

      <nav
        aria-label={label}
        className="fixed top-28 z-20 hidden max-h-[calc(100vh-8rem)] w-[208px] overflow-y-auto xl:block"
        style={{ left: "max(16px, calc(50% - 384px - 232px))", scrollbarWidth: "none" }}
      >
        <p className="mb-1.5 block px-2.5 text-[10px] font-black uppercase tracking-[0.2em] text-neutral-400">
          {label} · {pct}% read
        </p>
        <div className="space-y-0.5">
          {items.map((it) => {
            const on = it.id === active;
            return (
              <a
                key={it.id}
                href={`#${it.id}`}
                aria-current={on ? "location" : undefined}
                className={`flex items-start gap-2 rounded-lg px-2.5 py-1.5 text-[12px] leading-snug transition-colors ${
                  on ? "bg-white/10 font-bold text-white" : "text-neutral-500 hover:text-neutral-200"
                } ${it.num ? "pl-5" : ""}`}
              >
                {it.num ? <span className="w-4 shrink-0 text-right tabular-nums text-neutral-600">{it.num}</span> : null}
                <span>{it.label}</span>
              </a>
            );
          })}
        </div>
      </nav>

      <nav aria-label={label} className="sticky top-0 z-30 -mx-4 bg-[#020617]/95 py-2 backdrop-blur-md sm:-mx-6 xl:hidden">
        <div ref={chips} className="flex gap-2 overflow-x-auto px-4 sm:px-6" style={{ scrollbarWidth: "none" }}>
          {items.map((it) => {
            const on = it.id === active;
            return (
              <a
                key={it.id}
                data-id={it.id}
                href={`#${it.id}`}
                aria-current={on ? "location" : undefined}
                className={`shrink-0 whitespace-nowrap rounded-full border px-3 py-1.5 text-[11px] font-bold transition-colors ${
                  on ? "border-blue-500 bg-blue-600 text-white" : "border-white/10 bg-white/5 text-neutral-400 hover:text-white"
                }`}
              >
                {it.num ? <span className="mr-1 opacity-60">{it.num}</span> : null}
                {it.label}
              </a>
            );
          })}
        </div>
      </nav>
    </>
  );
}
