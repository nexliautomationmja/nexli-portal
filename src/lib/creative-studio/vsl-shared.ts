/**
 * Nexli's own VSLs (Nov 30 2026, Marcel: "Going forward for the VSLs I need
 * you to create them in this framework"): the Nexli VSL framework (v3
 * standard) — vsl-rules.md for the writer, these settings for the cut, the
 * score and the edit. A client firm's VSL and a YouTube Studio chapter (also
 * 16:9) aren't one. Pure and client-safe.
 */

export const isNexliVsl = (p: { format: string; studioId: string | null; youtubeVideoId?: string | null }) =>
  p.format === "vsl_16x9" && !p.studioId && !p.youtubeVideoId;

/** "Never speed up the voice": the cut plays at 1×, with the framework's default 0.45 s beat. */
export const VSL_CUT = { speed: 1, gap: 0.45 };

/** About 73 clips, ±20%. */
export const VSL_CLIPS: [number, number] = [58, 88];

/** The framework's edit specification (§8), for Claude's layout of a Nexli VSL's edit. */
export const VSL_EDIT_SPEC = `This is one of Nexli's own VSLs, edited to the Nexli VSL framework (v3):
- Captions on: word-level captions all the way through. No music.
- Minimal cards, only these kinds, never more than one on screen: a contrast card for pillar 1 ("Callout" vs "Pain point", tagged "Example ad line"); a "no filming" card for pillar 2; an "AI avatar" card on the reveal; a three-pillar recap card; the math card, which must read "Illustration only. Results vary. Nexli does not guarantee results."; one card per pricing term with the digits ($10,000/mo minimum · covers the first $100,000 of net attributed revenue · 10% only above $100,000 · ad budget separate, paid to Meta · no separate setup fee); a call-to-action card at the CTA ("See if your firm qualifies").
- An example ad line on screen carries "Example ad copy. Not a client result."
- The last card, at the very end: "Presenter is an AI avatar created by Nexli."
- Lines whose script notes say "Card: …" or "Super: …" get that card. No proof, logos, reviews, client names or results graphics anywhere.`;
