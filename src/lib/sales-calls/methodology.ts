/**
 * How Nexli analyzes a firm (Dec 8 2026, Marcel: the Bottleneck Analysis
 * "will go based off of our methodology and how we analyze a firm, whether or
 * not they're doing the actual things to close clients"). Five areas, each
 * with what good looks like; Claude scores the prospect's notes against them.
 * Drawn from Nexli's three pillars and the system under them (vsl-rules.md,
 * training-rules.md) and the questions Marcel asks on the call. Edit the
 * standards here and every new analysis follows them. Client-safe.
 */

export interface MethodArea {
  id: string;
  name: string;
  /** The call sections it's read from. */
  from: string[];
  /** What good looks like: the standard the firm is measured against. */
  good: string;
}

export const METHOD: MethodArea[] = [
  {
    id: "acquisition",
    name: "Client acquisition",
    from: ["business"],
    good:
      "New planning clients come from a channel the firm controls, not only referrals and word of mouth: ads with pain-point messaging (on Meta the ad does the targeting, so a lived pain attracts the owner who pays for planning, a boring callout attracts people who want a cheap return), fresh creative tested every week without the owner filming, and a premium website and funnel that turn attention into booked calls.",
  },
  {
    id: "growth",
    name: "Revenue and growth",
    from: ["revenue", "picture"],
    good:
      "Growth paced to a goal the owner actually wants, driven by high-ticket planning engagements rather than more tax returns, with a clear number for where the firm should be in 6 to 12 months.",
  },
  {
    id: "capacity",
    name: "Capacity",
    from: ["capacity"],
    good:
      "Room on the calendar for more sales calls and more clients, a named person who owns the sales calls, and delivery that doesn't all run through the owner, so new demand turns into revenue instead of overwhelm.",
  },
  {
    id: "offer",
    name: "Offer and focus",
    from: ["services"],
    good:
      "Tax planning sold and priced as its own high-ticket service (around $15,000 and up) to one ideal client, business owners, instead of everything for everyone; CFO and advisory work as the next step for those clients; and the firm's biggest savings for a client used as proof of value.",
  },
  {
    id: "sales",
    name: "Sales process",
    from: ["sales"],
    good:
      "Every prospect books a call (phone or Zoom) through a booking flow and arrives educated (an education library they work through before the call, so they show up like a referral). The call follows a clear structure, the engagement letter is presented on the call and signed electronically while it's live or within 24 hours, payment is collected at signing, and follow-up is automatic, never a proposal emailed and a check-in two weeks later.",
  },
];

export type AreaStatus = "in-place" | "needs-work" | "missing" | "not-discussed";

export const STATUS_LABEL: Record<AreaStatus, string> = {
  "in-place": "In place",
  "needs-work": "Needs work",
  missing: "Missing",
  "not-discussed": "Not discussed",
};

export const isStatus = (v: unknown): v is AreaStatus => v === "in-place" || v === "needs-work" || v === "missing" || v === "not-discussed";
