/**
 * Nexli's own VSLs (Nov 30 2026, Marcel: "Going forward for the VSLs I need
 * you to create them in this framework"): the Nexli VSL framework (v3
 * standard) — vsl-rules.md for the writer, these settings for the cut, the
 * score and the edit. A client firm's VSL, a YouTube Studio chapter and your
 * own landscape video (the Remotion tab; all 16:9) aren't one. Pure and client-safe.
 */

export const isNexliVsl = (p: { format: string; studioId: string | null; youtubeVideoId?: string | null; ownVideo?: boolean }) =>
  p.format === "vsl_16x9" && !p.studioId && !p.youtubeVideoId && !p.ownVideo;

/** "Never speed up the voice": the cut plays at 1×, with the framework's default 0.45 s beat. */
export const VSL_CUT = { speed: 1, gap: 0.45 };

/** About 73 clips, ±20%. */
export const VSL_CLIPS: [number, number] = [58, 88];

/**
 * Who a Nexli VSL speaks to (Nov 30 2026, Marcel: "there will be two
 * audiences. One will be v3 … individuals that are already running ads. The
 * other … individuals that aren't running ads who want … better clients";
 * then "The 3rd is someone who wants better systems … Frame it as do you want
 * to pay with time or money"). Kept on the brief (`brief.vslAudience`);
 * absent = the v3 audience.
 */
export type VslAudience = "running_ads" | "better_clients" | "better_systems" | "all_in_one";

/**
 * Dec 2 2026, the fourth ("my all in one angle"): the owner dealing with a
 * multitude of issues (the firm funds the family's life, growth runs through
 * them, exhausted) who needs to invest in the fix before it becomes a problem;
 * the presenter "knows EXACTLY WHAT THEY'RE GOING THROUGH".
 */
export const VSL_AUDIENCES: { id: VslAudience; label: string; hint: string }[] = [
  { id: "running_ads", label: "Already running ads", hint: "Spending $10K+/mo on Meta · the v3 Agency VSL" },
  { id: "better_clients", label: "Wants better clients", hint: "Not running ads · $1M–$5M+ firms wanting tax-planning clients" },
  { id: "better_systems", label: "Wants better systems", hint: "A client channel that runs without them · time or money" },
  { id: "all_in_one", label: "All in one", hint: "Carrying it all: the firm funds the life, it runs on them, exhausted" },
];

export const isVslAudience = (x: unknown): x is VslAudience => VSL_AUDIENCES.some((a) => a.id === x);

export const vslAudienceOf = (brief: { vslAudience?: string } | null | undefined): VslAudience =>
  isVslAudience(brief?.vslAudience) ? brief.vslAudience : "running_ads";

/** The audience after this one (the video page's switch). */
export const nextVslAudience = (a: VslAudience): VslAudience =>
  VSL_AUDIENCES[(VSL_AUDIENCES.findIndex((x) => x.id === a) + 1) % VSL_AUDIENCES.length].id;

export const vslAudienceLabel = (a: VslAudience) => VSL_AUDIENCES.find((x) => x.id === a)?.label ?? a;

/** The line under vsl-rules.md that tells the writer which of "The two audiences" this VSL is. */
export const VSL_AUDIENCE_LINE: Record<VslAudience, string> = {
  running_ads:
    'AUDIENCE FOR THIS VSL: A · Already running ads (the Agency VSL). Follow "The four audiences" for A: J1, J4, J6 and J8 as v3 writes them. Don\'t use the 1 million to 5 million range.',
  better_clients:
    'AUDIENCE FOR THIS VSL: B · Not running ads yet, wants better clients (the Better Clients VSL). Follow "The four audiences" for B everywhere: J1, the pillars, the ad budget in J3, J4, J6 and J8. Use v3 as the model for the structure, the rhythm and the offer only. Never say or imply they already run ads or already spend money on ads.',
  better_systems:
    'AUDIENCE FOR THIS VSL: C · Wants better systems (the Better Systems VSL). Follow "The four audiences" for C everywhere: J1, the pillars as one system, the ad budget in J3, J4, the time-or-money choice in J6 and J8. Keep time versus money out of the hook. Use v3 as the model for the structure, the rhythm and the offer only. Never assume they run ads or that they don\'t.',
  all_in_one:
    'AUDIENCE FOR THIS VSL: D · All in one, the owner carrying everything (the All-in-One VSL). Follow "The four audiences" for D everywhere: the voice (she knows exactly what they\'re going through), J1, the MIRROR BLOCK that opens J2, the pillars as the way out, the ad budget in J3, J4, the invest-now decision in J6 and J8. Family and money in neutral words, never claimed experience, never a promise that their life or finances improve. Use v3 as the model for the structure, the rhythm and the offer only. Never assume they run ads or that they don\'t.',
};

/** Who-it's-for, as J8 says it, per audience (the score's fix and the rewrite note). */
export const VSL_QUALIFIER: Record<VslAudience, string> = {
  running_ads: "We only work with established C-P-A firms that are already running ads and ready for more advisory work.",
  better_clients: "We work with established C-P-A firms doing 1 million to 5 million plus a year that want better clients.",
  better_systems: "We work with established C-P-A firms doing 1 million to 5 million plus a year that want a system bringing in clients without them.",
  all_in_one: "We work with established C-P-A firms doing 1 million to 5 million plus a year whose owners want the firm to stop running on them.",
};

/**
 * Who a free training (Dec 7 2026) is for, by audience: the same four as the
 * sales VSL, said as who's watching and what they want to learn.
 */
export const TRAINING_AUDIENCE: Record<VslAudience, string> = {
  running_ads:
    "For owners and partners of established U.S. C-P-A firms already spending about ten thousand dollars or more a month on Meta ads: their ads bring leads, not fifteen-thousand-dollar planning engagements, their creative runs dry, and booked prospects arrive cold. Teach what they're missing. Don't use the 1 million to 5 million range.",
  better_clients:
    "For owners of established U.S. C-P-A firms doing 1 million to 5 million plus a year that don't run ads yet and want better clients: business owners who pay for tax planning, fifteen thousand dollars and up, instead of more returns. Ads are new to them: teach the mechanism plainly. Never say or imply they already run ads.",
  better_systems:
    "For owners of established U.S. C-P-A firms doing 1 million to 5 million plus a year whose growth still runs through them (referrals, networking, their own follow-up). Teach the pillars as the parts of one acquisition system that runs without them. Never assume they run ads or that they don't; time versus money stays out of the opening.",
  all_in_one:
    "For owners of established U.S. C-P-A firms doing 1 million to 5 million plus a year who carry everything: the firm looks successful and funds the family's life, it runs on them, they wait on referrals, they're exhausted. Name it calmly and specifically in second person (never claimed experience, family in neutral words), then teach the way out. Never promise their life, time or finances will improve.",
};

/** The framework's edit specification (§8), for Claude's layout of a Nexli VSL's edit. */
export const VSL_EDIT_SPEC = `This is one of Nexli's own VSLs, edited to the Nexli VSL framework (v3):
- Captions on: word-level captions all the way through. No music.
- Minimal cards, only these kinds, never more than one on screen: a contrast card for pillar 1 ("Callout" vs "Pain point", tagged "Example ad line"); a "no filming" card for pillar 2; an "AI avatar" card on the reveal; a three-pillar recap card; the math card, which must read "Illustration only. Results vary. Nexli does not guarantee results."; one card per pricing term with the digits ($10,000/mo minimum · covers the first $100,000 of net attributed revenue · 10% only above $100,000 · ad budget separate, paid to Meta · no separate setup fee); a call-to-action card at the CTA ("See if your firm qualifies").
- An example ad line on screen carries "Example ad copy. Not a client result."
- The last card, at the very end: "Presenter is an AI avatar created by Nexli."
- Lines whose script notes say "Card: …" or "Super: …" get that card. No proof, logos, reviews, client names or results graphics anywhere.`;
