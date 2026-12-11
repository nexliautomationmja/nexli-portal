/** Sales call notes: the shapes the page, the API and the prospect's page share (client-safe). */

import { hasFunnelSection } from "@/lib/sales-calls/funnels";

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

/** One area of Nexli's method (methodology.ts), scored from the notes. */
export interface AnalysisArea {
  /** The method area's id. */
  id: string;
  name: string;
  status: import("@/lib/sales-calls/methodology").AreaStatus;
  /** What we heard on the call. */
  heard: string;
  /** What it's costing them. */
  impact: string;
  /** What good looks like for them: the fix. */
  fix: string;
  /** The area in one line, for the short written version (Dec 8 2026). Absent on older analyses (the page uses the first sentence of impact). */
  brief?: string;
}

/** The prospect's Bottleneck Analysis: Claude's draft from the notes, scored against Nexli's method, edited by Marcel, then sent. */
export interface Analysis {
  headline: string;
  intro: string;
  /** What the analysis leads with: their real growth numbers (net new clients, client value, inflation). Absent in the first drafts. */
  lead?: { title: string; body: string };
  /** Nexli's method, area by area (Dec 8 2026). Absent in the first drafts. */
  areas?: AnalysisArea[];
  /** What we heard, area by area (the first drafts, before the method areas). */
  findings?: { title: string; summary: string }[];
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
  /** What working with Nexli includes, the price and the follow-up call at the bottom (offer.ts). Absent = shown. */
  offer?: boolean;
  /**
   * The funnel to run their ads into, for their team (funnels.ts, Dec 11 2026): every funnel's fit, exactly one starred.
   * Absent on analyses from before; null = Marcel took it off. Not in Daniela's voice note, so not in analysisKey() either.
   */
  funnels?: import("@/lib/sales-calls/funnels").FunnelPick[] | null;
}

/**
 * Daniela's voice note (Dec 8 2026, Marcel: "they can view the simple down
 * version with Daniela's voice notes breaking down all of the intricacies …
 * one full voice note of her breaking it down"): Claude writes what she says
 * from the analysis, ElevenLabs speaks it in her voice, and the prospect's page
 * gets a Listen view. One line of the read-along: where it starts in the audio.
 */
export interface VoiceCue {
  /** Seconds into the audio. */
  t: number;
  text: string;
  /** Starts a new paragraph. */
  p?: true;
}

/** Stored on the call (sales_calls.voice_note). */
export interface VoiceNote {
  script: string;
  /** The mp3 in the creative-studio bucket. */
  path: string;
  seconds: number;
  cues: VoiceCue[];
  voiceId: string;
  /** The ElevenLabs model that spoke it (eleven_v4 since Dec 8 2026; absent on the first ones = multilingual v2). */
  model?: string;
  madeAt: string;
  /** analysisKey() of the analysis it was made from: a different key = the analysis changed since. */
  analysisKey: string;
}

/** Which way Daniela's voice is learned from her videos (voice-note.ts): an older clone is learned again on the next voice note. */
export const CLONE_VERSION = 2;

/** What the portal page gets. */
export interface VoiceNoteView {
  script: string;
  seconds: number;
  cues: VoiceCue[];
  madeAt: string;
  analysisKey: string;
  /** Plays it (admin only; a fresh signed link each time). */
  src: string;
}

/** What the prospect's Listen view plays. */
export interface VoicePlayback {
  src: string;
  seconds: number;
  cues: VoiceCue[];
}

/**
 * A fingerprint of what the prospect reads (not Claude's reading of the
 * handwriting or when it was drafted), so the page can tell Marcel when the
 * voice note was made from an older version. Client-safe (no crypto).
 */
export function analysisKey(a: Analysis | null): string {
  if (!a) return "";
  // The offer is in the key only when it's off (Dec 10 2026: her voice note sells only with the offer under it), so keys made with it on didn't change.
  // The funnel only as "it's there" (Dec 11 2026: she points to it below and says how fast Nexli launches it, without naming it); absent, keys are as before.
  const text = JSON.stringify([a.headline, a.intro, a.lead ?? null, a.areas ?? null, a.bottlenecks, a.goal, a.plan, a.closing, ...(a.offer === false ? ["no-offer"] : []), ...(hasFunnelSection(a.funnels) ? ["funnel"] : [])]);
  let h1 = 0x811c9dc5;
  let h2 = 5381;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193);
    h2 = (Math.imul(h2, 33) + c) | 0;
  }
  return `${(h1 >>> 0).toString(36)}${(h2 >>> 0).toString(36)}`;
}

/**
 * The voice note's playback speeds (Dec 10 2026, Marcel: "1.25x is the
 * default, make 1.5 be the next speed and 2x is the highest"). The player
 * starts at the first, and every length shown or said is at that speed.
 */
export const VOICE_SPEEDS = [1.25, 1.5, 2] as const;
export const VOICE_DEFAULT_SPEED = VOICE_SPEEDS[0];

/** "4 min" / "45 sec": how long the recording takes to listen to at `speed` (1.25× unless said). */
export function minutesLabel(seconds: number, speed: number = VOICE_DEFAULT_SPEED): string {
  const s = seconds / speed;
  return s < 90 ? `${Math.max(1, Math.round(s))} sec` : `${Math.round(s / 60)} min`;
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
  /** Daniela's voice note, when one was made. */
  voice: VoiceNoteView | null;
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
