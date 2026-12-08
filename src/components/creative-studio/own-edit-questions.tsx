"use client";

import { useState } from "react";
import type { ProjectDetail } from "@/lib/creative-studio/service";
import type { CreativeFormat } from "@/lib/creative-studio/tables";
import type { EditStyle } from "@/remotion/types";
import type { ScreenLayout } from "@/remotion/screen";
import { NUM_FONT } from "@/components/engagement-launch-pad/styles";
import { CTA_CLASSES } from "@/components/launch-pad";
import { Chip } from "@/components/creative-studio/canvas";
import { isCreatorStyle, NEW_STYLES, type NewStyle } from "@/lib/creative-studio/edit-styles";
import { TITLE_MAX } from "@/lib/creative-studio/edit-text";
import { offsetWords } from "@/components/creative-studio/own-screen-card";

/**
 * Your own video's edit, asked step by step (Dec 7 2026, Marcel: "ask much
 * more detailed questions on how I want the video edited"): your screen
 * recording (how and when it shows), old way or new way, the style, and the
 * details — captions, title, how many graphics, the ending, anything else.
 * The answers become one edit/start request (OwnStart).
 */

export interface OwnStart {
  style: EditStyle;
  format: CreativeFormat;
  /** The old way with nothing more asked: captions and the title, no Claude. */
  quick?: { title: string; captions: boolean };
  instruction?: string;
  title?: { mode: "none" } | { mode: "write" } | { mode: "text"; text: string };
  screen: { layout: ScreenLayout; when: "all" | "writing" } | null;
  captions?: boolean;
  graphics?: Graphics;
  cta?: boolean;
  /** What the page says while it's made. */
  busy: { label: string; detail?: string };
}

type Graphics = "plenty" | "some" | "few" | "none";

const LAYOUTS: { id: ScreenLayout; label: string; blurb: string; words: string }[] = [
  { id: "corner", label: "Me in the corner", blurb: "The screen big, you in a bubble in the corner.", words: "with you in the corner" },
  { id: "side", label: "Side by side", blurb: "The screen on one side, you in a column beside it.", words: "side by side with you" },
  { id: "screen", label: "Screen only", blurb: "Just the screen while it shows; your voice carries on.", words: "on its own" },
];

/** The new way's styles, described for your own video (you're on camera, not Daniela). */
const OWN_BLURBS: Record<NewStyle, string> = {
  cinematic: "Two-tone captions over you, a wide and a close camera with motion-blur whips, frosted-glass cards, a calendar that turns into the button.",
  keynote: "Kinetic captions and punch-ins on you, then bright full-screen slides tilted in 3D: huge numbers and charts that build as you say them.",
  mix: "Cinematic over you (captions, camera whips, glass cards, the calendar button) with Keynote's full-screen slides for the numbers.",
  comparison: "Cinematic's look for a this-vs-that video: a card for each side above your head, each one movable and sizable, the calendar button on your chest.",
};

const GRAPHICS: { id: Graphics; label: string; words: string }[] = [
  { id: "plenty", label: "Plenty", words: "Use plenty of graphics: a card or slide wherever a number, a list or a big idea is worth seeing." },
  { id: "some", label: "Some", words: "" },
  { id: "few", label: "A few", words: "Keep graphics sparse: only the two or three strongest moments get a card or slide." },
  { id: "none", label: "None", words: "No cards and no slides at all." },
];

export function OwnEditQuestions({
  detail,
  disabled,
  onStart,
}: {
  detail: ProjectDetail;
  disabled: boolean;
  onStart: (s: OwnStart) => void;
}) {
  const p = detail.project;
  const latest = detail.edits[detail.edits.length - 1];
  const screen = detail.screen;
  const lastScreen = latest?.props?.screen;
  const writingReady = Boolean(screen?.activity.writing);
  const hasWriting = Boolean(screen?.activity.writing?.length);

  // 1 · The screen recording.
  const [useScreen, setUseScreen] = useState(Boolean(screen?.sync));
  const [layout, setLayout] = useState<ScreenLayout>(lastScreen?.spans[0]?.layout ?? "corner");
  const [when, setWhen] = useState<"all" | "writing">(lastScreen?.when ?? "writing");
  // 2 · Old way or new way.
  const [way, setWay] = useState<"new" | "old" | null>(null);
  // 3 · The style (the new way).
  const [style, setStyle] = useState<NewStyle>(() => (latest && isCreatorStyle(latest.style) ? latest.style : "cinematic"));
  // 4 · The details.
  const [format, setFormat] = useState<CreativeFormat>(latest?.props?.format ?? p.format);
  const vertical = format !== "vsl_16x9";
  const [captions, setCaptions] = useState(latest?.props ? latest.props.overlays.captions !== false : true);
  const [title, setTitle] = useState(latest?.props?.overlays.title?.text ?? "");
  const [claudeTitle, setClaudeTitle] = useState(false);
  const [graphics, setGraphics] = useState<Graphics>("some");
  const [cta, setCta] = useState(true);
  const [ctaText, setCtaText] = useState("Book your call");
  const [extra, setExtra] = useState("");

  const screenAsk = screen?.sync && useScreen ? { layout, when: when === "writing" && hasWriting ? ("writing" as const) : ("all" as const) } : null;
  const screenWords = screenAsk ? ` Your screen recording shows ${LAYOUTS.find((l) => l.id === layout)!.words}${screenAsk.when === "writing" ? " while you write" : " the whole time"}.` : "";

  function go() {
    if (way === "new") {
      const words = [
        GRAPHICS.find((g) => g.id === graphics)!.words,
        cta ? `End on the closing call to action; its button says exactly "${ctaText.trim() || "Book your call"}".` : "No closing call to action at the end (no calendar, no button).",
        extra.trim(),
      ]
        .filter(Boolean)
        .join(" ");
      const label = NEW_STYLES.find((s) => s.id === style)!.label;
      onStart({
        style,
        format,
        instruction: words,
        // The Instagram-style title goes on vertical videos only.
        title: !vertical ? { mode: "none" } : claudeTitle ? { mode: "write" } : title.trim() ? { mode: "text", text: title.trim() } : { mode: "none" },
        screen: screenAsk,
        captions,
        graphics,
        cta,
        busy: {
          label: `Claude is planning the ${label} edit…`,
          detail: `Beat by beat: the camera, ${captions ? "the captions, " : ""}${graphics === "none" ? "" : style === "keynote" ? "the slides, " : style === "mix" ? "the cards and slides, " : "the cards, "}the sound.${screenWords} ${
            vertical ? "About a minute." : "A minute or two (a long video is planned in parts, side by side)."
          }`,
        },
      });
      return;
    }
    // The old way: captions and the title as typed (no Claude) — or with anything more asked, Claude builds it.
    const t = title.replace(/\s+/g, " ").trim();
    if (extra.trim() || claudeTitle) {
      onStart({
        style: "custom",
        format,
        instruction: `${captions ? "Captions on" : "No captions"}${
          claudeTitle ? ", and one title banner on for the whole video, written from what's said" : t ? `, and the title “${t}” on for the whole video` : ", and no title"
        }.${extra.trim() ? ` ${extra.trim()}` : " Nothing else."}`,
        screen: screenAsk,
        busy: { label: "Claude is building your edit…", detail: extra.trim() ? `“${extra.trim()}”` : "Captions and a title written from what's said." },
      });
      return;
    }
    onStart({
      style: "custom",
      format,
      quick: { title: t, captions },
      screen: screenAsk,
      busy: { label: captions ? "Making your captions…" : "Putting your edit together…", detail: captions ? "Scribe listens to your video for the words and their timing. Under a minute for most videos." : undefined },
    });
  }

  const ready = way === "new" || (way === "old" && (captions || title.trim() || claudeTitle || extra.trim() || screenAsk));
  let n = 0;
  const step = () => ++n;

  return (
    <div className="space-y-4">
      {/* 1 · The screen recording */}
      {screen && (
        <Question n={step()} title="Your screen recording">
          {!screen.sync ? (
            <p className="text-sm text-amber-200">Line it up with your video first (under “Your screen recording” above), then it can go in the edit.</p>
          ) : (
            <div className="space-y-3">
              <p className="text-xs text-neutral-400">It {offsetWords(screen.sync.offsetS)}, and plays in sync with you through the auto-cut.</p>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {[...LAYOUTS, { id: "off" as const, label: "Leave it out", blurb: "Just you, as recorded." }].map((l) => {
                  const on = l.id === "off" ? !useScreen : useScreen && layout === l.id;
                  return (
                    <button
                      key={l.id}
                      type="button"
                      onClick={() => {
                        if (l.id === "off") setUseScreen(false);
                        else {
                          setUseScreen(true);
                          setLayout(l.id);
                        }
                      }}
                      aria-pressed={on}
                      className={`rounded-2xl border p-2.5 text-left transition ${on ? "border-violet-400/70 bg-violet-500/15" : "border-white/10 bg-white/[0.03] hover:border-violet-400/40"}`}
                    >
                      {l.id !== "off" && <LayoutMock layout={l.id} vertical={vertical} />}
                      <p className="mt-1.5 text-xs font-bold text-white">{l.label}</p>
                      <p className="mt-0.5 text-[11px] leading-snug text-neutral-400">{l.blurb}</p>
                    </button>
                  );
                })}
              </div>
              {useScreen && (
                <div className="flex flex-wrap items-center gap-2 text-xs text-neutral-400">
                  When
                  <Toggle
                    value={when}
                    onChange={setWhen}
                    options={[
                      { id: "writing", label: "Only while I'm writing", disabled: !hasWriting },
                      { id: "all", label: "The whole video" },
                    ]}
                  />
                  {!writingReady && <span className="text-neutral-500">Still finding when you&apos;re writing…</span>}
                  {writingReady && !hasWriting && <span className="text-neutral-500">No writing found, so the whole video.</span>}
                </div>
              )}
            </div>
          )}
        </Question>
      )}

      {/* 2 · Old way or new way */}
      <Question n={step()} title="Old way or new way?">
        <div className="grid gap-2 sm:grid-cols-2">
          {(
            [
              { id: "new", label: "The new way", blurb: "Cinematic, Keynote or Mix: kinetic captions, camera moves, cards and slides, sound." },
              { id: "old", label: "The old way", blurb: "Clean captions and a title. Add anything else in your own words." },
            ] as const
          ).map((w) => (
            <button
              key={w.id}
              type="button"
              onClick={() => setWay(w.id)}
              aria-pressed={way === w.id}
              className={`rounded-2xl border p-3 text-left transition ${way === w.id ? "border-cyan-400/70 bg-cyan-500/15" : "border-white/10 bg-white/[0.03] hover:border-cyan-400/40 hover:bg-white/[0.06]"}`}
            >
              <div className="flex flex-wrap items-center gap-1.5">
                <p className="text-sm font-bold text-white">{w.label}</p>
                {w.id === "new" && <Chip tone="blue">New</Chip>}
              </div>
              <p className="mt-1 text-xs leading-relaxed text-neutral-400">{w.blurb}</p>
            </button>
          ))}
        </div>
      </Question>

      {/* 3 · The style (new way) */}
      {way === "new" && (
        <Question n={step()} title="Which style?">
          <div className="grid gap-2 sm:grid-cols-2">
            {NEW_STYLES.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setStyle(s.id)}
                aria-pressed={style === s.id}
                className={`rounded-2xl border p-3 text-left transition ${style === s.id ? "border-cyan-400/70 bg-cyan-500/15" : "border-white/10 bg-white/[0.03] hover:border-cyan-400/40"}`}
              >
                <p className="text-sm font-bold text-white">{s.label}</p>
                <p className="mt-1 text-[11px] leading-relaxed text-neutral-400">{OWN_BLURBS[s.id]}</p>
              </button>
            ))}
          </div>
        </Question>
      )}

      {/* 4 · The details */}
      {way && (
        <Question n={step()} title="The details">
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-neutral-400">
              <span className="inline-flex items-center gap-2">
                Frame
                <Toggle
                  value={format}
                  onChange={setFormat}
                  options={[
                    { id: "vsl_16x9", label: "Wide 16:9" },
                    { id: "ad_9x16", label: "Vertical 9:16" },
                  ]}
                />
              </span>
              <span className="inline-flex items-center gap-2">
                Captions
                <Toggle
                  value={captions ? "on" : "off"}
                  onChange={(v) => setCaptions(v === "on")}
                  options={[
                    { id: "on", label: "On" },
                    { id: "off", label: "Off" },
                  ]}
                />
              </span>
            </div>

            {(way === "old" || vertical) && (
              <div>
                <label className="block text-[10px] font-black uppercase tracking-[0.16em] text-neutral-400" htmlFor="own-q-title">
                  {way === "new" ? "Instagram-style title" : "Title"}
                </label>
                <input
                  id="own-q-title"
                  value={title}
                  maxLength={TITLE_MAX}
                  disabled={claudeTitle}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder={claudeTitle ? "Claude writes it from what you say" : "Leave it empty for no title"}
                  className="mt-1 w-full rounded-xl border border-white/10 bg-black/30 px-3 py-2.5 text-base text-white placeholder:text-neutral-500 focus:border-cyan-400/50 focus:outline-none disabled:opacity-60 sm:text-sm"
                />
                <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-[11px] text-neutral-400">
                  <label className="inline-flex min-h-8 cursor-pointer items-center gap-2">
                    <input type="checkbox" checked={claudeTitle} onChange={(e) => setClaudeTitle(e.target.checked)} className="h-4 w-4 accent-cyan-400" />
                    Let Claude write it
                  </label>
                  <span style={NUM_FONT}>
                    {title.length}/{TITLE_MAX}
                  </span>
                </div>
              </div>
            )}

            {way === "new" && (
              <>
                <div className="flex flex-wrap items-center gap-2 text-xs text-neutral-400">
                  {style === "keynote" ? "Slides" : style === "mix" ? "Cards and slides" : "Cards"}
                  <Toggle value={graphics} onChange={setGraphics} options={GRAPHICS.map((g) => ({ id: g.id, label: g.label }))} />
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs text-neutral-400">
                  Ending
                  <Toggle
                    value={cta ? "cta" : "none"}
                    onChange={(v) => setCta(v === "cta")}
                    options={[
                      { id: "cta", label: "A button to book a call" },
                      { id: "none", label: "No call to action" },
                    ]}
                  />
                  {cta && (
                    <input
                      value={ctaText}
                      maxLength={22}
                      onChange={(e) => setCtaText(e.target.value)}
                      aria-label="The button's words"
                      className="min-h-8 w-44 rounded-full border border-white/10 bg-black/30 px-3 text-base text-white focus:border-cyan-400/50 focus:outline-none sm:text-xs"
                    />
                  )}
                </div>
              </>
            )}

            <div>
              <label className="block text-[10px] font-black uppercase tracking-[0.16em] text-neutral-400" htmlFor="own-q-extra">
                Anything else? <span className="font-semibold normal-case tracking-normal text-neutral-500">(optional)</span>
              </label>
              <textarea
                id="own-q-extra"
                value={extra}
                onChange={(e) => setExtra(e.target.value)}
                rows={2}
                placeholder={way === "new" ? "e.g. Punch in when I say $15,000. Keep it calm in the first 30 seconds." : "e.g. Zoom in when I say $15,000. A card “3 steps” at 1:20."}
                className="mt-1 w-full resize-none rounded-xl border border-white/10 bg-black/30 px-3 py-2 text-base text-white placeholder:text-neutral-500 focus:border-cyan-400/50 focus:outline-none sm:text-sm"
              />
            </div>
          </div>
        </Question>
      )}

      {way && (
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" onClick={go} disabled={disabled || !ready} className={`${CTA_CLASSES} disabled:opacity-50`}>
            Make my edit
          </button>
          <span className="text-xs text-neutral-500">You watch it in the live preview before anything renders, and can change anything after.</span>
        </div>
      )}
    </div>
  );
}

function Question({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-3 sm:p-4">
      <p className="mb-2.5 flex items-center gap-2 text-sm font-bold text-white">
        <span className="flex h-6 w-6 items-center justify-center rounded-full bg-cyan-500/20 text-[11px] font-black text-cyan-200" style={NUM_FONT}>
          {n}
        </span>
        {title}
      </p>
      {children}
    </div>
  );
}

function Toggle<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: { id: T; label: string; disabled?: boolean }[] }) {
  return (
    <span className="inline-flex flex-wrap rounded-full border border-white/10 bg-black/30 p-0.5">
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          onClick={() => onChange(o.id)}
          disabled={o.disabled}
          aria-pressed={value === o.id}
          className={`min-h-8 rounded-full px-3 text-xs font-bold disabled:opacity-40 ${value === o.id ? "bg-cyan-500 text-[#04121f]" : "text-neutral-300 hover:text-white"}`}
        >
          {o.label}
        </button>
      ))}
    </span>
  );
}

/** The three looks, drawn small: the screen (light) and you (violet). */
export function LayoutMock({ layout, vertical }: { layout: ScreenLayout; vertical: boolean }) {
  const W = vertical ? 54 : 96;
  const H = vertical ? 96 : 54;
  const screen = "#e5e7eb";
  const me = "#8b5cf6";
  return (
    <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} className="rounded-md bg-[#0b1020]" aria-hidden="true">
      {vertical ? (
        layout === "side" ? (
          <>
            <rect x="4" y="12" width="46" height="34" rx="3" fill={screen} />
            <rect x="4" y="50" width="46" height="40" rx="3" fill={me} />
          </>
        ) : layout === "corner" ? (
          <>
            <rect x="4" y="14" width="46" height="34" rx="3" fill={screen} />
            <rect x="32" y="62" width="18" height="22" rx="3" fill={me} />
          </>
        ) : (
          <rect x="4" y="26" width="46" height="34" rx="3" fill={screen} />
        )
      ) : layout === "side" ? (
        <>
          <rect x="4" y="5" width="56" height="40" rx="3" fill={screen} />
          <rect x="64" y="4" width="28" height="46" rx="3" fill={me} />
        </>
      ) : layout === "corner" ? (
        <>
          <rect x="10" y="4" width="56" height="40" rx="3" fill={screen} />
          <rect x="72" y="28" width="20" height="22" rx="3" fill={me} />
        </>
      ) : (
        <rect x="20" y="4" width="56" height="40" rx="3" fill={screen} />
      )}
    </svg>
  );
}
