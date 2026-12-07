import type { creativeAssets, TranscriptWord } from "@/lib/creative-studio/tables";
import { ACTIVITY_STEP, writingStretches } from "@/lib/creative-studio/screen-sync";
import type { ScreenCorner } from "@/remotion/screen";

/**
 * Your own video's screen recording as stored (creative_assets kind
 * screen_video, Dec 7 2026) and as the page sees it. No server-only
 * imports, so the project page's detail can use it (screen-service.ts does
 * the work).
 */

type Asset = typeof creativeAssets.$inferSelect;

export const SCREEN_KIND = "screen_video";

export interface ScreenSync {
  /** The moment of your camera video (seconds) the recording's first frame was recorded at. */
  offsetS: number;
  by: "voice" | "hand";
  /** By voice: how many three-word runs agreed. */
  matched?: number;
  at: string;
}

export interface ScreenMeta {
  filename?: string;
  sizeBytes?: number;
  /** What Scribe heard in it ([] = nothing: no sound, or no talking). */
  words?: TranscriptWord[];
  sync?: ScreenSync;
  /** Why it couldn't be lined up by voice (then it's lined up by hand). Null once it is. */
  syncNote?: string | null;
  /** How much the picture changes, every ACTIVITY_STEP seconds, by the window it was measured in ("0", "90", …). */
  activityParts?: Record<string, number[]>;
  activityError?: string | null;
  /** Where your face is in your camera video (fractions), for your window. */
  me?: { x: number; y: number };
  corner?: ScreenCorner;
}

export const screenMeta = (a: Asset) => (a.metadata ?? {}) as ScreenMeta;

/** Its length in seconds (as the browser read it at upload). */
export const screenLength = (a: Asset) => (a.durationMs ?? 0) / 1000;

/** Seconds of the screen recording measured per request (a few at a time, from the page). */
export const ACTIVITY_WINDOW_S = 90;

/** Where each window starts. */
export const activityWindows = (lengthS: number) => Array.from({ length: Math.max(1, Math.ceil(lengthS / ACTIVITY_WINDOW_S)) }, (_, i) => i * ACTIVITY_WINDOW_S);

/** The change scores for the whole recording once every window is measured (null until then), and how far along it is. */
export function activityOf(a: Asset): { scores: number[] | null; done: number; total: number } {
  const lengthS = screenLength(a);
  const parts = screenMeta(a).activityParts ?? {};
  const windows = activityWindows(lengthS);
  const done = windows.filter((w) => Array.isArray(parts[String(w)])).length;
  if (done < windows.length || lengthS <= 0) return { scores: null, done, total: windows.length };
  const scores: number[] = new Array(Math.ceil(lengthS / ACTIVITY_STEP) + 1).fill(0);
  for (const w of windows) {
    const base = Math.round(w / ACTIVITY_STEP);
    parts[String(w)].forEach((s, j) => {
      if (base + j < scores.length) scores[base + j] = s;
    });
  }
  return { scores, done, total: windows.length };
}

/** How much writing was found (for the page): the stretches in the screen recording's own seconds. */
export function writingFound(screen: Asset): { start: number; end: number }[] | null {
  const { scores } = activityOf(screen);
  return scores ? writingStretches(scores, ACTIVITY_STEP, screenLength(screen)) : null;
}

/** Your screen recording for the page. */
export function screenView(a: Asset, url: (path: string | null) => string | null) {
  const m = screenMeta(a);
  const { done, total } = activityOf(a);
  return {
    id: a.id,
    url: url(a.storagePath),
    filename: m.filename ?? "screen recording",
    width: a.width ?? null,
    height: a.height ?? null,
    lengthS: screenLength(a),
    sizeBytes: m.sizeBytes ?? null,
    /** Lined up with your video: the moment of your video (seconds) it starts at, and how. Null until it is. */
    sync: m.sync ?? null,
    /** Why it couldn't be lined up by voice (line it up by hand). */
    syncNote: m.syncNote ?? null,
    /** Scribe has listened to it (by voice tried). */
    heard: Array.isArray(m.words),
    /** Finding when you're writing: windows measured (by start second) of all of them, and the stretches once done. */
    activity: {
      windows: activityWindows(screenLength(a)),
      measured: Object.keys(m.activityParts ?? {}).map(Number),
      done,
      total,
      error: m.activityError ?? null,
      writing: writingFound(a),
    },
    me: m.me ?? null,
    corner: m.corner ?? null,
    uploadedAt: a.createdAt.toISOString(),
  };
}

export type ScreenView = ReturnType<typeof screenView>;
