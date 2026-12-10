"use client";

import { Fragment, useEffect, useId, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { ArrowDown, ArrowRight, ChevronLeft, ChevronRight, ExternalLink } from "lucide-react";
import {
  ROAS_CALCULATOR_URL,
  SCENARIO_CAPTION,
  SCENARIO_VIEWS,
  SCENARIOS,
  type ScenarioCase,
  type ScenarioData,
  type ScenarioView,
} from "@/lib/sales-calls/scenarios";

/**
 * The Nexli library's ad-spend scenarios post (Dec 10 2026), under the terms
 * on a prospect's Bottleneck Analysis: the same post as the second one on
 * nexli.net/educational-library, as a COPY of the site's
 * components/library/ScenarioCards.tsx (the seven cards), Cards.tsx (Frame,
 * Brand, Stars) and PostCard.tsx (the carousel, the link bar, the caption).
 * Keep it in step by hand when the site's post changes. The like, comment,
 * share and save buttons are left off: nothing here would do anything.
 *
 * Every size inside a card is in container units (cqw), so a card scales
 * like an image. Spans and divs, no <p> or <h*>: the portal's base styles
 * colour those.
 */

type Tone = "green" | "blue" | "warm";

const CASES: { key: ScenarioCase; label: string; color: string; tone: Tone; hero: string }[] = [
  { key: "best", label: "Best case", color: "#34d399", tone: "green", hero: "linear-gradient(90deg, #d1fae5, #34d399 55%, #22d3ee)" },
  { key: "average", label: "Average case", color: "#22d3ee", tone: "blue", hero: "linear-gradient(90deg, #bfdbfe, #38bdf8 50%, #22d3ee)" },
  { key: "worst", label: "Below average", color: "#fbbf24", tone: "warm", hero: "linear-gradient(90deg, #fef3c7, #fbbf24 55%, #fb923c)" },
];
const caseOf = (k: ScenarioCase) => CASES.find((c) => c.key === k) ?? CASES[1];

const GLOWS: Record<Tone, string> = {
  blue: "radial-gradient(120% 75% at 0% 0%, rgba(37,99,235,0.42), transparent 62%), radial-gradient(90% 70% at 100% 100%, rgba(6,182,212,0.28), transparent 60%)",
  green: "radial-gradient(120% 75% at 0% 0%, rgba(16,185,129,0.34), transparent 62%), radial-gradient(90% 70% at 100% 100%, rgba(34,211,238,0.24), transparent 60%)",
  warm: "radial-gradient(120% 75% at 0% 0%, rgba(249,115,22,0.30), transparent 62%), radial-gradient(90% 70% at 100% 100%, rgba(225,29,72,0.20), transparent 60%)",
};

const GRADIENT_TEXT = "bg-gradient-to-r from-[#60a5fa] via-[#38bdf8] to-[#22d3ee] bg-clip-text text-transparent";

// ── Numbers ─────────────────────────────────────────────────────────────────

const usd = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;
/** $5K, $840K, $1.11M. */
const short = (n: number) => (Math.round(n) < 500 ? "$0" : n >= 999_500 ? `$${+(n / 1e6).toFixed(2)}M` : `$${Math.round(n / 1000)}K`);
const whole = (n: number) => String(Math.round(n));
/** 24x, 3x, 2.5x. */
const times = (r: number) => `${r >= 10 ? Math.round(r) : +r.toFixed(1)}x`;

const runAt = (card: ScenarioData, spend: number) => card.runs.find((r) => r.spend === spend) ?? card.runs.find((r) => r.spend === card.start) ?? card.runs[0];
const maxOf = (card: ScenarioData, key: "revenue" | "calls") => Math.max(1, ...card.runs.flatMap((r) => CASES.map((c) => r.cases[c.key][key])));

// ── The budget, shared by every card of the post ────────────────────────────

let picked: number | null = null;
const listeners = new Set<() => void>();
function subscribe(f: () => void) {
  listeners.add(f);
  return () => {
    listeners.delete(f);
  };
}
function useBudget(start: number): [number, (spend: number) => void] {
  const spend = useSyncExternalStore(subscribe, () => picked ?? start, () => start);
  const set = (s: number) => {
    picked = s;
    listeners.forEach((f) => f());
  };
  return [spend, set];
}

// ── Motion ──────────────────────────────────────────────────────────────────

/** True from the first time at least half the card is on screen (a slide scrolled out of the carousel is clipped by it). */
function useOnScreen() {
  const ref = useRef<HTMLDivElement>(null);
  const [on, setOn] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || on) return;
    const obs = new IntersectionObserver(
      ([e]) => {
        if (e.isIntersecting && e.intersectionRatio >= 0.5) {
          setOn(true);
          obs.disconnect();
        }
      },
      { threshold: [0, 0.5, 1] }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [on]);
  return { ref, on };
}

const stillPlease = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Counts from where it was to `value` once `run` is true. */
function Count({ value, run, format }: { value: number; run: boolean; format: (n: number) => string }) {
  const [shown, setShown] = useState(0);
  const from = useRef(0);
  useEffect(() => {
    if (!run) return;
    const a = from.current;
    if (a === value) return;
    let raf = 0;
    if (stillPlease()) {
      // Reduced motion: the number, without counting up.
      raf = requestAnimationFrame(() => {
        from.current = value;
        setShown(value);
      });
      return () => cancelAnimationFrame(raf);
    }
    const t0 = performance.now();
    const tick = (t: number) => {
      const p = Math.min(1, (t - t0) / 750);
      const x = a + (value - a) * (1 - (1 - p) ** 3);
      from.current = x;
      setShown(x);
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, run]);
  return <>{format(shown)}</>;
}

// ── The library's card pieces (nexli.net components/library/Cards.tsx) ─────

/** The library's mark: the three chevrons in their own blues. */
function LibraryMark({ className }: { className?: string }) {
  const id = useId().replace(/:/g, "");
  return (
    <svg className={className} viewBox="0 0 48 48" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id={`nx-${id}`} x1="0%" y1="100%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="#2563EB" />
          <stop offset="100%" stopColor="#06B6D4" />
        </linearGradient>
      </defs>
      <path d="M4 36L20 24L4 12L4 20L12 24L4 28L4 36Z" fill="#2563EB" />
      <path d="M12 36L28 24L12 12L12 18L18 24L12 30L12 36Z" fill={`url(#nx-${id})`} />
      <path d="M20 36L44 24L20 12L20 18L32 24L20 30L20 36Z" fill="#06B6D4" />
    </svg>
  );
}

/** "What your ad spend *could turn into.*": the starred part in the brand gradient. */
function Stars({ text }: { text: string }) {
  return (
    <>
      {text.split("*").map((part, i) =>
        i % 2 ? (
          <span key={i} className={GRADIENT_TEXT}>
            {part}
          </span>
        ) : (
          <span key={i}>{part}</span>
        )
      )}
    </>
  );
}

function Frame({ tone = "blue", children }: { tone?: Tone; children: ReactNode }) {
  return (
    <div className="@container absolute inset-0 overflow-hidden" style={{ background: `${GLOWS[tone]}, #050a18` }}>
      {/* A faint grid, the texture of the site's dark sections. */}
      <div
        className="pointer-events-none absolute inset-0 opacity-[0.07]"
        style={{
          backgroundImage: "linear-gradient(rgba(255,255,255,0.6) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.6) 1px, transparent 1px)",
          backgroundSize: "8cqw 8cqw",
          maskImage: "radial-gradient(ellipse at 50% 40%, black 30%, transparent 75%)",
        }}
      />
      {children}
    </div>
  );
}

function Brand() {
  return (
    <div className="flex items-center gap-[1.6cqw]">
      <LibraryMark className="h-[5cqw] w-[5cqw]" />
      <span className="font-black tracking-tight text-white/85" style={{ fontSize: "3.4cqw" }}>
        NEXLI
      </span>
    </div>
  );
}

// ── Pieces (nexli.net components/library/ScenarioCards.tsx) ─────────────────

/** Wider sides than the other cards: the carousel's arrows sit half-way down each edge. */
const PAD = { padding: "7.5cqw 12cqw" };

function Bar({ pct, color, on, height }: { pct: number; color: string; on: boolean; height: string }) {
  const w = pct > 0 ? Math.max(pct, 2.5) : 0;
  return (
    <span className="block overflow-hidden rounded-full bg-white/[0.07]" style={{ height }}>
      <span
        className="block h-full rounded-full transition-[width] duration-700 ease-out motion-reduce:transition-none"
        style={{ width: on ? `${w}%` : "0%", background: `linear-gradient(90deg, ${color}55, ${color})`, boxShadow: `0 0 2.6cqw ${color}66` }}
      />
    </span>
  );
}

function Kicker({ color, children }: { color: string; children: ReactNode }) {
  return (
    <span className="flex items-center font-black uppercase" style={{ fontSize: "3.2cqw", letterSpacing: "0.16em", color, gap: "1.8cqw" }}>
      <span className="shrink-0 rounded-full" style={{ width: "2cqw", height: "2cqw", background: color, boxShadow: `0 0 2.4cqw ${color}` }} />
      {children}
    </span>
  );
}

function Title({ text, size = "7.6cqw" }: { text: string; size?: string }) {
  return (
    <span className="mt-[2.4cqw] block font-black text-white" style={{ fontSize: size, lineHeight: 1.05, letterSpacing: "-0.025em" }}>
      <Stars text={text} />
    </span>
  );
}

function Foot({ children }: { children?: ReactNode }) {
  return (
    <span className="flex items-center justify-between text-white/35" style={{ fontSize: "2.7cqw", gap: "3cqw" }}>
      <span>nexli.net</span>
      {children}
    </span>
  );
}

function Picker({ card, spend, setSpend }: { card: ScenarioData; spend: number; setSpend: (s: number) => void }) {
  return (
    <span className="block">
      <span className="block font-bold uppercase text-white/45" style={{ fontSize: "2.5cqw", letterSpacing: "0.14em" }}>
        Your ad spend a month
      </span>
      <span role="group" aria-label="Monthly ad spend" className="mt-[1.6cqw] flex rounded-full border border-white/15 bg-white/[0.06]" style={{ padding: "0.9cqw", gap: "0.9cqw" }}>
        {card.runs.map((r) => {
          const on = r.spend === spend;
          return (
            <button
              key={r.spend}
              type="button"
              aria-pressed={on}
              aria-label={`${usd(r.spend)} a month`}
              onClick={() => setSpend(r.spend)}
              className={`flex-1 rounded-full font-black tabular-nums transition-colors [-webkit-tap-highlight-color:transparent] focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-300 ${
                on ? "bg-white text-[#050a18] shadow-[0_0_3.2cqw_rgba(34,211,238,0.5)]" : "text-white/70 hover:bg-white/10 hover:text-white"
              }`}
              style={{ fontSize: "3.7cqw", height: "8.8cqw" }}
            >
              {short(r.spend)}
            </button>
          );
        })}
      </span>
    </span>
  );
}

// ── The cards ───────────────────────────────────────────────────────────────

interface ViewProps {
  card: ScenarioData;
  spend: number;
  setSpend: (s: number) => void;
  on: boolean;
}

function Cover({ card, spend, setSpend, on }: ViewProps) {
  const run = runAt(card, spend);
  const max = maxOf(card, "revenue");
  return (
    <Frame tone="blue">
      <div className="absolute inset-0 flex flex-col" style={PAD}>
        <Brand />
        <div className="flex flex-1 flex-col justify-center">
          <Kicker color="#22d3ee">Your numbers</Kicker>
          <Title text="What your ad spend *could turn into.*" />
          <span className="mt-[2.4cqw] block text-white/65" style={{ fontSize: "3.6cqw", lineHeight: 1.4 }}>
            One month of ads, three ways, with each new client a {usd(card.price)} tax planning engagement.
          </span>
          <span className="mt-[4.4cqw] block">
            <Picker card={card} spend={spend} setSpend={setSpend} />
          </span>
          <span className="mt-[4.6cqw] flex flex-col" style={{ gap: "3.2cqw" }}>
            {CASES.map((c) => {
              const o = run.cases[c.key];
              return (
                <span key={c.key} className="block">
                  <span className="flex items-baseline justify-between" style={{ gap: "3cqw" }}>
                    <span className="font-bold text-white/80" style={{ fontSize: "3.4cqw" }}>
                      {c.label}
                    </span>
                    <span className="font-black tabular-nums" style={{ fontSize: "4.6cqw", color: c.color }}>
                      <Count value={o.revenue} run={on} format={usd} />
                    </span>
                  </span>
                  <span className="mt-[1.3cqw] block">
                    <Bar pct={(o.revenue / max) * 100} color={c.color} on={on} height="2.4cqw" />
                  </span>
                </span>
              );
            })}
          </span>
        </div>
        <Foot>
          <span className="flex items-center font-semibold text-white/60" style={{ gap: "0.6cqw" }}>
            Swipe for each case
            <ChevronRight style={{ width: "3.4cqw", height: "3.4cqw" }} aria-hidden="true" />
          </span>
        </Foot>
      </div>
    </Frame>
  );
}

function Step({ label, sub, value, pct, color, on }: { label: string; sub: string; value: number; pct: number; color: string; on: boolean }) {
  return (
    <span className="flex items-center" style={{ gap: "2.6cqw" }}>
      <span className="shrink-0" style={{ width: "27cqw", lineHeight: 1.15 }}>
        <span className="block font-bold text-white/85" style={{ fontSize: "3.3cqw" }}>
          {label}
        </span>
        <span className="block text-white/45" style={{ fontSize: "2.6cqw", marginTop: "0.5cqw" }}>
          {sub}
        </span>
      </span>
      <span className="min-w-0 flex-1">
        <Bar pct={pct} color={color} on={on} height="4.2cqw" />
      </span>
      <span className="shrink-0 text-right font-black tabular-nums text-white" style={{ width: "9.5cqw", fontSize: "4.8cqw" }}>
        <Count value={value} run={on} format={whole} />
      </span>
    </span>
  );
}

function Case({ card, which, spend, setSpend, on }: ViewProps & { which: ScenarioCase }) {
  const c = caseOf(which);
  const o = runAt(card, spend).cases[which];
  const rate = card.inputs[which];
  const maxCalls = maxOf(card, "calls");
  // A month this case signs no one at this budget: point at the budget where it does.
  const next = o.clients > 0 ? undefined : card.runs.find((r) => r.spend > spend && r.cases[which].clients > 0);
  return (
    <Frame tone={c.tone}>
      <div className="absolute inset-0 flex flex-col" style={PAD}>
        <Brand />
        <div className="flex flex-1 flex-col justify-center">
          <span className="flex items-center justify-between" style={{ gap: "2cqw" }}>
            <Kicker color={c.color}>{c.label}</Kicker>
            <span
              className="shrink-0 rounded-full border border-white/15 bg-white/[0.05] font-bold uppercase text-white/70"
              style={{ fontSize: "2.3cqw", letterSpacing: "0.1em", padding: "0.9cqw 2.2cqw" }}
            >
              {which === "worst" ? "While testing" : "Once dialed in"}
            </span>
          </span>
          <span className="mt-[3.4cqw] block">
            <Picker card={card} spend={spend} setSpend={setSpend} />
          </span>
          <span
            className="mt-[5cqw] block font-black tabular-nums"
            style={{
              fontSize: "14.5cqw",
              lineHeight: 0.95,
              letterSpacing: "-0.04em",
              backgroundImage: c.hero,
              WebkitBackgroundClip: "text",
              backgroundClip: "text",
              color: "transparent",
              filter: `drop-shadow(0 0 4cqw ${c.color}40)`,
            }}
          >
            <Count value={o.revenue} run={on} format={usd} />
          </span>
          <span className="mt-[1.8cqw] block text-white/65" style={{ fontSize: "3.5cqw" }}>
            in new planning fees, from {usd(spend)} of ads
          </span>
          {o.clients > 0 ? (
            <span
              className="mt-[3.2cqw] inline-flex items-center self-start rounded-full border"
              style={{ gap: "1.6cqw", padding: "1.3cqw 3.2cqw", fontSize: "3.3cqw", borderColor: `${c.color}55`, background: `${c.color}14` }}
            >
              <span className="font-black tabular-nums" style={{ color: c.color }}>
                {times(o.roas)}
              </span>
              <span className="text-white/75">return on ad spend</span>
            </span>
          ) : (
            <span
              className="mt-[3.2cqw] flex items-center justify-between rounded-[2.6cqw] border"
              style={{ gap: "2.6cqw", padding: "2.2cqw 2.8cqw", borderColor: `${c.color}44`, background: `${c.color}12` }}
            >
              <span className="text-white/80" style={{ fontSize: "3cqw", lineHeight: 1.35 }}>
                At {short(spend)}, too few calls for a {rate.close}% close to sign a client.
              </span>
              {next && (
                <button
                  type="button"
                  onClick={() => setSpend(next.spend)}
                  className="inline-flex shrink-0 items-center rounded-full font-black text-[#050a18] focus-visible:outline focus-visible:outline-2 focus-visible:outline-white"
                  style={{ gap: "1cqw", padding: "1.6cqw 2.8cqw", fontSize: "3.1cqw", background: c.color }}
                >
                  See {short(next.spend)}
                  <ArrowRight style={{ width: "3.2cqw", height: "3.2cqw" }} aria-hidden="true" />
                </button>
              )}
            </span>
          )}
          <span className="mt-[5cqw] flex flex-col" style={{ gap: "2.8cqw" }}>
            <Step label="Booked calls" sub={`${usd(rate.cpbc)} a call`} value={o.calls} pct={(o.calls / maxCalls) * 100} color={c.color} on={on} />
            <Step label="Calls that happen" sub={`${rate.show}% show up`} value={o.held} pct={(o.held / maxCalls) * 100} color={c.color} on={on} />
            <Step label="New clients" sub={`${rate.close}% sign`} value={o.clients} pct={(o.clients / maxCalls) * 100} color={c.color} on={on} />
          </span>
        </div>
        <Foot>
          <span>ROAS calculator benchmarks · not a forecast</span>
        </Foot>
      </div>
    </Frame>
  );
}

/** The ramp's bars, months 1 to 6, as a share of the chart. An illustration: no numbers are drawn. */
const RAMP = [20, 28, 40, 62, 80, 96];

function Ramp({ card, on }: ViewProps) {
  const amber = "#fbbf24";
  const green = "#34d399";
  const testing = Math.round(card.testingDays / 30);
  const split = (testing / RAMP.length) * 100;
  return (
    <Frame tone="green">
      <div className="absolute inset-0 flex flex-col" style={PAD}>
        <Brand />
        <div className="flex flex-1 flex-col justify-center">
          <Kicker color={amber}>The first {card.testingDays} days</Kicker>
          <Title text="Ads work like *your first property deal.*" size="7cqw" />
          <span className="mt-[2.6cqw] block text-white/65" style={{ fontSize: "3.3cqw", lineHeight: 1.4 }}>
            You invest in it, build it up, then sell. With ads, the first {card.testingDays} days are the build: testing the angles and messaging that work for your firm.
          </span>
          <span className="mt-[4.4cqw] block" aria-hidden="true">
            <span className="relative block" style={{ height: "33cqw" }}>
              <span className="absolute inset-y-0 left-0 rounded-l-[2.4cqw] border border-dashed" style={{ width: `${split}%`, borderColor: `${amber}66`, background: `${amber}10` }} />
              <span className="absolute inset-y-0 right-0 rounded-r-[2.4cqw] border border-l-0" style={{ width: `${100 - split}%`, borderColor: `${green}55`, background: `${green}12` }} />
              <span className="absolute left-[2.4cqw] top-[1.8cqw] leading-tight">
                <span className="block font-black uppercase" style={{ fontSize: "2.6cqw", letterSpacing: "0.12em", color: amber }}>
                  Testing
                </span>
                <span className="block text-white/50" style={{ fontSize: "2.4cqw" }}>
                  Months 1–{testing}
                </span>
              </span>
              <span className="absolute top-[1.8cqw] leading-tight" style={{ left: `calc(${split}% + 2.4cqw)` }}>
                <span className="block font-black uppercase" style={{ fontSize: "2.6cqw", letterSpacing: "0.12em", color: green }}>
                  Dialed in
                </span>
                <span className="block text-white/50" style={{ fontSize: "2.4cqw" }}>
                  Month {testing + 1} on
                </span>
              </span>
              <span className="absolute inset-x-0 bottom-0 flex items-end" style={{ top: "10cqw", padding: "0 2.4cqw", gap: "2.6cqw" }}>
                {RAMP.map((h, i) => {
                  const dialed = i >= testing;
                  const color = dialed ? green : amber;
                  return (
                    <span
                      key={i}
                      className="flex-1 rounded-t-[1.4cqw] transition-[height] duration-700 ease-out motion-reduce:transition-none"
                      style={{
                        height: on ? `${h}%` : "4%",
                        transitionDelay: on ? `${i * 90}ms` : "0ms",
                        background: dialed ? `linear-gradient(180deg, #22d3ee, ${green})` : `linear-gradient(180deg, ${amber}, ${amber}66)`,
                        boxShadow: dialed ? `0 0 3cqw ${color}55` : "none",
                      }}
                    />
                  );
                })}
              </span>
            </span>
            <span className="mt-[1.4cqw] flex" style={{ padding: "0 2.4cqw", gap: "2.6cqw" }}>
              {RAMP.map((_, i) => (
                <span key={i} className="flex-1 text-center tabular-nums text-white/45" style={{ fontSize: "2.5cqw" }}>
                  {i + 1}
                </span>
              ))}
            </span>
          </span>
          <span className="mt-[3.4cqw] block text-white/70" style={{ fontSize: "3.1cqw", lineHeight: 1.4 }}>
            It’s different for every business and every ad account. Once the messaging is dialed in, that’s when the better scenarios come into reach.
          </span>
        </div>
        <Foot>
          <span>An illustration · not a forecast</span>
        </Foot>
      </div>
    </Frame>
  );
}

function Compare({ card, spend, setSpend }: ViewProps) {
  const months = Math.floor(card.price / spend);
  return (
    <Frame tone="blue">
      <div className="absolute inset-0 flex flex-col" style={PAD}>
        <Brand />
        <div className="flex flex-1 flex-col justify-center">
          <Kicker color="#22d3ee">Same math, bigger budget</Kicker>
          <Title text="More ad spend, *more clients.*" size="7cqw" />
          <span className="mt-[1.8cqw] block text-white/55" style={{ fontSize: "3cqw", lineHeight: 1.35 }}>
            New clients from one month of ads, and their fees.
          </span>
          <span className="mt-[3.4cqw] grid" style={{ gridTemplateColumns: `22cqw repeat(${card.runs.length}, minmax(0, 1fr))` }}>
            <span />
            {card.runs.map((r) => {
              const on = r.spend === spend;
              return (
                <button
                  key={r.spend}
                  type="button"
                  aria-pressed={on}
                  aria-label={`${usd(r.spend)} a month`}
                  onClick={() => setSpend(r.spend)}
                  className={`rounded-t-[2.6cqw] font-black tabular-nums transition-colors [-webkit-tap-highlight-color:transparent] focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-300 ${
                    on ? "bg-white/[0.1] text-white" : "text-white/45 hover:text-white/80"
                  }`}
                  style={{ fontSize: "3.8cqw", padding: "2cqw 0 1.6cqw", lineHeight: 1.1 }}
                >
                  {short(r.spend)}
                </button>
              );
            })}
            {CASES.map((c, ci) => (
              <Fragment key={c.key}>
                <span className="flex items-center border-t border-white/10" style={{ gap: "1.6cqw" }}>
                  <span className="shrink-0 rounded-full" style={{ width: "1.8cqw", height: "1.8cqw", background: c.color }} />
                  <span className="font-bold text-white/80" style={{ fontSize: "3.1cqw", lineHeight: 1.15 }}>
                    {c.label}
                  </span>
                </span>
                {card.runs.map((r) => {
                  const on = r.spend === spend;
                  const o = r.cases[c.key];
                  return (
                    <span
                      key={r.spend}
                      className={`flex flex-col items-center justify-center border-t border-white/10 transition-colors ${on ? "bg-white/[0.1]" : ""} ${on && ci === CASES.length - 1 ? "rounded-b-[2.6cqw]" : ""}`}
                      style={{ padding: "2cqw 0" }}
                    >
                      <span className="font-black tabular-nums" style={{ fontSize: "5.4cqw", lineHeight: 1, color: o.clients ? c.color : "rgba(255,255,255,0.35)" }}>
                        {o.clients}
                      </span>
                      <span className="tabular-nums text-white/55" style={{ fontSize: "2.6cqw", marginTop: "0.8cqw" }}>
                        {short(o.revenue)}
                      </span>
                    </span>
                  );
                })}
              </Fragment>
            ))}
          </span>
          {months >= 1 && (
            <span className="mt-[3.6cqw] block rounded-[2.6cqw] border border-white/10 bg-white/[0.04] text-white/80" style={{ padding: "2.2cqw 3cqw", fontSize: "3.2cqw", lineHeight: 1.35 }}>
              <Stars text={`One ${usd(card.price)} client pays for *${months} month${months === 1 ? "" : "s"}* of ads at ${short(spend)} a month.`} />
            </span>
          )}
        </div>
        <Foot>
          <span>ROAS calculator benchmarks · not a forecast</span>
        </Foot>
      </div>
    </Frame>
  );
}

function Assumptions({ card }: ViewProps) {
  const cols = ["Per call", "Show up", "Sign"];
  return (
    <Frame tone="green">
      <div className="absolute inset-0 flex flex-col" style={PAD}>
        <Brand />
        <div className="flex flex-1 flex-col justify-center">
          <Kicker color="#34d399">The assumptions</Kicker>
          <Title text="Run it with *your own numbers.*" size="7cqw" />
          <span className="mt-[3cqw] block text-white/65" style={{ fontSize: "3.3cqw", lineHeight: 1.4 }}>
            The ROAS calculator’s benchmarks. Change any of them, and your fee, in the calculator.
          </span>
          <span className="mt-[3.6cqw] grid rounded-[2.6cqw] border border-white/10 bg-white/[0.04]" style={{ gridTemplateColumns: "25cqw repeat(3, minmax(0, 1fr))", padding: "0.8cqw 2.4cqw" }}>
            <span />
            {cols.map((h) => (
              <span key={h} className="text-center font-bold uppercase text-white/45" style={{ fontSize: "2.3cqw", letterSpacing: "0.08em", padding: "1.8cqw 0", lineHeight: 1.2 }}>
                {h}
              </span>
            ))}
            {CASES.map((c) => {
              const r = card.inputs[c.key];
              return (
                <Fragment key={c.key}>
                  <span className="flex items-center border-t border-white/10" style={{ gap: "1.6cqw", padding: "2.2cqw 0" }}>
                    <span className="shrink-0 rounded-full" style={{ width: "1.8cqw", height: "1.8cqw", background: c.color }} />
                    <span className="font-bold text-white/80" style={{ fontSize: "3.1cqw" }}>
                      {c.label}
                    </span>
                  </span>
                  {[usd(r.cpbc), `${r.show}%`, `${r.close}%`].map((v, i) => (
                    <span key={i} className="flex items-center justify-center border-t border-white/10 font-black tabular-nums text-white" style={{ fontSize: "3.9cqw" }}>
                      {v}
                    </span>
                  ))}
                </Fragment>
              );
            })}
          </span>
          <span className="mt-[3.4cqw] flex flex-col text-white/60" style={{ gap: "1.2cqw", fontSize: "3cqw", lineHeight: 1.35 }}>
            <span>Each new client: a {usd(card.price)} planning engagement.</span>
            <span>Ad spend only, not our fee. Benchmarks, not a forecast.</span>
          </span>
        </div>
        <Foot>
          <span className="flex items-center font-semibold text-emerald-300/80" style={{ gap: "0.6cqw" }}>
            Run your own numbers below
            <ArrowDown style={{ width: "3.2cqw", height: "3.2cqw" }} aria-hidden="true" />
          </span>
        </Foot>
      </div>
    </Frame>
  );
}

function Card({ view }: { view: ScenarioView }) {
  const card = SCENARIOS;
  const [spend, setSpend] = useBudget(card.start);
  const { ref, on } = useOnScreen();
  const props: ViewProps = { card, spend, setSpend, on };
  return (
    <div ref={ref} className="absolute inset-0">
      {view === "cover" ? (
        <Cover {...props} />
      ) : view === "ramp" ? (
        <Ramp {...props} />
      ) : view === "compare" ? (
        <Compare {...props} />
      ) : view === "assumptions" ? (
        <Assumptions {...props} />
      ) : (
        <Case {...props} which={view} />
      )}
    </div>
  );
}

// ── The post (nexli.net components/library/PostCard.tsx) ────────────────────

function Caption({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  const paras = text.split("\n\n");
  return (
    <div className="text-[14px] leading-[1.5] text-white/90">
      {open ? (
        paras.map((para, i) => (
          <span key={i} className={`block whitespace-pre-line ${i ? "mt-2.5" : ""}`}>
            {i === 0 && <span className="mr-1.5 font-bold text-white">NEXLI</span>}
            {para}
          </span>
        ))
      ) : (
        <span className="block">
          <span className="mr-1.5 font-bold text-white">NEXLI</span>
          {paras[0].length > 140 ? `${paras[0].slice(0, 140).replace(/\s+\S*$/, "")}…` : paras[0]}{" "}
          <button type="button" onClick={() => setOpen(true)} className="font-medium text-white/50 hover:text-white/80">
            more
          </button>
        </span>
      )}
    </div>
  );
}

export function ScenarioPost() {
  const track = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);
  const [swiped, setSwiped] = useState(false);
  const count = SCENARIO_VIEWS.length;
  const go = (i: number) => {
    const el = track.current;
    if (!el) return;
    el.scrollTo({ left: i * el.clientWidth, behavior: "smooth" });
  };
  return (
    <article className="mx-auto w-full max-w-[470px] overflow-hidden rounded-xl border border-white/10 bg-white/[0.015] pb-3">
      <style>{`
        @keyframes sc-swipe-nudge { 0%, 100% { transform: translateX(0); } 50% { transform: translateX(5px); } }
        .sc-swipe-nudge { animation: sc-swipe-nudge 1.4s ease-in-out infinite; }
        @media (prefers-reduced-motion: reduce) { .sc-swipe-nudge { animation: none; } }
      `}</style>

      {/* Header */}
      <div className="flex items-center gap-3 px-3 py-2.5">
        <span className="relative inline-flex shrink-0 rounded-full p-[2px]" style={{ background: "linear-gradient(135deg, #2563eb, #06b6d4)", width: 36, height: 36 }}>
          <span className="flex h-full w-full items-center justify-center overflow-hidden rounded-full border-2 border-[#050a18] bg-[#0b1220]">
            <LibraryMark className="h-[62%] w-[62%]" />
          </span>
        </span>
        <div className="min-w-0 flex-1 leading-tight">
          <div className="flex items-center gap-1.5">
            <span className="truncate text-[14px] font-bold text-white">NEXLI</span>
            <span className="text-white/35">·</span>
            <span className="truncate text-[13px] font-semibold text-cyan-300/90">The numbers</span>
          </div>
          <span className="block truncate text-[12px] text-white/45">{count} slides</span>
        </div>
      </div>

      {/* The carousel */}
      <div className="relative mx-auto w-full overflow-hidden bg-black" style={{ aspectRatio: "4 / 5" }}>
        <div className="group absolute inset-0">
          <div
            ref={track}
            onScroll={(e) => {
              const el = e.currentTarget;
              const i = Math.round(el.scrollLeft / Math.max(1, el.clientWidth));
              if (i !== index) {
                setIndex(i);
                if (i > 0) setSwiped(true);
              }
            }}
            className="flex h-full w-full snap-x snap-mandatory overflow-x-auto overscroll-x-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          >
            {SCENARIO_VIEWS.map((view, i) => (
              <div key={view} className="relative h-full w-full shrink-0 snap-center snap-always" aria-roledescription="slide" aria-label={`${i + 1} of ${count}`}>
                <Card view={view} />
              </div>
            ))}
          </div>
          <span className="pointer-events-none absolute right-3 top-3 z-30 rounded-full bg-black/60 px-2.5 py-1 text-[12px] font-semibold tabular-nums text-white">
            {index + 1}/{count}
          </span>
          {index > 0 && (
            <button
              type="button"
              onClick={() => go(index - 1)}
              aria-label="Previous slide"
              className="absolute left-1 top-1/2 z-30 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full [-webkit-tap-highlight-color:transparent] focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-300"
            >
              <span className="flex h-9 w-9 items-center justify-center rounded-full bg-white/90 text-[#0b1220] shadow-lg shadow-black/40">
                <ChevronLeft className="h-5 w-5" strokeWidth={2.75} aria-hidden="true" />
              </span>
            </button>
          )}
          {index < count - 1 && (
            <button
              type="button"
              onClick={() => go(index + 1)}
              aria-label="Next slide"
              className="absolute right-1 top-1/2 z-30 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full [-webkit-tap-highlight-color:transparent] focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-300"
            >
              <span className={`flex h-9 w-9 items-center justify-center rounded-full bg-white/90 text-[#0b1220] shadow-lg shadow-black/40 ${swiped ? "" : "sc-swipe-nudge"}`}>
                <ChevronRight className="h-5 w-5" strokeWidth={2.75} aria-hidden="true" />
              </span>
            </button>
          )}
        </div>
      </div>

      {/* The link bar */}
      <a
        href={ROAS_CALCULATOR_URL}
        target="_blank"
        rel="noopener"
        className="flex items-center justify-between gap-3 border-b border-white/10 bg-gradient-to-r from-[#2563eb]/25 to-[#06b6d4]/15 px-3 py-2.5 text-[14px] font-bold text-white transition-colors hover:from-[#2563eb]/40 hover:to-[#06b6d4]/25"
      >
        Run your own numbers
        <ExternalLink className="h-4 w-4 shrink-0 text-cyan-300" aria-hidden="true" />
      </a>

      {/* Where you are in the carousel */}
      <div className="flex justify-center gap-1 pt-3" aria-hidden="true">
        {SCENARIO_VIEWS.map((v, i) => (
          <span key={v} className={`h-1.5 w-1.5 rounded-full ${i === index ? "bg-[#22d3ee]" : "bg-white/25"}`} />
        ))}
      </div>

      {/* Caption */}
      <div className="space-y-1.5 px-3 pt-2">
        <Caption text={SCENARIO_CAPTION} />
        <span className="block text-[13px] text-white/50">
          Answers: <span className="text-white/70">“What could my ad budget turn into?”</span>
        </span>
      </div>
    </article>
  );
}
