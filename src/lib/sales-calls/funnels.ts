/**
 * Which funnel the firm should run its ads into (Dec 11 2026, Marcel: "if
 * they are going to run an ad, it should give them the best type of funnel to
 * run based off of their team … We'll have one that's starred that would work
 * best. Typically, we recommend the call funnel"). Claude picks from these for
 * each analysis, by the rules below; Marcel can change any pick before it's
 * sent. Edit the funnels or the rules here and every new analysis follows
 * them. Names follow nexli.net's ROAS calculator (lib/roas-calc.ts there).
 * Not in Daniela's voice note. Client-safe.
 */

export type FunnelId = "call" | "webinar" | "magnet";

export interface Funnel {
  id: FunnelId;
  name: string;
  /** How a prospect moves through it, step by step. */
  flow: string[];
  /** What it takes from the firm's team. */
  needs: string;
}

export const FUNNELS: Funnel[] = [
  {
    id: "call",
    name: "Call funnel",
    flow: ["Your ad", "A short video", "They qualify", "They book a call on your calendar"],
    needs: "Someone to take the calls that get booked. Nobody has to chase leads.",
  },
  {
    id: "webinar",
    name: "Webinar funnel",
    flow: ["Your ad", "They register", "They watch your training", "They book a call"],
    needs: "Someone at the firm who's good on camera and can teach the tax planning process.",
  },
  {
    id: "magnet",
    name: "Lead magnet funnel",
    flow: ["Your ad", "A free guide", "Your team calls them", "They book a call"],
    needs: "Someone with time to call every new lead within minutes, before they go cold.",
  },
];

/** Marcel's rules for picking, turned into instructions for Claude. */
export const FUNNEL_RULES = [
  "The call funnel is the default and usually the starred one: prospects book themselves, so the team only shows up to calls that are booked.",
  "Star the webinar funnel instead when the notes show a founder, an admin or someone on the team who is good on camera, is already recording content (videos, YouTube, social) and knows how to educate prospects on the tax planning process. Then the call funnel is worth testing next to it. Someone comfortable on camera who isn't recording yet: the webinar is worth testing, not starred.",
  "Don't recommend the lead magnet funnel when the team is tied up (full calendars, at capacity, nobody free to take calls): every lead has to be called and talked into booking, and leads that wait go cold. It's worth testing only when the notes show someone with time to call new leads fast. Never star it.",
];

/** How each funnel fits this firm: the starred one (exactly one), worth testing, or not for now. */
export type FunnelFit = "best" | "test" | "skip";

export interface FunnelPick {
  id: FunnelId;
  fit: FunnelFit;
  /** Why, for their team (1–2 sentences). A "skip" without a reason isn't shown to them. */
  why: string;
}

export const FIT_LABEL: Record<FunnelFit, string> = { best: "★ Best fit", test: "Worth testing", skip: "Not for now" };

export const funnelById = (id: string) => FUNNELS.find((f) => f.id === id);
export const isFunnelId = (v: unknown): v is FunnelId => FUNNELS.some((f) => f.id === v);
const isFit = (v: unknown): v is FunnelFit => v === "best" || v === "test" || v === "skip";

/**
 * The picks, checked: every funnel once, in catalog order, and exactly one
 * starred (the first "best" wins; none = the call funnel). Undefined when
 * there's nothing usable (an analysis without the section).
 */
export function cleanFunnels(raw: unknown, max = 600): FunnelPick[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const got = raw.filter((x): x is Record<string, unknown> => Boolean(x) && typeof x === "object");
  if (!got.length) return undefined;
  const picks: FunnelPick[] = FUNNELS.map((f) => {
    const x = got.find((g) => g.id === f.id);
    return { id: f.id, fit: x && isFit(x.fit) ? x.fit : "skip", why: typeof x?.why === "string" ? x.why.trim().slice(0, max) : "" };
  });
  const star = picks.find((p) => p.fit === "best") ?? picks.find((p) => p.id === "call")!;
  return picks.map((p) => (p === star ? { ...p, fit: "best" } : p.fit === "best" ? { ...p, fit: "test" } : p));
}

/** In the order the page shows them: the starred one, worth testing, not for now. */
export function orderedPicks(picks: FunnelPick[]): FunnelPick[] {
  const rank: Record<FunnelFit, number> = { best: 0, test: 1, skip: 2 };
  return [...picks].sort((a, b) => rank[a.fit] - rank[b.fit] || FUNNELS.findIndex((f) => f.id === a.id) - FUNNELS.findIndex((f) => f.id === b.id));
}

/** What the prospect sees: the starred one, the ones worth testing, and "not for now" only with a reason. */
export const shownPicks = (picks: FunnelPick[] | null | undefined) => orderedPicks(picks ?? []).filter((p) => p.fit !== "skip" || p.why.trim());

/** The analysis shows the funnel section (it has a starred funnel). */
export const hasFunnelSection = (picks: FunnelPick[] | null | undefined) => shownPicks(picks).some((p) => p.fit === "best");
