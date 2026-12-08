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
}

export const OPENING = "Part 1 · The opening of the call. No notes needed: build rapport, set the agenda, then into the questions.";

export const SECTIONS: CallSection[] = [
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
    ],
  },
  {
    // Dec 8 2026, Marcel: "the sales process is going to be one of the most important parts".
    id: "sales",
    part: "Section 5",
    title: "Sales process",
    questions: [
      "How are you closing clients?",
      "Are you dealing with them over the phone?",
      "Are you doing Zoom?",
      "How do they sign?",
      "Do you just send them a proposal by email, then email again 2 weeks later, hoping they sign?",
      "How are you getting prospects to close?",
    ],
  },
  {
    id: "picture",
    part: "Section 6",
    title: "The 6-month picture",
    questions: ["Where do you truly want to be in 6 months to a year?"],
    coach:
      "Unpack the true goal, not the basic \"I want to grow 3%\" answer or a limiting-belief picture. Where would they truly want to be: a revenue goal, a lifestyle business goal, whatever it is.",
  },
  {
    id: "tiedown",
    part: "Section 7",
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
