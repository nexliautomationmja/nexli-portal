/**
 * How Nexli analyzes a firm: the Bottleneck Analysis method. Claude scores the
 * prospect's call notes (and Marcel's pre-call look at their firm) against
 * these areas and writes to the principles below. Edit the standards or the
 * principles here and every new analysis follows them. Client-safe.
 *
 * Dec 8 2026 v1: five areas from Nexli's three pillars and the call questions.
 * Dec 8 2026 v2: Marcel's method, in his words ("this is all of the
 * information that they have and that they need to have: a clear-cut plan of
 * action to move forward in their business"): lead with the real growth
 * numbers (net new clients, client value, inflation), the first impression
 * (pre-call), customer acquisition as the biggest part, proposals gone over
 * line by line on a call and never emailed and left, and the book of business
 * as the other path. Then education: prospects check everything with AI, so
 * the firm has to be the one educating them, before price.
 */

export interface MethodArea {
  id: string;
  name: string;
  /** The call sections it's read from. */
  from: string[];
  /** What good looks like: the standard the firm is measured against. */
  good: string;
  /** The label over what we found ("What we heard"; "What we saw" for the pre-call look). */
  heardLabel: string;
}

export const METHOD: MethodArea[] = [
  {
    id: "presence",
    name: "First impression",
    from: ["precall"],
    heardLabel: "What we saw",
    good:
      "The firm looks like it serves high-value clients: a modern website built around the one client it wants, with tax planning named as its own service, not buried in a long list of services (clients don't ask whether you offer planning if you never say it). Forms are filled in and documents uploaded online, never on paper; returns and documents go out through a professional portal; and the site is kept current and well structured, so Google and AI search (ChatGPT and the rest) can read it and recommend the firm.",
  },
  {
    id: "acquisition",
    name: "Client acquisition",
    from: ["business"],
    heardLabel: "What we heard",
    good:
      "A client-acquisition system the firm controls, with a known cost per client (the first question any investor asks: what does a customer cost?) and data on where every client came from. Not only referrals, word of mouth and random one-offs (a directory listing that sends a client who doesn't fit, a Google searcher shopping on price, the odd person who found them on ChatGPT). Ads with pain-point messaging that attract the business owner who pays for planning, fresh creative tested every week without the owner filming, and a premium website and funnel that turn attention into booked calls.",
  },
  {
    id: "growth",
    name: "Revenue and growth",
    from: ["revenue", "picture"],
    heardLabel: "What we heard",
    good:
      "The firm counts its net new clients every year and the value of those clients, so it knows whether it's really growing. It grows faster than inflation (flat is shrinking, because costs rise every year), paced to a goal the owner actually wants, driven by high-ticket planning engagements rather than more tax returns, with a clear number for where the firm should be in 6 to 12 months.",
  },
  {
    id: "capacity",
    name: "Capacity",
    from: ["capacity"],
    heardLabel: "What we heard",
    good:
      "Room on the calendar for more sales calls and more clients, a named person who owns the sales calls, and delivery that doesn't all run through the owner, so new demand turns into revenue instead of overwhelm. Grow at a pace the firm can deliver: scale without breaking the business.",
  },
  {
    id: "offer",
    name: "Offer and focus",
    from: ["services"],
    heardLabel: "What we heard",
    good:
      "Tax planning sold and priced as its own high-ticket service (around $15,000 and up) to one ideal client, business owners, instead of everything for everyone; CFO and advisory work as the next step for those clients; and the firm's biggest savings for a client used as proof of value.",
  },
  {
    id: "book",
    name: "Book of business",
    from: ["services", "revenue", "business"],
    heardLabel: "What we heard",
    good:
      "The existing book of business is working for the firm: every current client who would benefit has been offered a tax plan, the client list is reviewed for who needs planning, and existing clients move onto planning engagements alongside the new clients coming in. The fastest revenue is often the clients the firm already has.",
  },
  {
    // Dec 8 2026, Marcel: "Do they have an education process? Are they educating their prospects?"
    id: "education",
    name: "Education",
    from: ["education"],
    heardLabel: "What we heard",
    good:
      "Prospects are educated before they ever see a price: an education process (videos, a webinar or a library they work through) that walks them through the firm's process and answers the real doubts about tax planning (is it legal, will it trigger an audit, is it a scam, is it too good to be true, \"I'm fine paying my fair share\"), so they arrive trusting the firm instead of fact-checking it. Planning is framed as an investment measured against what they'd otherwise pay in tax, never as an expense and never with a promised saving.",
  },
  {
    id: "sales",
    name: "Sales process",
    from: ["sales"],
    heardLabel: "What we heard",
    good:
      "Every prospect books a call (phone or Zoom) and arrives educated. A proposal is never emailed and left for the prospect to decode: the owner or a trained admin goes over the engagement letter line by line with them on a call, in plain English, answering every question before they sign, because nobody wants to work out tax language on their own (do the thinking for them). It's signed electronically on the call or within 24 hours, payment is collected at signing, follow-up is automatic, and a prospect who says no to the full engagement is offered a smaller next step instead of being lost.",
  },
];

/**
 * Nexli's principles for the analysis, in Marcel's words turned into rules.
 * Claude writes to these; they're never quoted to the prospect as a list.
 */
export const PRINCIPLES = [
  "Lead with the real growth numbers. Does the firm count net new clients year over year, and the value of those clients? If it doesn't, it can't know whether it's growing, and that is the first finding. Down clients, the same number of clients, or the same clients worth less than last year all mean the firm is losing money. A flat firm is losing money too, because inflation raises its costs every year. Use only the figures in the notes or the application; never quote an inflation rate or a number that isn't there.",
  "Customer acquisition is the biggest part. When the firm started at zero, it had to acquire clients; the question is why it stopped. Repeat clients are good, but a firm without a way to acquire clients can't choose its growth. Ask the investor's question: what does a client cost?",
  "Random clients aren't a system. A client from a directory listing who doesn't fit, a searcher shopping on price, the one person who found the firm on ChatGPT: none of it is aggregated, measured or repeatable. A website that isn't kept current, or isn't structured for AI search to read it, leaves the firm invisible where buyers now look.",
  "The first impression decides who walks in. If the firm looks like every other cookie-cutter firm, high-value clients assume it can't serve them, and they happily pay an outside tax strategist tens of thousands of dollars for planning their own CPA never offered. A long list of services is not an offer. Paper forms and unprofessional document delivery say the same thing.",
  "Never email a proposal and hope. A prospect reading an engagement letter alone hits tax language they don't understand, and every unanswered question is a reason to wait. Have the owner or a trained admin go over every line item with them on a call, in plain English. Business owners are sharp in their own field; when it comes to signing, they want the thinking done for them, broken down simply.",
  "Education before price. Prospects arrive well studied, with AI in their pocket, and they'll trust ChatGPT's take on tax planning over the firm's own expertise: the firm is guilty until proven innocent, until it lines up with what they've read. So the firm has to be the one educating them, with a process that walks them through how it works and answers the doubts before they're said out loud (is it legal, could it trigger an audit, is it a scam, too good to be true, \"I'm fine paying my fair share\"). Planning is an investment, not an expense: what the plan costs against what they'd otherwise pay the IRS, never a promised saving. Nobody buys a price without the why. Keep it about their firm, not about anyone's product.",
  "A no isn't the end. When a prospect won't take the full engagement, have a smaller next step ready. And the firm's own book of business is the other path to growth: get existing clients on a tax plan while new planning clients come in.",
  "Grow at a pace the firm can handle: more clients without the capacity to serve them breaks the business.",
];

export type AreaStatus = "in-place" | "needs-work" | "missing" | "not-discussed";

export const STATUS_LABEL: Record<AreaStatus, string> = {
  "in-place": "In place",
  "needs-work": "Needs work",
  missing: "Missing",
  "not-discussed": "Not discussed",
};

export const isStatus = (v: unknown): v is AreaStatus => v === "in-place" || v === "needs-work" || v === "missing" || v === "not-discussed";

export const methodArea = (id: string) => METHOD.find((m) => m.id === id);
