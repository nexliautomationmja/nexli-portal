import React, { useMemo } from "react";
import { AbsoluteFill, Img, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import type { CaptionWord, EditProps } from "../types";
import { logoCues, type BrandLogo } from "../logos";
import { TitleBanner } from "../components/Overlays";
import { MediaLayer } from "../components/MediaLayer";
import { useStage } from "../stage";
import { ScreenFade, ScreenProvider, ScreenStage } from "../components/ScreenStage";
import type { CalendarCard, CheckCard, CinematicCard, CinematicPlan, CounterCard, BigCard, PeopleCard, TwoTierCaption } from "./plan";
import { cardSizeOf, full, HEAD_SPOT } from "./plan";
import { CreatorPlate, type PlateShot } from "./CreatorPlate";
import { CreatorGlyph } from "./icons";
import { CaptionsByHand, CARD_Y, CardSpace, clamp, easeOut, Grain, HBlurDefs, INTER, mediaSfx, NEXLI, ramp, shownWords, SfxTrack, TIGHT, useCreatorFrame, useT, type SfxCue } from "./shared";

/**
 * The new way, "Cinematic" (Dec 4 2026): dark and warm, everything over the
 * presenter. Two-tier kinetic captions — a small white setup line, then the
 * punchline big in Nexli cyan, each word blurring in as it's said — a wide
 * and a close "camera" cut on the beats with motion-blur whips, frosted-glass
 * cards for what's worth seeing (one at a time, never under a caption), and a
 * calendar that turns into the CTA button. Sound effects follow the moves.
 * The Instagram-style title (the rulebook's white banner) sits on top when
 * the edit has one.
 */

export const CLOSE = 1.22;
export const GRADE = "contrast(1.07) saturate(1.05) brightness(0.97)";

export const CinematicRig: React.FC<EditProps> = ({ videoUrl, words, overlays, durationS, creator, media, cut, fit, screen, logos }) => {
  const plan: CinematicPlan = useMemo(() => (creator?.style === "cinematic" ? creator.cinematic : { shots: [], captions: [], cards: [] }), [creator]);
  const shots: PlateShot[] = useMemo(
    () => plan.shots.map((s, i) => ({ at: s.at, scale: s.close ? CLOSE : 1, whip: s.whip, push: s.close ? 0 : i === 0 ? 0.04 : 0.03 })),
    [plan.shots]
  );
  const shown = useMemo(() => shownWords(words), [words]);
  const captionsOn = overlays.captions !== false;
  const sfx = useMemo(() => [...cinematicSfx(plan), ...mediaSfx(media)], [plan, media]);
  const f = useCreatorFrame();
  return (
    <ScreenProvider screen={screen} cut={cut} durationS={durationS} captions={captionsOn} titled={Boolean(overlays.title)} captionScale={overlays.captionStyle?.scale}>
      <CaptionsByHand at={overlays.layout?.captions} scale={overlays.captionStyle?.scale} cardsAt={overlays.layout?.cards} cardScale={overlays.sizes?.cards}>
      <AbsoluteFill style={{ backgroundColor: "#000" }}>
        <ScreenStage>
          <CreatorPlate src={videoUrl} shots={shots} durationS={durationS} grade={GRADE} cut={cut} fit={fit} />
        </ScreenStage>
        {media && <MediaLayer media={media} plateSrc={videoUrl} vertical={!f.wide} look="creator" />}
        <ScreenFade>
          <AbsoluteFill style={{ background: "radial-gradient(ellipse 85% 70% at 50% 42%, rgba(0,0,0,0) 55%, rgba(0,0,0,0.5) 100%)" }} />
          <AbsoluteFill style={{ background: "linear-gradient(180deg, rgba(255,170,90,0.05), rgba(0,0,0,0) 40%, rgba(0,0,0,0.18))", mixBlendMode: "soft-light" }} />
        </ScreenFade>
        <Grain opacity={0.06} />
        {captionsOn && <TwoTierCaptions captions={plan.captions} cards={plan.cards} words={words} shown={shown} durationS={durationS} logos={logos} />}
        <CardsLayer cards={plan.cards} title={overlays.title && !overlays.layout?.title ? { ...overlays.title, scale: overlays.sizes?.title } : null} />
        {overlays.title && <TitleBanner title={overlays.title} vertical={!f.wide} at={overlays.layout?.title} scale={overlays.sizes?.title} />}
        <SfxTrack cues={sfx} />
      </AbsoluteFill>
      </CaptionsByHand>
    </ScreenProvider>
  );
};

// ---------------------------------------------------------------- captions

function bigSize(text: string): number {
  const n = text.length;
  if (n <= 12) return 120;
  if (n <= 17) return 106;
  if (n <= 23) return 94;
  if (n <= 30) return 82;
  return 72;
}

const BIG_INK: React.CSSProperties = {
  backgroundImage: "linear-gradient(90deg, #7DD3FC, #22D3EE 50%, #5EEAD4)",
  WebkitBackgroundClip: "text",
  backgroundClip: "text",
  color: "transparent",
};

export const TwoTierCaptions: React.FC<{
  captions: TwoTierCaption[];
  cards: CinematicCard[];
  words: CaptionWord[];
  shown: string[];
  durationS: number;
  /** Other spans with no caption (the mix's full-screen slides). Absence = only the cards'. */
  hideDuring?: { start: number; end: number }[];
  /** Brand logos that pop up with the words that name them (logos.ts). Absence = exactly as before. */
  logos?: BrandLogo[];
}> = ({ captions, cards, words, shown, durationS, hideDuring, logos }) => {
  const t = useT();
  const logoAt = useMemo(() => logoCues(words, logos), [words, logos]);
  // Never under a card (or a slide).
  if (cards.some((c) => t >= c.start && t < (c.kind === "calendar" ? durationS + 1 : c.end))) return null;
  if (hideDuring?.some((s) => t >= s.start && t < s.end)) return null;
  const i = captions.findIndex((c, k) => t >= c.from - 0.03 && t < until(captions, k, words, durationS));
  if (i < 0) return null;
  return <Caption cap={captions[i]} until={until(captions, i, words, durationS)} idx={i} words={words} shown={shown} logoAt={logoAt.size ? logoAt : undefined} />;
};

/** A caption leaves when the next one comes, or shortly after its last word. */
function until(captions: TwoTierCaption[], i: number, words: CaptionWord[], durationS: number): number {
  const c = captions[i];
  const own = words.filter((w) => w.start >= c.from - 0.001 && w.start < c.to - 0.001);
  const lastEnd = own.length ? own[own.length - 1].end : c.from + 0.5;
  return Math.min(captions[i + 1]?.from ?? durationS, lastEnd + 0.35, durationS);
}

const Caption: React.FC<{ cap: TwoTierCaption; until: number; idx: number; words: CaptionWord[]; shown: string[]; logoAt?: Map<number, string> }> = ({
  cap,
  until: end,
  idx,
  words,
  shown,
  logoAt,
}) => {
  const t = useT();
  const f = useCreatorFrame();
  const k = f.captionScale;
  const picked = words.map((w, i) => ({ w, text: shown[i], at: i })).filter(({ w }) => w.start >= cap.from - 0.001 && w.start < cap.to - 0.001);
  const top = cap.split !== undefined ? picked.filter(({ w }) => w.start < cap.split! - 0.001) : [];
  const big = cap.split !== undefined ? picked.filter(({ w }) => w.start >= cap.split! - 0.001) : picked;
  if (!big.length && !top.length) return null;
  const size = bigSize(big.map((x) => x.text).join(" ")) * k;
  const enter = cap.whip ? ramp(t, cap.from - 0.02, cap.from + 0.2) : 1;
  const blur = (1 - enter) * 46;
  const out = interpolate(t, [end - 0.09, end], [1, 0], clamp);
  const word = (x: { w: CaptionWord; text: string; at: number }, i: number, bigLine: boolean) => {
    const o = ramp(t, x.w.start - 0.05, x.w.start + 0.12);
    const logo = logoAt?.get(x.at);
    const body = (
      <span
        key={logo ? undefined : i}
        style={{
          display: "inline-block",
          opacity: o,
          transform: `translateY(${(1 - o) * 16}px)`,
          filter: `blur(${((1 - o) * 12).toFixed(2)}px)${bigLine ? " drop-shadow(0 6px 24px rgba(0,0,0,0.55))" : ""}`,
          marginRight: "0.24em",
          ...(bigLine ? BIG_INK : {}),
        }}
      >
        {x.text}
      </span>
    );
    if (!logo) return body;
    return (
      <React.Fragment key={i}>
        <LogoMark src={logo} o={o} />
        {body}
      </React.Fragment>
    );
  };
  return (
    <AbsoluteFill style={{ pointerEvents: "none" }}>
      <HBlurDefs id={`cap-whip-${idx}`} amount={blur} />
      <div
        style={{
          position: "absolute",
          left: f.captionLeft ?? f.captionInset,
          right: f.captionRight ?? f.captionInset,
          top: f.captionY,
          transform: `translate(${(1 - enter) * -380}px, -50%)`,
          filter: blur > 0.5 ? `url(#cap-whip-${idx})` : undefined,
          opacity: out,
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          textAlign: "center",
        }}
      >
        {top.length > 0 && (
          <div
            style={{
              fontFamily: TIGHT,
              fontWeight: 600,
              fontSize: 58 * k,
              lineHeight: 1.05,
              letterSpacing: "-0.025em",
              color: "#fff",
              textShadow: "0 4px 22px rgba(0,0,0,0.6)",
              transform: `translateX(${-28 * k}px)`,
              maxWidth: f.topMax,
            }}
          >
            {top.map((x, i) => word(x, i, false))}
          </div>
        )}
        {big.length > 0 && (
          <div
            style={{
              fontFamily: TIGHT,
              fontWeight: 800,
              fontSize: size,
              lineHeight: 0.98,
              letterSpacing: "-0.04em",
              marginTop: top.length ? 4 : 0,
              transform: top.length ? `translateX(${26 * k}px)` : undefined,
              maxWidth: f.bigMax,
            }}
          >
            {big.map((x, i) => word(x, i, true))}
          </div>
        )}
      </div>
    </AbsoluteFill>
  );
};

/** A brand's logo, popping in just before the word that names it (logos.ts), as the word does. */
const LogoMark: React.FC<{ src: string; o: number }> = ({ src, o }) => (
  <span
    style={{
      display: "inline-block",
      width: "0.9em",
      height: "0.9em",
      marginRight: "0.2em",
      verticalAlign: "-0.12em",
      opacity: o,
      transform: `translateY(${(1 - o) * 16}px) scale(${0.6 + 0.4 * o})`,
      filter: `blur(${((1 - o) * 12).toFixed(2)}px) drop-shadow(0 6px 18px rgba(0,0,0,0.5))`,
    }}
  >
    <Img src={src} style={{ display: "block", width: "100%", height: "100%", objectFit: "contain", borderRadius: "22%" }} />
  </span>
);

// ---------------------------------------------------------------- cards

export const Card: React.FC<{ card: CinematicCard }> = ({ card }) => {
  switch (card.kind) {
    case "people":
      return <People card={card} />;
    case "big":
      return <Big card={card} />;
    case "counter":
      return <Counter card={card} />;
    case "check":
      return <Check card={card} />;
    case "calendar":
      return card.look === "training" ? (
        <TrainingPlayer start={card.start} tapAt={card.tapAt} buttonAt={card.buttonAt} title={card.title || "Free training"} button={card.button} />
      ) : (
        <Calendar card={card} />
      );
    default:
      return null;
  }
};

/** A card with a spot or size of its own (above her head, or set by hand). */
const ownSpot = (c: CinematicCard) => Boolean(c.place || c.spot || (c.size && c.size !== 1));

/**
 * The cards: on her chest where the style (or ✥ Move things for every card)
 * puts them, and any card with its own spot or size on a layer of its own.
 * With none of those, exactly the layer it always was.
 */
export const CardsLayer: React.FC<{ cards: CinematicCard[]; title?: TitleClear | null }> = ({ cards, title }) => (
  <>
    <CardSpace>{cards.map((c, i) => (ownSpot(c) ? null : <Card key={i} card={c} />))}</CardSpace>
    {cards.map((c, i) => (ownSpot(c) ? <SpotCard key={`own-${i}`} card={c} title={title} /> : null))}
  </>
);

/** The title banner at its usual spot (TitleBanner), for keeping a card above her head clear of it. */
export interface TitleClear {
  text: string;
  start: number;
  end: number;
  scale?: number;
}

/** Roughly how tall each card is on the vertical design (px). */
const CARD_H: Record<CinematicCard["kind"], number> = { people: 270, big: 250, counter: 240, check: 170, calendar: 620 };

/** The title banner's bottom edge (stage px): its padding and lines (50 px capitals, ~29 a line; 16:9 44 px, ~40). */
function titleBottom(t: TitleClear, wide: boolean, titleTop: number): number {
  const [top, pad, line, perLine] = wide ? [40, 28, 47.5, 40] : [titleTop, 36, 54, 29];
  const lines = Math.max(1, Math.ceil(t.text.length / perLine));
  return top + (pad + lines * line) * (t.scale ?? 1);
}

/** One card at its own spot and size: the card's design moved so its centre lands there, scaled around it. */
const SpotCard: React.FC<{ card: CinematicCard; title?: TitleClear | null }> = ({ card, title }) => {
  const f = useCreatorFrame();
  const { width, height, titleTop } = useStage();
  const head = f.wide ? HEAD_SPOT.wide : HEAD_SPOT.tall;
  const size = cardSizeOf(card);
  let headY = head.y * height;
  // Above her head while the title is up: just under the title instead of behind it.
  if (title && title.start < card.end && title.end > card.start) headY = Math.max(headY, titleBottom(title, f.wide, titleTop) + 24 + (CARD_H[card.kind] * f.cardScale * size) / 2);
  const x = card.spot ? card.spot.x * width : card.place === "head" ? head.x * width : f.cardX;
  const y = card.spot ? card.spot.y * height : card.place === "head" ? headY : f.cardY;
  return (
    <div
      style={{
        position: "absolute",
        left: 0,
        top: 0,
        width: 1080,
        height: 1920,
        transformOrigin: `540px ${CARD_Y}px`,
        transform: `translate(${x - 540}px, ${y - CARD_Y}px) scale(${f.cardScale * size})`,
        pointerEvents: "none",
      }}
    >
      <Card card={card} />
    </div>
  );
};

/** Frosted glass (or a white card), popping in with a spring and a blur. */
const Glass: React.FC<{ start: number; end: number; width: number; light?: boolean; children: React.ReactNode }> = ({ start, end, width, light, children }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = frame / fps;
  if (t < start || t >= end) return null;
  const s = spring({ frame: frame - Math.round(start * fps), fps, config: { damping: 14, stiffness: 170, mass: 0.7 } });
  const out = interpolate(t, [end - 0.16, end], [1, 0], clamp);
  const scale = (0.72 + 0.28 * s) * (0.94 + 0.06 * out);
  const blur = (1 - Math.min(1, s * 1.15)) * 16 + (1 - out) * 10;
  return (
    <div
      style={{
        position: "absolute",
        left: 540 - width / 2,
        top: CARD_Y,
        width,
        transform: `translateY(-50%) scale(${scale})`,
        opacity: Math.min(1, s * 1.4) * out,
        filter: blur > 0.3 ? `blur(${blur.toFixed(2)}px)` : undefined,
      }}
    >
      <div
        style={{
          borderRadius: 52,
          padding: "38px 40px",
          background: light ? "rgba(255,255,255,0.97)" : "linear-gradient(160deg, rgba(255,255,255,0.24), rgba(255,255,255,0.07))",
          backdropFilter: light ? undefined : "blur(30px) saturate(1.5)",
          WebkitBackdropFilter: light ? undefined : "blur(30px) saturate(1.5)",
          border: light ? "none" : "1.5px solid rgba(255,255,255,0.38)",
          boxShadow: light ? "0 30px 90px rgba(0,0,0,0.45)" : "0 30px 90px rgba(0,0,0,0.38), inset 0 1px 0 rgba(255,255,255,0.45)",
          color: light ? NEXLI.ink : "#fff",
        }}
      >
        {children}
      </div>
    </div>
  );
};

const TONES = ["#6366F1", "#0EA5E9", "#14B8A6", "#8B5CF6", "#F59E0B", "#EC4899"];

const Avatar: React.FC<{ at: number; tone: string }> = ({ at, tone }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const s = spring({ frame: frame - Math.round(at * fps), fps, config: { damping: 11, stiffness: 190, mass: 0.6 } });
  return (
    <div
      style={{
        width: 92,
        height: 92,
        borderRadius: 92,
        background: tone,
        transform: `scale(${s})`,
        opacity: Math.min(1, s * 2),
        display: "flex",
        alignItems: "flex-end",
        justifyContent: "center",
        overflow: "hidden",
        boxShadow: "inset 0 0 0 3px rgba(255,255,255,0.35)",
      }}
    >
      <svg width={66} height={72} viewBox="0 0 72 78">
        <circle cx="36" cy="26" r="15" fill="rgba(255,255,255,0.92)" />
        <path d="M6 78c2-18 14-28 30-28s28 10 30 28z" fill="rgba(255,255,255,0.92)" />
      </svg>
    </div>
  );
};

const People: React.FC<{ card: PeopleCard }> = ({ card }) => (
  <Glass start={card.start} end={card.end} width={720}>
    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 22, gap: 16 }}>
      <div style={{ fontFamily: TIGHT, fontWeight: 700, fontSize: 46, letterSpacing: "-0.02em" }}>{card.title}</div>
      {card.chip && <div style={{ fontFamily: INTER, fontWeight: 600, fontSize: 26, padding: "8px 18px", borderRadius: 99, background: "rgba(255,255,255,0.16)", whiteSpace: "nowrap" }}>{card.chip}</div>}
    </div>
    <div style={{ display: "flex", justifyContent: "center", gap: 14 }}>
      {card.at.slice(0, 6).map((at, i) => (
        <Avatar key={i} at={at} tone={TONES[i % TONES.length]} />
      ))}
    </div>
  </Glass>
);

const Big: React.FC<{ card: BigCard }> = ({ card }) => {
  // One line, as big as fits the card.
  const width = card.text.length <= 7 ? 620 : 720;
  const size = Math.min(150, Math.floor((width - 80) / Math.max(1, card.text.length * 0.56)));
  return (
    <Glass start={card.start} end={card.end} width={width}>
      <div style={{ display: "flex", alignItems: "center", gap: 16, marginBottom: 6 }}>
        <CreatorGlyph icon={card.icon} size={64} />
        <div style={{ fontFamily: INTER, fontWeight: 600, fontSize: 32, opacity: 0.85 }}>{card.label}</div>
      </div>
      <div style={{ fontFamily: TIGHT, fontWeight: 800, fontSize: size, letterSpacing: "-0.05em", lineHeight: 1, whiteSpace: "nowrap" }}>{card.text}</div>
    </Glass>
  );
};

/** The value at time t: each step counts up from the one before as she says it. */
export function counterValue(steps: { at: number; value: number }[], t: number): { value: number; index: number } {
  let index = 0;
  for (let i = 0; i < steps.length; i++) if (t >= steps[i].at - 0.08) index = i;
  const step = steps[index];
  const from = index > 0 ? steps[index - 1].value : step.value;
  const p = index > 0 ? easeOut(interpolate(t, [step.at - 0.08, step.at + 0.6], [0, 1], clamp)) : 1;
  return { value: from + (step.value - from) * p, index };
}

const Counter: React.FC<{ card: CounterCard }> = ({ card }) => {
  const t = useT();
  if (!card.steps.length) return null;
  const { value, index } = counterValue(card.steps, t);
  const label = card.steps[index].label;
  const lit = index > 0;
  const badge = card.badge && card.badgeAt !== undefined ? ramp(t, card.badgeAt, card.badgeAt + 0.25) : 0;
  const text = full(value, card.prefix ?? "");
  return (
    <Glass start={card.start} end={card.end} width={700}>
      <div style={{ display: "flex", alignItems: "center", gap: 22, marginBottom: 12 }}>
        <div
          style={{
            width: 72,
            height: 72,
            borderRadius: 20,
            background: lit ? "linear-gradient(135deg, #22C55E, #14B8A6)" : "rgba(255,255,255,0.2)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <CreatorGlyph icon={card.icon} size={44} />
        </div>
        <div style={{ fontFamily: TIGHT, fontWeight: 700, fontSize: 46, letterSpacing: "-0.02em" }}>{label}</div>
      </div>
      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 12 }}>
        <div
          style={{
            fontFamily: TIGHT,
            fontWeight: 800,
            fontSize: text.length > 9 ? 104 : 124,
            letterSpacing: "-0.05em",
            lineHeight: 1,
            color: lit ? "#4ADE80" : "#fff",
            fontVariantNumeric: "tabular-nums",
          }}
        >
          {text}
        </div>
        {card.badge && (
          <div style={{ fontFamily: INTER, fontWeight: 600, fontSize: 32, opacity: badge, padding: "8px 18px", borderRadius: 99, background: "rgba(255,255,255,0.16)", whiteSpace: "nowrap" }}>
            {card.badge}
          </div>
        )}
      </div>
    </Glass>
  );
};

const Check: React.FC<{ card: CheckCard }> = ({ card }) => (
  <Glass start={card.start} end={card.end} width={900} light>
    <div style={{ fontFamily: INTER, fontWeight: 600, fontSize: 34, color: "#475569", marginBottom: 10, textAlign: "center" }}>{card.label}</div>
    <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 22 }}>
      <div style={{ width: 76, height: 76, borderRadius: 76, flexShrink: 0, background: NEXLI.gradient, display: "flex", alignItems: "center", justifyContent: "center" }}>
        <CreatorGlyph icon="check" size={40} />
      </div>
      <div style={{ fontFamily: TIGHT, fontWeight: 800, fontSize: card.text.length > 16 ? 64 : 78, letterSpacing: "-0.04em", whiteSpace: "nowrap" }}>{card.text}</div>
    </div>
  </Glass>
);

// ---------------------------------------------------------------- calendar → CTA

const DAYS = ["M", "T", "W", "T", "F", "S", "S"];
const CAL_W = 640;
const CAL_X = 540 - CAL_W / 2;
const CAL_TOP = CARD_Y - 174;
const CELL = (CAL_W - 72) / 7;

export const Cursor: React.FC<{ x: number; y: number; press: number }> = ({ x, y, press }) => (
  <div style={{ position: "absolute", left: x - 8, top: y - 6, transform: `scale(${1 - press * 0.16})`, transformOrigin: "8px 6px", filter: "drop-shadow(0 8px 14px rgba(0,0,0,0.45))" }}>
    <svg width="58" height="70" viewBox="0 0 29 35">
      <path d="M2 2l23 15.5-10.5 2.2L20 31l-4.2 2-5.6-11.3L3 29z" fill="#fff" stroke="#0B0F1A" strokeWidth="2" strokeLinejoin="round" />
    </svg>
  </div>
);

/** The second tap, on the button, this long after it appears. */
export const BUTTON_TAP_DELAY = 0.8;

const Calendar: React.FC<{ card: CalendarCard }> = ({ card }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = frame / fps;
  if (t < card.start) return null;
  // Two weeks: the 1st on its weekday, through the end of the second row.
  const lead = Math.max(0, Math.min(6, Math.round(card.firstWeekday)));
  const grid: (number | null)[] = [...Array<null>(lead).fill(null), ...Array.from({ length: 14 - lead }, (_, i) => i + 1)];
  const pick = grid.includes(card.pick) ? card.pick : (grid.find((n) => n !== null && n >= 8) ?? 9);
  const at = grid.indexOf(pick);
  const target = { x: CAL_X + 36 + CELL * (at % 7) + CELL / 2, y: CAL_TOP + 36 + 70 + 56 + Math.floor(at / 7) * 82 + 34 };
  const s = spring({ frame: frame - Math.round(card.start * fps), fps, config: { damping: 15, stiffness: 160, mass: 0.7 } });
  const morph = ramp(t, card.buttonAt, card.buttonAt + 0.28);
  const picked = t >= card.tapAt;
  const tap2 = card.buttonAt + BUTTON_TAP_DELAY;
  const c1 = ramp(t, card.start + 0.25, card.tapAt - 0.12);
  const c2 = ramp(t, card.buttonAt + 0.1, tap2 - 0.1);
  let cx = 900 + (target.x - 900) * c1;
  let cy = 1420 + (target.y - 1420) * c1;
  cx += (540 + 120 - cx) * c2;
  cy += (CARD_Y + 20 - cy) * c2;
  const press = Math.max(
    interpolate(t, [card.tapAt - 0.06, card.tapAt, card.tapAt + 0.1], [0, 1, 0], clamp),
    interpolate(t, [tap2 - 0.06, tap2, tap2 + 0.1], [0, 1, 0], clamp)
  );
  const cursorIn = ramp(t, card.start + 0.2, card.start + 0.45) * (1 - ramp(t, tap2 + 0.5, tap2 + 0.8));
  const pillPress = interpolate(t, [tap2 - 0.05, tap2, tap2 + 0.14], [1, 0.95, 1], clamp);
  const bob = Math.sin(t * Math.PI * 2 * 1.3) * 7;
  return (
    <AbsoluteFill>
      {morph < 1 && (
        <div
          style={{
            position: "absolute",
            left: CAL_X,
            top: CAL_TOP,
            width: CAL_W,
            borderRadius: 52,
            padding: 36,
            background: "rgba(255,255,255,0.97)",
            boxShadow: "0 30px 90px rgba(0,0,0,0.45)",
            transform: `scale(${(0.75 + 0.25 * s) * (1 - morph * 0.45)})`,
            opacity: Math.min(1, s * 1.4) * (1 - morph),
            filter: `blur(${((1 - Math.min(1, s * 1.2)) * 14 + morph * 18).toFixed(2)}px)`,
          }}
        >
          <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", height: 70 }}>
            <div style={{ fontFamily: TIGHT, fontWeight: 800, fontSize: 46, color: NEXLI.ink, letterSpacing: "-0.02em" }}>{card.month}</div>
            <div style={{ fontFamily: INTER, fontWeight: 600, fontSize: 28, color: "#94A3B8" }}>Book a call</div>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)", height: 56, alignItems: "center" }}>
            {DAYS.map((d, i) => (
              <div key={i} style={{ textAlign: "center", fontFamily: INTER, fontWeight: 600, fontSize: 26, color: "#94A3B8" }}>
                {d}
              </div>
            ))}
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)", rowGap: 14 }}>
            {grid.map((n, i) => (
              <div key={i} style={{ height: 68, display: "flex", alignItems: "center", justifyContent: "center" }}>
                {n !== null && (
                  <div
                    style={{
                      width: 64,
                      height: 64,
                      borderRadius: 64,
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      fontFamily: INTER,
                      fontWeight: 600,
                      fontSize: 32,
                      background: n === pick && picked ? NEXLI.gradient : "transparent",
                      color: n === pick && picked ? "#fff" : NEXLI.ink,
                    }}
                  >
                    {n}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
      {morph > 0 && (
        <div
          style={{
            position: "absolute",
            left: 0,
            right: 0,
            top: CARD_Y,
            display: "flex",
            justifyContent: "center",
            transform: `translateY(-50%) scale(${(0.7 + 0.3 * morph) * pillPress})`,
            opacity: morph,
            filter: morph < 1 ? `blur(${((1 - morph) * 14).toFixed(2)}px)` : undefined,
          }}
        >
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 18,
              padding: "30px 56px",
              borderRadius: 999,
              background: "#fff",
              boxShadow: "0 24px 70px rgba(0,0,0,0.45)",
              fontFamily: TIGHT,
              fontWeight: 800,
              fontSize: card.button.length > 18 ? 52 : 62,
              letterSpacing: "-0.03em",
              color: NEXLI.ink,
              whiteSpace: "nowrap",
            }}
          >
            {card.button}
            <span style={{ display: "inline-block", transform: `translateY(${bob}px)`, backgroundImage: NEXLI.gradient, WebkitBackgroundClip: "text", backgroundClip: "text", color: "transparent" }}>↓</span>
          </div>
        </div>
      )}
      {cursorIn > 0 && (
        <div style={{ opacity: cursorIn }}>
          <Cursor x={cx} y={cy} press={press} />
        </div>
      )}
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------- free-training player → CTA

const PLAYER_W = 720;
const PLAYER_PAD = 14;
const THUMB_W = PLAYER_W - PLAYER_PAD * 2;
const THUMB_H = Math.round((THUMB_W * 9) / 16);
/** Its top where the calendar's is, so it sits on her chest the same way (clear of the chin). */
const PLAYER_TOP = CARD_Y - 174;
const PLAY_SIZE = 116;
/** The play button's centre in the thumbnail: under the title (top-left, up to two lines), above the progress bar. */
const PLAY_CY = Math.round(THUMB_H * 0.64);
const PLAY_AT = { x: 540, y: PLAYER_TOP + PLAYER_PAD + PLAY_CY };

/**
 * The free-training CTA (Dec 8 2026, Marcel: "instead of the calendar … a
 * banner of watching … pressing play"): a video player with the training's
 * title pops in, the cursor presses play (the icon turns to pause, a ring
 * ripples out, the progress bar starts moving), then it turns into the same
 * white button as the calendar's, which the cursor taps. Same timing as the
 * calendar (start → tapAt → buttonAt), so Cinematic, Mix and Keynote share it.
 */
export const TrainingPlayer: React.FC<{ start: number; tapAt: number; buttonAt: number; title: string; button: string }> = ({ start, tapAt, buttonAt, title, button }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = frame / fps;
  if (t < start) return null;
  const s = spring({ frame: frame - Math.round(start * fps), fps, config: { damping: 15, stiffness: 160, mass: 0.7 } });
  const morph = ramp(t, buttonAt, buttonAt + 0.28);
  const tap2 = buttonAt + BUTTON_TAP_DELAY;
  const c1 = ramp(t, start + 0.25, tapAt - 0.12);
  const c2 = ramp(t, buttonAt + 0.1, tap2 - 0.1);
  let cx = 900 + (PLAY_AT.x + 18 - 900) * c1;
  let cy = 1420 + (PLAY_AT.y + 22 - 1420) * c1;
  cx += (540 + 120 - cx) * c2;
  cy += (CARD_Y + 20 - cy) * c2;
  const press = Math.max(
    interpolate(t, [tapAt - 0.06, tapAt, tapAt + 0.1], [0, 1, 0], clamp),
    interpolate(t, [tap2 - 0.06, tap2, tap2 + 0.1], [0, 1, 0], clamp)
  );
  const cursorIn = ramp(t, start + 0.2, start + 0.45) * (1 - ramp(t, tap2 + 0.5, tap2 + 0.8));
  // Pressing play: the button dips, the icon turns to pause, a ring ripples, then the controls fade like a real player's.
  const playing = ramp(t, tapAt, tapAt + 0.16);
  const dip = interpolate(t, [tapAt - 0.06, tapAt, tapAt + 0.16], [1, 0.88, 1], clamp);
  const controls = 1 - 0.8 * ramp(t, tapAt + 0.55, tapAt + 0.95);
  const ripple = t >= tapAt ? Math.min(1, (t - tapAt) / 0.6) : 0;
  const progress = t > tapAt ? Math.min(0.5, (t - tapAt) * 0.14) : 0;
  const secs = t > tapAt ? Math.floor(t - tapAt) : 0;
  const zoom = 1 + 0.05 * ramp(t, tapAt, buttonAt + 0.3);
  const pillPress = interpolate(t, [tap2 - 0.05, tap2, tap2 + 0.14], [1, 0.95, 1], clamp);
  const bob = Math.sin(t * Math.PI * 2 * 1.3) * 7;
  return (
    <AbsoluteFill>
      {morph < 1 && (
        <div
          style={{
            position: "absolute",
            left: 540 - PLAYER_W / 2,
            top: PLAYER_TOP,
            width: PLAYER_W,
            borderRadius: 46,
            padding: PLAYER_PAD,
            background: "rgba(255,255,255,0.97)",
            boxShadow: "0 30px 90px rgba(0,0,0,0.45)",
            transform: `scale(${(0.75 + 0.25 * s) * (1 - morph * 0.45)})`,
            opacity: Math.min(1, s * 1.4) * (1 - morph),
            filter: `blur(${((1 - Math.min(1, s * 1.2)) * 14 + morph * 18).toFixed(2)}px)`,
          }}
        >
          <div style={{ position: "relative", width: THUMB_W, height: THUMB_H, borderRadius: 34, overflow: "hidden", background: "#0B1022" }}>
            <div
              style={{
                position: "absolute",
                inset: 0,
                transform: `scale(${zoom})`,
                background:
                  "radial-gradient(120% 90% at 80% 12%, rgba(6,182,212,0.5), transparent 55%), radial-gradient(90% 80% at 8% 100%, rgba(37,99,235,0.62), transparent 62%), linear-gradient(140deg, #0B1022 0%, #121A3D 55%, #0A2540 100%)",
              }}
            />
            <div
              style={{
                position: "absolute",
                left: 28,
                top: 26,
                padding: "10px 18px",
                borderRadius: 999,
                background: NEXLI.gradient,
                color: "#fff",
                fontFamily: INTER,
                fontWeight: 700,
                fontSize: 22,
                letterSpacing: "0.12em",
              }}
            >
              FREE TRAINING
            </div>
            <div
              style={{
                position: "absolute",
                left: 30,
                right: 30,
                top: 84,
                fontFamily: TIGHT,
                fontWeight: 800,
                fontSize: title.length > 26 ? 40 : 48,
                lineHeight: 1.06,
                letterSpacing: "-0.03em",
                color: "#fff",
                textShadow: "0 4px 18px rgba(0,0,0,0.45)",
                display: "-webkit-box",
                WebkitLineClamp: 2,
                WebkitBoxOrient: "vertical",
                overflow: "hidden",
              }}
            >
              {title}
            </div>
            {ripple > 0 && ripple < 1 && (
              <div
                style={{
                  position: "absolute",
                  left: THUMB_W / 2,
                  top: PLAY_CY,
                  width: PLAY_SIZE,
                  height: PLAY_SIZE,
                  borderRadius: PLAY_SIZE,
                  border: "4px solid #fff",
                  transform: `translate(-50%, -50%) scale(${1 + ripple * 0.9})`,
                  opacity: 0.6 * (1 - ripple),
                }}
              />
            )}
            <div
              style={{
                position: "absolute",
                left: THUMB_W / 2 - PLAY_SIZE / 2,
                top: PLAY_CY - PLAY_SIZE / 2,
                width: PLAY_SIZE,
                height: PLAY_SIZE,
                borderRadius: PLAY_SIZE,
                background: "rgba(255,255,255,0.96)",
                boxShadow: "0 16px 40px rgba(0,0,0,0.35)",
                transform: `scale(${dip})`,
                opacity: controls,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <svg width="56" height="56" viewBox="0 0 64 64">
                <defs>
                  <linearGradient id="nexli-play" x1="0" y1="0" x2="1" y2="0">
                    <stop offset="0" stopColor={NEXLI.blue} />
                    <stop offset="1" stopColor={NEXLI.cyan} />
                  </linearGradient>
                </defs>
                <path d="M22 14 L52 32 L22 50 Z" fill="url(#nexli-play)" opacity={1 - playing} transform={`translate(${3 * (1 - playing)} 0)`} />
                <rect x="18" y="15" width="10" height="34" rx="3" fill="url(#nexli-play)" opacity={playing} />
                <rect x="36" y="15" width="10" height="34" rx="3" fill="url(#nexli-play)" opacity={playing} />
              </svg>
            </div>
            <div style={{ position: "absolute", left: 26, right: 26, bottom: 22, display: "flex", alignItems: "center", gap: 16 }}>
              <div style={{ fontFamily: INTER, fontWeight: 600, fontSize: 22, color: "rgba(255,255,255,0.9)", fontVariantNumeric: "tabular-nums" }}>0:{String(secs).padStart(2, "0")}</div>
              <div style={{ position: "relative", flex: 1, height: 8, borderRadius: 8, background: "rgba(255,255,255,0.28)" }}>
                <div style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: `${(progress * 100).toFixed(2)}%`, borderRadius: 8, background: NEXLI.gradient }} />
                <div
                  style={{
                    position: "absolute",
                    left: `${(progress * 100).toFixed(2)}%`,
                    top: 4,
                    width: 20,
                    height: 20,
                    borderRadius: 20,
                    background: "#fff",
                    transform: "translate(-50%, -50%)",
                    boxShadow: "0 2px 8px rgba(0,0,0,0.4)",
                  }}
                />
              </div>
            </div>
          </div>
        </div>
      )}
      {morph > 0 && (
        <div
          style={{
            position: "absolute",
            left: 0,
            right: 0,
            top: CARD_Y,
            display: "flex",
            justifyContent: "center",
            transform: `translateY(-50%) scale(${(0.7 + 0.3 * morph) * pillPress})`,
            opacity: morph,
            filter: morph < 1 ? `blur(${((1 - morph) * 14).toFixed(2)}px)` : undefined,
          }}
        >
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 18,
              padding: "30px 56px",
              borderRadius: 999,
              background: "#fff",
              boxShadow: "0 24px 70px rgba(0,0,0,0.45)",
              fontFamily: TIGHT,
              fontWeight: 800,
              fontSize: button.length > 18 ? 52 : 62,
              letterSpacing: "-0.03em",
              color: NEXLI.ink,
              whiteSpace: "nowrap",
            }}
          >
            {button}
            <span style={{ display: "inline-block", transform: `translateY(${bob}px)`, backgroundImage: NEXLI.gradient, WebkitBackgroundClip: "text", backgroundClip: "text", color: "transparent" }}>↓</span>
          </div>
        </div>
      )}
      {cursorIn > 0 && (
        <div style={{ opacity: cursorIn }}>
          <Cursor x={cx} y={cy} press={press} />
        </div>
      )}
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------- sound

export function cinematicSfx(plan: CinematicPlan): SfxCue[] {
  const cues: SfxCue[] = [];
  for (const s of plan.shots) if (s.whip) cues.push({ at: Math.max(0, s.at - 0.11), src: "whoosh", volume: 0.28 });
  for (const c of plan.cards) {
    if (c.kind === "calendar") {
      cues.push({ at: Math.max(0, c.start - 0.06), src: "swoosh-soft", volume: 0.2 });
      cues.push({ at: c.tapAt - 0.02, src: "click", volume: 0.32 });
      cues.push({ at: c.buttonAt + 0.06, src: "chime", volume: 0.16 });
      cues.push({ at: c.buttonAt + BUTTON_TAP_DELAY - 0.02, src: "click", volume: 0.32 });
      continue;
    }
    cues.push({ at: c.start, src: "pop", volume: 0.22 });
    if (c.kind === "people") for (const at of c.at) cues.push({ at, src: "tick", volume: 0.1 });
    if (c.kind === "counter") {
      c.steps.forEach((s, i) => {
        if (i > 0) cues.push({ at: s.at - 0.05, src: "count", volume: 0.14 });
      });
      const last = c.steps[c.steps.length - 1];
      if (c.steps.length > 1 && last) cues.push({ at: last.at + 0.62, src: "thump", volume: 0.3 });
    }
  }
  return cues.sort((a, b) => a.at - b.at);
}
