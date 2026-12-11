/**
 * The sales call notes template (Dec 8 2026). Marcel: "a template, like a
 * Nexli document, that shows the questions that I'm going to be asking on the
 * calls", narrowed to what he actually asks. Part 1 (the opening) has no notes
 * section; then the sections below; then he makes the offer. Client-safe.
 */

export interface CallSection {
  id: string;
  /** "Part 2" … shown above the title. */
  part: string;
  title: string;
  /** The questions he asks, in order. */
  questions: string[];
  /** A reminder for him (not a question). */
  coach?: string;
  /** Words to say as written (the tie-down). */
  script?: string;
  /** Show the revenue they put in their application here. */
  application?: boolean;
  /** Marcel's only: left out of the copy the prospect gets (the tie-down). Coach notes and scripts are never in it either. */
  internal?: boolean;
  /** Filled in before the call starts (his look at their firm), above the opening. */
  precall?: boolean;
}

export const OPENING = "Part 1 · The opening of the call. No notes needed: build rapport, set the agenda, then into the questions.";

export const SECTIONS: CallSection[] = [
  {
    // Dec 8 2026, Marcel: "pre-call notes, pre-call analysis, before the actual sales call starts".
    // His look at their firm; never in their copy, but Claude reads it for the First impression area.
    id: "precall",
    part: "Before the call",
    title: "First impression",
    internal: true,
    precall: true,
    questions: [
      "How does their website look?",
      "How would a prospect perceive this firm from a first impression?",
      "Does it look like the firm can handle high-value clients?",
      "Do they say they offer tax planning, or is it buried in a long list of services?",
      "How is the experience of sending forms? Do they require paper forms?",
      "How do they send off returns and documents? How professional is it?",
      "Do they look current online, or like a cookie-cutter firm?",
      "Can Google and AI search (ChatGPT) find them and read their site?",
    ],
    coach:
      "Their clients will happily pay an online tax strategist $50,000 for planning their own CPA never offered. Nobody walks in asking \"do you offer tax planning?\" if the site never says it.",
  },
  {
    id: "business",
    part: "Section 1",
    title: "How they get business",
    questions: [
      "How are you currently getting business?",
      "How are you primarily getting new business?",
      "How are you acquiring customers today?",
      "Are you running ads?",
      "What results are you getting from it?",
      // Dec 8 2026 (the method: acquisition is the biggest part; random clients aren't a system).
      "Do you know what a new client costs you, and where your last few clients came from?",
    ],
  },
  {
    id: "revenue",
    part: "Section 2",
    title: "Revenue and growth",
    application: true,
    questions: [
      "Based on the revenue you put in your application, how has that revenue grown over the last year?",
      "Was it a loss compared to last year, or was it growth?",
      // Dec 8 2026 (the method leads with these numbers).
      "Do you count your net new clients each year? How many this year compared to last year?",
      "Are your clients worth more or less to you than last year?",
      "Are you happy with that pace, or do you want to speed that pace up?",
      "Where do you want this firm to be?",
      "Are you okay where you're at, or do you see this business being far more than where it is?",
    ],
  },
  {
    id: "capacity",
    part: "Section 3",
    title: "Capacity",
    questions: [
      "How much more can your team handle?",
      "Can you handle more sales calls?",
      "Who would be handling the sales calls?",
      "Are your calendars too full?",
      "Can you take on more business in terms of scale?",
      // Dec 11 2026 (the funnel recommendation: a team that's tied up shouldn't run a lead magnet funnel).
      "Does anyone have time to call new leads within minutes of them coming in?",
    ],
  },
  {
    id: "services",
    part: "Section 4",
    title: "Services and focus",
    questions: [
      "Are you leveraging high-ticket services and focusing on one client avatar, or focusing on too many things at once?",
      "Are you selling tax planning?",
      "Are you selling CFO services?",
      "What's the most you've saved a client?",
      "Do you currently charge for tax planning services?",
      // Dec 8 2026 (the book of business).
      "Have your existing clients been offered a tax plan?",
    ],
  },
  {
    // Dec 8 2026, Marcel: "Do they have an education process? Are they educating their prospects?"
    // Prospects check everything with ChatGPT: the firm has to be the one teaching them, before price.
    id: "education",
    part: "Section 5",
    title: "How they educate prospects",
    questions: [
      "How are you educating your prospects on what they're buying?",
      "How are you walking them through your process?",
      "Do you have videos on YouTube?",
      "Do you have some sort of educational process?",
      "How do you handle the doubts before they come up: is it legal, could I get audited, is it a scam, I'm fine paying my fair share?",
      // Dec 11 2026 (the funnel recommendation: someone good on camera who already makes content = a webinar).
      "Is anyone at the firm good on camera and already recording content? Could they teach your tax planning process on a webinar?",
    ],
    coach:
      "Prospects show up having asked ChatGPT, and they'll trust it over the CPA: guilty until proven innocent. Planning has to land as an investment, not an expense (would you rather pay $30,000 for a plan or $300,000 to the IRS?), never a promised saving. No price without the why.",
  },
  {
    // Dec 8 2026, Marcel: "the sales process is going to be one of the most important parts".
    id: "sales",
    part: "Section 6",
    title: "Sales process",
    questions: [
      "How are you closing clients?",
      "Are you dealing with them over the phone?",
      "Are you doing Zoom?",
      "How do they sign?",
      "Do you just send them a proposal by email, then email again 2 weeks later, hoping they sign?",
      "How are you getting prospects to close?",
      // Dec 8 2026 (the method: go over every line item on a call).
      "Does anyone go over the engagement letter with them, line by line, before they sign?",
    ],
  },
  {
    id: "picture",
    part: "Section 7",
    title: "The 6-month picture",
    questions: ["Where do you truly want to be in 6 months to a year?"],
    coach:
      "Unpack the true goal, not the basic \"I want to grow 3%\" answer or a limiting-belief picture. Where would they truly want to be: a revenue goal, a lifestyle business goal, whatever it is.",
  },
  {
    id: "tiedown",
    part: "Section 8",
    title: "Tie-down",
    internal: true,
    questions: [],
    script:
      "I'm sure you saw the investment on the library page, but investment aside: you told me that in 6 months you want to be here. Based on what we've shown you leading all the way up to this analysis, do you feel like we can get you there with all of the systems we've incorporated, from the website, the funnel and the automations to the education phases? Do you feel like we can help your firm acquire more tax planning clients?",
  },
];

export const CLOSE = "Then make the offer.";

export const sectionById = (id: string) => SECTIONS.find((s) => s.id === id);

/** The sections the prospect's copy shows (no tie-down). */
export const SHARED_SECTIONS = SECTIONS.filter((s) => !s.internal);
