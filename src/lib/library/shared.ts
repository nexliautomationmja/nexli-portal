/**
 * The educational library in the portal (Dec 1 2026, Marcel: "tracks activity
 * of when someone books, I get to see how they get through our educational
 * library"). nexli.net/educational-library writes library_progress and
 * library_events (the site owns them); the portal shows them on the Pipeline
 * and texts him about them. Pure and client-safe.
 */

export interface OpenQuestion {
  id: string;
  title: string;
}

/** A Pipeline card's chip: the % once they've opened it, "Not opened" before. */
export interface CallPrep {
  opened: boolean;
  progress: number;
  lastSeenAt: string | null;
}

export interface LibraryEventView {
  type: string;
  label: string | null;
  topic: string | null;
  value: number | null;
  at: string;
}

export interface LibraryDetail {
  /** False until the site's tables exist (or they can't be read). */
  available: boolean;
  /** This lead has opened the library. */
  found: boolean;
  progress: number;
  answered: number;
  total: number;
  openQuestions: OpenQuestion[];
  angle: string | null;
  firstOpenedAt: string | null;
  lastSeenAt: string | null;
  videos: { label: string; topic: string | null; at: string }[];
  events: LibraryEventView[];
  /** Made-up data on the local dev server (LIBRARY_FIXTURES=1). */
  fixture?: boolean;
}

export const EMPTY_DETAIL: LibraryDetail = {
  available: false,
  found: false,
  progress: 0,
  answered: 0,
  total: 0,
  openQuestions: [],
  angle: null,
  firstOpenedAt: null,
  lastSeenAt: null,
  videos: [],
  events: [],
};

export function eventText(e: LibraryEventView): string {
  const label = e.label?.trim();
  switch (e.type) {
    case "opened":
      return "Opened the library";
    case "video_seen":
      return e.topic === "price" ? `Watched the price video${label ? `: ${label}` : ""}` : `Watched ${label ? `“${label}”` : "a video"}`;
    case "question_answered":
      return `Ticked ${label ? `“${label}”` : "a question"}`;
    case "ready":
      return "Reached 100% call prep";
    case "click":
      return `Clicked ${label ? `“${label}”` : "a button"}`;
    default:
      return label || e.type;
  }
}
