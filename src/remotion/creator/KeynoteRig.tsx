import React, { useMemo } from "react";
import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import type { CaptionWord, EditProps } from "../types";
import { TitleBanner } from "../components/Overlays";
import { MediaLayer } from "../components/MediaLayer";
import type { BarsSlide, FlowSlide, KeynotePlan, KeynoteSlide, StatSlide, TrendSlide } from "./plan";
import { compact } from "./plan";
import { CreatorPlate, type PlateShot } from "./CreatorPlate";
import { CreatorGlyph } from "./icons";
import { CAPTION_Y, clamp, easeOut, INTER, NEXLI, ramp, shownWords, SfxTrack, TIGHT, useT, type SfxCue } from "./shared";

/**
 * The new way, "Keynote" (Dec 4 2026): the presenter stays clean — plain
 * white captions in sentence case (the word being said in the Nexli blue
 * gradient, as Marcel asked), one angle with hard punch-ins on the words
 * that matter — and the numbers and ideas worth seeing cut away to bright
 * full-screen slides: a white sheet tilted in 3D that drifts while it's up,
 * huge type, charts that build as she says each figure. A black label pill
 * closes it over the presenter. The Instagram-style title sits on top when
 * the edit has one (the slides' content moves down to make room).
 */

const PUNCH = 1.16;

export const KeynoteRig: React.FC<EditProps> = ({ videoUrl, words, overlays, durationS, creator, media, cut, fit }) => {
  const plan: KeynotePlan = useMemo(() => (creator?.style === "keynote" ? creator.keynote : { punches: [], slides: [] }), [creator]);
  const shots: PlateShot[] = useMemo(() => {
    const out: PlateShot[] = [{ at: 0, scale: 1, push: 0.03 }];
    for (const p of [...plan.punches].sort((a, b) => a.start - b.start)) {
      out.push({ at: p.start, scale: PUNCH });
      out.push({ at: p.end, scale: 1, push: 0.025 });
    }
    return out;
  }, [plan.punches]);
  const shown = useMemo(() => shownWords(words), [words]);
  const chunks = useMemo(() => plainChunks(words, shown), [words, shown]);
  const titled = Boolean(overlays.title);
  const sfx = useMemo(() => keynoteSfx(plan), [plan]);
  return (
    <AbsoluteFill style={{ backgroundColor: "#000" }}>
      <CreatorPlate src={videoUrl} shots={shots} durationS={durationS} grade="contrast(1.04) saturate(1.03)" cut={cut} fit={fit} />
      {media && <MediaLayer media={media} plateSrc={videoUrl} vertical />}
      {overlays.captions !== false && <PlainCaptions chunks={chunks} plan={plan} />}
      {plan.slides.map((s, i) => (
        <Slide key={i} slide={s} titled={titled} />
      ))}
      {plan.pill && <ClosingPill text={plan.pill.text} at={plan.pill.at} />}
      {overlays.title && <TitleBanner title={overlays.title} vertical at={overlays.layout?.title} scale={overlays.sizes?.title} />}
      <SfxTrack cues={sfx} />
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------- plain captions

interface Chunk {
  words: { text: string; start: number; end: number }[];
  start: number;
  end: number;
}

/** Phrases end at punctuation or a pause; a long phrase splits into even pieces of up to four words. */
export function plainChunks(words: CaptionWord[], shown: string[]): Chunk[] {
  const phrases: number[][] = [];
  let cur: number[] = [];
  words.forEach((w, i) => {
    const prev = words[i - 1];
    if (cur.length && prev && w.start - prev.end > 0.35) {
      phrases.push(cur);
      cur = [];
    }
    cur.push(i);
    if (/[.,?!;:]$/.test(shown[i] ?? "")) {
      phrases.push(cur);
      cur = [];
    }
  });
  if (cur.length) phrases.push(cur);
  const pieces: number[][] = [];
  for (const ph of phrases) {
    const n = Math.ceil(ph.length / 4);
    const size = Math.ceil(ph.length / n);
    for (let i = 0; i < ph.length; i += size) pieces.push(ph.slice(i, i + size));
  }
  return pieces.map((idx, k) => {
    const next = pieces[k + 1];
    const lastEnd = words[idx[idx.length - 1]].end;
    const end = next && words[next[0]].start - lastEnd < 0.6 ? words[next[0]].start : lastEnd + 0.3;
    return { words: idx.map((i) => ({ text: shown[i], start: words[i].start, end: words[i].end })), start: words[idx[0]].start, end };
  });
}

const ACTIVE_WORD: React.CSSProperties = {
  backgroundImage: NEXLI.gradient,
  WebkitBackgroundClip: "text",
  backgroundClip: "text",
  color: "transparent",
  textShadow: "none",
  filter: "drop-shadow(0 3px 12px rgba(0,0,0,0.55))",
};

const PlainCaptions: React.FC<{ chunks: Chunk[]; plan: KeynotePlan }> = ({ chunks, plan }) => {
  const t = useT();
  if (plan.slides.some((s) => t >= s.start && t < s.end) || (plan.pill && t >= plan.pill.at)) return null;
  const c = chunks.find((k) => t >= k.start - 0.03 && t < k.end);
  if (!c) return null;
  return (
    <AbsoluteFill style={{ pointerEvents: "none" }}>
      <div
        style={{
          position: "absolute",
          left: 80,
          right: 80,
          top: CAPTION_Y,
          transform: "translateY(-50%)",
          textAlign: "center",
          fontFamily: INTER,
          fontWeight: 600,
          fontSize: 62,
          lineHeight: 1.15,
          letterSpacing: "-0.015em",
          color: "#fff",
          textShadow: "0 2px 14px rgba(0,0,0,0.55), 0 0 2px rgba(0,0,0,0.4)",
          opacity: ramp(t, c.start - 0.03, c.start + 0.05),
        }}
      >
        {c.words.map((w, i) => {
          // The word being said lights up in the Nexli gradient, like the rulebook captions.
          const active = t >= w.start && t < w.end + 0.08;
          return (
            <React.Fragment key={i}>
              {i > 0 && " "}
              <span style={active ? ACTIVE_WORD : undefined}>{w.text}</span>
            </React.Fragment>
          );
        })}
      </div>
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------- slides

const INK = "#0B0B12";
const SUB = "#4B4F5C";

/** Content moves down this far under an Instagram-style title. */
const TITLE_ROOM = 120;

const Slide: React.FC<{ slide: KeynoteSlide; titled: boolean }> = ({ slide, titled }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = frame / fps;
  if (t < slide.start || t >= slide.end) return null;
  const s = spring({ frame: frame - Math.round(slide.start * fps), fps, config: { damping: 18, stiffness: 120, mass: 0.8 } });
  const life = (t - slide.start) / Math.max(0.1, slide.end - slide.start);
  const blur = (1 - Math.min(1, s * 1.1)) * 22;
  return (
    <AbsoluteFill style={{ background: "linear-gradient(160deg, #E9E8F0 0%, #F7F7FA 45%, #E4E3EC 100%)", overflow: "hidden" }}>
      <div
        style={{
          position: "absolute",
          left: -110,
          top: 140,
          width: 1300,
          height: 1560,
          transform: `perspective(2600px) translateY(${(1 - s) * 90}px) rotateX(${7 - 2 * life}deg) rotateY(${-12 + 3 * s + life * 2}deg) rotateZ(${-9 + 5.5 * s - life * 1.2}deg) scale(${1.22 - 0.22 * s + life * 0.035})`,
          transformOrigin: "45% 40%",
          background: "linear-gradient(180deg, #FFFFFF, #FBFBFD)",
          boxShadow: "0 50px 140px rgba(48,36,92,0.22), 0 6px 20px rgba(48,36,92,0.08)",
          borderRadius: 18,
          filter: blur > 0.3 ? `blur(${blur.toFixed(2)}px)` : undefined,
        }}
      >
        <div style={{ position: "absolute", inset: 0, transform: titled ? `translateY(${TITLE_ROOM}px)` : undefined }}>
          {slide.kind === "stat" && <Stat slide={slide} />}
          {slide.kind === "bars" && <Bars slide={slide} titled={titled} />}
          {slide.kind === "trend" && <Trend slide={slide} />}
          {slide.kind === "flow" && <Flow slide={slide} />}
        </div>
      </div>
    </AbsoluteFill>
  );
};

const Label: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div style={{ position: "absolute", left: 200, top: 250, right: 120, fontFamily: INTER, fontWeight: 600, fontSize: 54, color: SUB, letterSpacing: "-0.01em" }}>{children}</div>
);

/** Huge type, shrunk to fit the sheet's width. */
const Huge: React.FC<{ text: string; suffix?: string; max?: number }> = ({ text, suffix, max = 240 }) => {
  // The sheet is tilted toward the right edge, so this leaves room for the perspective.
  const room = 860 - (suffix ? suffix.length * 0.5 * max * 0.34 : 0);
  const size = Math.round(Math.min(max, room / Math.max(1, text.length * 0.72)));
  return (
    <div style={{ position: "absolute", left: 186, top: 310, display: "flex", alignItems: "baseline", fontFamily: TIGHT, fontWeight: 800, color: INK, letterSpacing: "-0.065em", lineHeight: 1, whiteSpace: "nowrap" }}>
      <span style={{ fontSize: size, fontVariantNumeric: "tabular-nums" }}>{text}</span>
      {suffix && <span style={{ fontSize: Math.round(size * 0.34), color: NEXLI.blue, letterSpacing: "-0.03em", marginLeft: 8 }}>{suffix}</span>}
    </div>
  );
};

const Stat: React.FC<{ slide: StatSlide }> = ({ slide }) => {
  const t = useT();
  const line = ramp(t, slide.start + 0.4, slide.start + 1.1);
  return (
    <>
      <Label>{slide.label}</Label>
      <Huge text={slide.value} suffix={slide.suffix} />
      {slide.sub && <div style={{ position: "absolute", left: 200, top: 560, fontFamily: TIGHT, fontWeight: 800, fontSize: 86, color: NEXLI.blue, letterSpacing: "-0.03em" }}>{slide.sub}</div>}
      <div style={{ position: "absolute", left: 200, top: slide.sub ? 690 : 590, width: 760 * line, height: 14, borderRadius: 14, background: NEXLI.gradient }} />
    </>
  );
};

const Bars: React.FC<{ slide: BarsSlide; titled: boolean }> = ({ slide, titled }) => {
  const t = useT();
  const bars = slide.bars.slice(0, 4);
  if (!bars.length) return null;
  const max = Math.max(...bars.map((b) => b.value), 1);
  const barMax = titled ? 360 : 440;
  // The headline counts to the newest bar as she says it.
  let index = 0;
  for (let i = 0; i < bars.length; i++) if (t >= bars[i].at - 0.08) index = i;
  const from = index > 0 ? bars[index - 1].value : bars[index].value;
  const p = index > 0 ? easeOut(interpolate(t, [bars[index].at - 0.08, bars[index].at + 0.55], [0, 1], clamp)) : 1;
  const headline = compact(from + (bars[index].value - from) * p, slide.money);
  // The suffix comes with the last bar said while the slide is up (later ones stay outlines).
  const said = Math.max(1, bars.filter((b) => b.at <= slide.end).length);
  const showSuffix = index === said - 1 && p >= 0.99;
  const width = bars.length >= 4 ? 180 : 240;
  return (
    <>
      <Label>{slide.label}</Label>
      <Huge text={headline} suffix={showSuffix ? slide.suffix : undefined} />
      <div style={{ position: "absolute", left: 200, top: 600, width: 900, height: 560, display: "flex", alignItems: "flex-end", gap: bars.length >= 4 ? 40 : 70 }}>
        {bars.map((b, i) => {
          const g = t >= b.at - 0.08 ? ramp(t, b.at - 0.08, b.at + 0.5) : 0;
          const h = Math.max(14, (b.value / max) * barMax) * g;
          return (
            <div key={i} style={{ width, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "flex-end", height: 560 }}>
              {g > 0 && <div style={{ fontFamily: TIGHT, fontWeight: 800, fontSize: 52, color: INK, letterSpacing: "-0.03em", marginBottom: 14, opacity: g, whiteSpace: "nowrap" }}>{b.label}</div>}
              {g > 0 ? (
                <div style={{ width, height: h, borderRadius: 26, background: "linear-gradient(180deg, #3B82F6, #06B6D4)", boxShadow: "0 18px 40px rgba(37,99,235,0.25)" }} />
              ) : slide.ghosts ? (
                <div style={{ width, height: Math.max(60, (b.value / max) * barMax * 0.8), borderRadius: 26, border: "4px dashed #D4D4DE" }} />
              ) : null}
            </div>
          );
        })}
      </div>
    </>
  );
};

const TREND: Record<TrendSlide["direction"], string> = {
  flat: "M0 210 C 60 200, 110 222, 170 206 S 290 196, 350 214 S 470 224, 530 204 S 650 198, 710 212 S 830 218, 900 208",
  up: "M0 330 C 80 320, 140 300, 220 290 S 360 270, 430 230 S 560 190, 630 150 S 780 80, 900 40",
  down: "M0 60 C 80 70, 140 100, 220 110 S 360 150, 430 190 S 560 240, 630 270 S 780 320, 900 350",
};
const TREND_END: Record<TrendSlide["direction"], number> = { flat: 208, up: 40, down: 350 };

const Trend: React.FC<{ slide: TrendSlide }> = ({ slide }) => {
  const t = useT();
  const draw = ramp(t, slide.start + 0.25, slide.start + Math.min(2, (slide.end - slide.start) * 0.6));
  const tagAt = slide.tagAt ?? slide.start + 1.4;
  const tag = slide.tag ? ramp(t, tagAt, tagAt + 0.25) : 0;
  const id = `trend-${Math.round(slide.start * 100)}`;
  return (
    <>
      <Label>{slide.label}</Label>
      <Huge text={slide.word} max={260} />
      <svg style={{ position: "absolute", left: 200, top: 700 }} width="920" height="420" viewBox="0 0 920 420">
        <defs>
          <linearGradient id={`${id}-fill`} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor={NEXLI.blue} stopOpacity="0.18" />
            <stop offset="1" stopColor={NEXLI.blue} stopOpacity="0" />
          </linearGradient>
          <clipPath id={`${id}-clip`}>
            <rect x="0" y="0" width={920 * draw} height="420" />
          </clipPath>
        </defs>
        {[60, 160, 260, 360].map((y) => (
          <line key={y} x1="0" x2="920" y1={y} y2={y} stroke="#E6E6EE" strokeWidth="2" />
        ))}
        <g clipPath={`url(#${id}-clip)`}>
          <path d={`${TREND[slide.direction]} L 900 420 L 0 420 Z`} fill={`url(#${id}-fill)`} />
          <path d={TREND[slide.direction]} fill="none" stroke={NEXLI.blue} strokeWidth="9" strokeLinecap="round" />
        </g>
        {draw > 0.98 && <circle cx="900" cy={TREND_END[slide.direction]} r={13 + Math.sin(t * 8) * 3} fill={NEXLI.blue} />}
      </svg>
      {slide.tag && (
        <div
          style={{
            position: "absolute",
            left: 520,
            top: 1110,
            padding: "16px 30px",
            borderRadius: 99,
            background: INK,
            color: "#fff",
            fontFamily: TIGHT,
            fontWeight: 700,
            fontSize: 44,
            letterSpacing: "-0.02em",
            opacity: tag,
            transform: `scale(${0.8 + 0.2 * tag})`,
            whiteSpace: "nowrap",
          }}
        >
          {slide.tag}
        </div>
      )}
    </>
  );
};

const Node: React.FC<{ at: number; top: number; text: string; icon: FlowSlide["nodes"][number]["icon"]; done: number }> = ({ at, top, text, icon, done }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const s = spring({ frame: frame - Math.round(at * fps), fps, config: { damping: 13, stiffness: 170, mass: 0.7 } });
  if (frame < Math.round(at * fps)) return null;
  return (
    <div
      style={{
        position: "absolute",
        left: 200,
        top,
        width: 860,
        height: 190,
        borderRadius: 40,
        background: "#fff",
        boxShadow: "0 24px 60px rgba(48,36,92,0.16), 0 0 0 2px #EEEEF4",
        display: "flex",
        alignItems: "center",
        gap: 34,
        padding: "0 40px",
        transform: `scale(${0.8 + 0.2 * s})`,
        opacity: Math.min(1, s * 1.5),
      }}
    >
      <div style={{ width: 118, height: 118, borderRadius: 30, background: NEXLI.gradient, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
        <CreatorGlyph icon={icon} size={58} />
      </div>
      <div style={{ fontFamily: TIGHT, fontWeight: 800, fontSize: text.length > 14 ? 60 : 76, color: INK, letterSpacing: "-0.04em", flex: 1, whiteSpace: "nowrap" }}>{text}</div>
      {done > 0 && (
        <div style={{ width: 84, height: 84, borderRadius: 84, background: "#22C55E", display: "flex", alignItems: "center", justifyContent: "center", transform: `scale(${done})`, flexShrink: 0 }}>
          <CreatorGlyph icon="check" size={46} />
        </div>
      )}
    </div>
  );
};

const Flow: React.FC<{ slide: FlowSlide }> = ({ slide }) => {
  const t = useT();
  const nodes = slide.nodes.slice(0, 3);
  const gap = nodes.length >= 3 ? 250 : 490;
  const done = slide.doneAt !== undefined ? ramp(t, slide.doneAt, slide.doneAt + 0.18) : 0;
  return (
    <>
      <Label>{slide.label}</Label>
      {nodes.map((n, i) => {
        const top = 380 + i * gap;
        const next = nodes[i + 1];
        const line = next ? ramp(t, n.at + 0.25, next.at) : 0;
        return (
          <React.Fragment key={i}>
            {next && (
              <svg style={{ position: "absolute", left: 590, top: top + 190 }} width="80" height={gap - 190} viewBox={`0 0 80 ${gap - 190}`}>
                <line x1="40" y1="0" x2="40" y2={(gap - 190) * line} stroke="#C7C9D6" strokeWidth="8" strokeDasharray="4 18" strokeLinecap="round" />
                {line > 0.99 && <circle cx="40" cy={((t * 0.9) % 1) * (gap - 200)} r="14" fill={NEXLI.blue} />}
              </svg>
            )}
            <Node at={n.at} top={top} text={n.text} icon={n.icon} done={i === nodes.length - 1 ? done : 0} />
          </React.Fragment>
        );
      })}
    </>
  );
};

const ClosingPill: React.FC<{ text: string; at: number }> = ({ text, at }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = frame / fps;
  if (t < at) return null;
  const s = spring({ frame: frame - Math.round(at * fps), fps, config: { damping: 12, stiffness: 180, mass: 0.7 } });
  const bob = Math.sin(t * Math.PI * 2 * 1.3) * 7;
  return (
    <AbsoluteFill style={{ pointerEvents: "none" }}>
      <div style={{ position: "absolute", left: 0, right: 0, top: CAPTION_Y, display: "flex", justifyContent: "center", transform: `translateY(-50%) scale(${0.6 + 0.4 * s})`, opacity: Math.min(1, s * 1.6) }}>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 18,
            padding: "26px 50px",
            borderRadius: 999,
            background: INK,
            color: "#fff",
            fontFamily: TIGHT,
            fontWeight: 800,
            fontSize: text.length > 18 ? 54 : 64,
            letterSpacing: "-0.03em",
            boxShadow: "0 20px 60px rgba(0,0,0,0.4)",
            whiteSpace: "nowrap",
          }}
        >
          {text}
          <span style={{ display: "inline-block", transform: `translateY(${bob}px)`, color: "#22D3EE" }}>↓</span>
        </div>
      </div>
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------- sound

function keynoteSfx(plan: KeynotePlan): SfxCue[] {
  const cues: SfxCue[] = [];
  for (const s of plan.slides) {
    cues.push({ at: Math.max(0, s.start - 0.05), src: "swoosh-soft", volume: 0.22 });
    if (s.kind === "stat") cues.push({ at: s.start + 0.14, src: "thump", volume: 0.24 });
    if (s.kind === "trend") {
      cues.push({ at: s.start + 0.14, src: "thump", volume: 0.2 });
      if (s.tag) cues.push({ at: s.tagAt ?? s.start + 1.4, src: "pop", volume: 0.18 });
    }
    if (s.kind === "bars") {
      s.bars.forEach((b, i) => {
        if (i === 0) cues.push({ at: b.at + 0.1, src: "thump", volume: 0.24 });
        else cues.push({ at: b.at - 0.05, src: "count", volume: 0.14 });
      });
      const last = s.bars[s.bars.length - 1];
      if (s.bars.length > 1 && last) cues.push({ at: last.at + 0.6, src: "thump", volume: 0.3 });
    }
    if (s.kind === "flow") {
      for (const n of s.nodes) cues.push({ at: n.at, src: "pop", volume: 0.2 });
      if (s.doneAt !== undefined) cues.push({ at: s.doneAt, src: "tick", volume: 0.2 });
    }
  }
  if (plan.pill) cues.push({ at: plan.pill.at, src: "chime", volume: 0.16 });
  return cues.sort((a, b) => a.at - b.at);
}
