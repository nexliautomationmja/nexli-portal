/** Sales call notes: the shapes the page, the API and the prospect's page share (client-safe). */

/**
 * One pen stroke on a section's writing pad. Points are flattened
 * [x, y, pressure, …]: x and y in pad units (the pad is PAD_WIDTH wide, any
 * height), pressure 0–100.
 */
export interface Stroke {
  /** Colour (hex). */
  c: string;
  /** Width in pad units at full pressure. */
  w: number;
  /** Highlighter: drawn translucent and under the ink. */
  hl?: boolean;
  p: number[];
}

/** The pad's width in its own units (the page scales it to fit). */
export const PAD_WIDTH = 1000;
export const PAD_MIN_HEIGHT = 520;
export const PAD_MAX_HEIGHT = 6000;

export interface SectionNotes {
  /** Typed notes (Apple Pencil Scribble turns handwriting into typing here too). */
  text: string;
  /** Handwriting. */
  ink: Stroke[];
  /** The pad's height in pad units (grows with "More room"). */
  height: number;
}

/** What they put in their application on nexli.net (the site's leads table). */
export interface ApplicationInfo {
  firmName: string | null;
  firmType: string | null;
  website: string | null;
  annualRevenue: string | null;
  goal: string | null;
  problemDuration: string | null;
  budgetRange: string | null;
  timeline: string | null;
  taxSavings: string | null;
}

/** The prospect's Bottleneck Analysis: Claude's draft from the notes, edited by Marcel, then sent. */
export interface Analysis {
  headline: string;
  intro: string;
  /** What we heard, area by area. */
  findings: { title: string; summary: string }[];
  /** The biggest bottlenecks holding the firm back. */
  bottlenecks: { title: string; why: string }[];
  /** Where they want to be (their 6-month picture, in their words). */
  goal: string;
  /** The plan of action. */
  plan: { step: string; detail: string }[];
  closing: string;
  /** What Claude read from the handwriting, section by section (for Marcel to check; never sent). */
  read: { section: string; text: string }[];
  /** When Claude wrote it. */
  draftedAt: string;
}

export interface SentRecord {
  via: "email" | "sms";
  to: string;
  at: string;
}

export interface SalesCallView {
  id: string;
  leadId: string | null;
  name: string;
  email: string | null;
  phone: string | null;
  firm: string | null;
  ghlContactId: string | null;
  application: ApplicationInfo | null;
  notes: Record<string, SectionNotes>;
  analysis: Analysis | null;
  /** The prospect's page (once a link exists). */
  shareUrl: string | null;
  sent: SentRecord[];
  createdAt: string;
  updatedAt: string;
}

export interface SalesCallSummary {
  id: string;
  name: string;
  firm: string | null;
  leadId: string | null;
  /** Sections with anything written. */
  written: number;
  analysis: boolean;
  sentAt: string | null;
  updatedAt: string;
}

export const emptyNotes = (): SectionNotes => ({ text: "", ink: [], height: PAD_MIN_HEIGHT });
