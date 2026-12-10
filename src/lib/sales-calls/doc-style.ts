/**
 * The Nexli document look for sales call notes (Dec 8 2026, Marcel: "a
 * Nexli-branded document, kind of like my SOP document … leave a blank space
 * for me to write … the same background … the writing … in white"). The
 * constants of the Nexli branded-document system: blue → cyan cover, dark navy
 * pages, cyan section labels, white Syne headings, Outfit body. Client-safe.
 */

export const DOC = {
  blue: "#2563EB",
  cyan: "#06B6D4",
  page: "#0F172A",
  card: "#1E293B",
  deep: "#0A1628",
  body: "#E2E8F0",
  muted: "#94A3B8",
  line: "rgba(148,163,184,0.18)",
} as const;

export const DOC_COVER = `linear-gradient(135deg, ${DOC.blue} 0%, ${DOC.cyan} 100%)`;
export const DISPLAY_FONT = "var(--font-syne), Syne, ui-sans-serif, system-ui, sans-serif";
export const BODY_FONT = "var(--font-outfit), Outfit, ui-sans-serif, system-ui, sans-serif";

/**
 * The prospect documents' headings (Dec 8 2026, Marcel: "can we use the …
 * font that is used on [nexli.net/ai-avatars]? I don't want the font to be
 * hard to read … just for the bottleneck analysis right now"): nexli.net's
 * HEADING (components/math/ui.tsx), Outfit at 800, tight, in place of Syne,
 * whose lowercase reads oddly. The rest of the portal keeps Syne for now.
 */
export const DOC_HEADING = { fontFamily: BODY_FONT, fontWeight: 800, letterSpacing: "-0.03em" } as const;
/** Card titles: Outfit bold at nexli.net's body tracking, like the site's card titles. */
export const DOC_TITLE = { fontFamily: BODY_FONT, fontWeight: 700, letterSpacing: "-0.01em" } as const;
/** nexli.net's body text tracking (app/globals.css). */
export const DOC_BODY_TRACKING = "-0.01em";

/** The prospect page's sticky chip bar under 1280px wide (doc-nav.tsx: py-2 around 30px chips). The demos' pinned bars sit under it on touch screens. */
export const DOC_CHIP_BAR = 46;

/** The inks on the dark page: white first (the default). */
export const INKS = [
  { c: "#FFFFFF", label: "White" },
  { c: "#22D3EE", label: "Cyan" },
  { c: "#FBBF24", label: "Amber" },
  { c: "#FB7185", label: "Rose" },
] as const;
export const HIGHLIGHT = "#FACC15";

/** An ink as it shows on the dark page: anything written in a dark ink (the first version's navy) shows white. */
export function inkOnDark(c: string): string {
  const m = /^#([0-9a-f]{6})/i.exec(c);
  if (!m) return c;
  const n = parseInt(m[1], 16);
  const lum = (0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255;
  return lum < 0.35 ? "#FFFFFF" : c;
}
