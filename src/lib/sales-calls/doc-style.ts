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
