/**
 * Brand logos in the captions (Dec 7 2026, Marcel: "when a business or brand
 * is mentioned (for example, Meta), their logo pulls up in the captions …
 * Instagram … Panda Express"). Pure: shared by the portal and Remotion.
 *
 * Claude lists the brands a video names and the words it names them with;
 * each logo is a small image kept in the edit itself (a data URI), so a
 * render never waits on a link. The rig matches the words as the captions
 * read them, so a caption fix or a new cut needs nothing redone.
 */

export interface BrandLogo {
  /** The brand as it's known ("Panda Express"). */
  name: string;
  /** The ways the video says it, as the captions read ("Meta", "IG"): any of them shows the logo. */
  match: string[];
  /** The logo: a small image as a data URI. Null = none found yet (nothing shows until one's uploaded). */
  src: string | null;
  /** One of Meta's own brands (Meta, Facebook, Instagram, WhatsApp, Messenger, Threads): Meta's ad rules need its approval for their logos. */
  meta?: boolean;
  /** Left out of this edit. */
  off?: boolean;
}

/** A word as matching sees it: lower case, letters and digits only, a possessive dropped ("Meta's" → "meta"). */
export function logoToken(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/['’]s$/, "")
    .replace(/[^a-z0-9&]/g, "");
}

/**
 * For each caption word that starts a brand's mention, the logo to show with
 * it (by the word's index). Brands left out or without a logo show nothing;
 * a longer name wins over a shorter one at the same word ("Panda Express"
 * over "Panda").
 */
export function logoCues(words: { word: string; display?: string }[], logos: BrandLogo[] | undefined): Map<number, string> {
  const out = new Map<number, string>();
  const live = (logos ?? []).filter((l) => l.src && !l.off);
  if (!live.length || !words.length) return out;
  const phrases = live
    .flatMap((l) => l.match.map((m) => ({ src: l.src!, tokens: m.split(/\s+/).map(logoToken).filter(Boolean) })))
    .filter((p) => p.tokens.length > 0)
    .sort((a, b) => b.tokens.length - a.tokens.length);
  const tokens = words.map((w) => logoToken(w.display ?? w.word));
  let i = 0;
  while (i < tokens.length) {
    const hit = phrases.find((p) => p.tokens.every((t, k) => tokens[i + k] === t));
    if (hit) {
      out.set(i, hit.src);
      i += hit.tokens.length;
    } else i++;
  }
  return out;
}
