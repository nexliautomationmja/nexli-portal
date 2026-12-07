import { and, desc, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { creativeAssets, type StoredScreen, type TranscriptWord } from "@/lib/creative-studio/tables";
import { signPaths } from "@/lib/creative-studio/storage";
import { transcribeUrl } from "@/lib/creative-studio/transcribe";
import { heardWords } from "@/lib/creative-studio/edit-service";
import { sampleFrames } from "@/lib/creative-studio/screen-frames";
import { ACTIVITY_STEP, changeScore, matchOffset, wholeSpan, writingSpans } from "@/lib/creative-studio/screen-sync";
import { ACTIVITY_WINDOW_S, activityOf, SCREEN_KIND, screenLength, screenMeta, type ScreenMeta, type ScreenSync } from "@/lib/creative-studio/screen-meta";
import type { ScreenLayout, ScreenTrack } from "@/remotion/screen";

export { ACTIVITY_WINDOW_S, activityOf, activityWindows, SCREEN_KIND, screenLength, screenMeta, type ScreenMeta, type ScreenSync } from "@/lib/creative-studio/screen-meta";

/**
 * Your own video's screen recording, server side (the Remotion tab, Dec 7
 * 2026): the upload (creative_assets kind screen_video), lining it up with
 * your camera video by voice, finding when you're writing, and the track an
 * edit stores. The maths is in screen-sync.ts; the drawing in
 * remotion/components/ScreenStage.tsx.
 */

type Asset = typeof creativeAssets.$inferSelect;


/** The project's screen recording (the newest, if it was replaced). */
export async function screenOf(projectId: string): Promise<Asset | null> {
  const [a] = await db
    .select()
    .from(creativeAssets)
    .where(and(eq(creativeAssets.projectId, projectId), eq(creativeAssets.kind, SCREEN_KIND)))
    .orderBy(desc(creativeAssets.createdAt))
    .limit(1);
  return a ?? null;
}

/** Merge fields into its metadata (nothing else on it is touched). */
export async function mergeScreenMeta(a: Asset, patch: Partial<ScreenMeta>): Promise<void> {
  await db
    .update(creativeAssets)
    .set({ metadata: sql`coalesce(${creativeAssets.metadata}, '{}'::jsonb) || ${JSON.stringify(patch)}::jsonb` })
    .where(eq(creativeAssets.id, a.id));
  a.metadata = { ...(a.metadata ?? {}), ...patch };
}

// ---------------------------------------------------------------- by voice

/**
 * Line it up by what you said: Scribe hears both (your camera video is
 * usually heard already, for its auto-cut), and the words vote. Without a
 * clear answer (no sound in the screen recording), a note says so and it's
 * lined up by hand on the page.
 */
export async function syncByVoice(screen: Asset, finalCut: Asset): Promise<{ sync: ScreenSync | null; note: string | null }> {
  const meta = screenMeta(screen);
  const [camera, heard] = await Promise.all([heardWords(finalCut), meta.words ? Promise.resolve(meta.words) : hearScreen(screen)]);
  if (!meta.words) await mergeScreenMeta(screen, { words: heard });
  const match = matchOffset(camera, heard);
  if (!match) {
    const note =
      heard.length < 6
        ? "I couldn't hear you in the screen recording (it was probably recorded without the microphone), so line it up by hand."
        : camera.length < 6
          ? "I couldn't hear you in your camera video, so line it up by hand."
          : "What you said in the two recordings didn't line up clearly, so line it up by hand.";
    await mergeScreenMeta(screen, { syncNote: note });
    return { sync: null, note };
  }
  const sync: ScreenSync = { offsetS: match.offsetS, by: "voice", matched: match.matched, at: new Date().toISOString() };
  await mergeScreenMeta(screen, { sync, syncNote: null });
  return { sync, note: null };
}

/** What Scribe hears in the screen recording ([] when it has no sound or no talking). */
async function hearScreen(screen: Asset): Promise<TranscriptWord[]> {
  if (!screen.storagePath) return [];
  const url = (await signPaths([screen.storagePath], 3600)).get(screen.storagePath);
  if (!url) return [];
  try {
    // Never read whole on the server (it can be 3 GB): by its link only.
    return (await transcribeUrl(url, () => Promise.reject(new Error("by link only")))).words;
  } catch (err) {
    console.warn("[creative-studio] hearing the screen recording failed (treated as no sound):", err instanceof Error ? err.message : err);
    return [];
  }
}

// ---------------------------------------------------------------- writing

/**
 * Measure one window of the screen recording: ffmpeg reads it by its link,
 * twice a second, small and gray, and each sample is compared with the one
 * before. Saved under the window's start (windows measured side by side
 * don't overwrite each other).
 */
export async function measureActivityWindow(a: Asset, from: number): Promise<void> {
  if (!a.storagePath) throw new Error("The screen recording is missing");
  const lengthS = screenLength(a);
  if (lengthS <= 0) throw new Error("The screen recording's length is unknown. Upload it again.");
  const url = (await signPaths([a.storagePath], 3600)).get(a.storagePath);
  if (!url) throw new Error("Couldn't read the screen recording from storage");
  // One sample before the window, to compare its first one with.
  const start = from > 0 ? from - ACTIVITY_STEP : 0;
  const length = Math.min(ACTIVITY_WINDOW_S, lengthS - from) + (from > 0 ? ACTIVITY_STEP : 0);
  const frames = await sampleFrames(url, start, length);
  const scores: number[] = [];
  for (let j = from > 0 ? 1 : 0; j < frames.length; j++) {
    scores.push(j === 0 ? 0 : Math.round(changeScore(frames[j - 1], frames[j]) * 1e5) / 1e5);
  }
  const key = String(from);
  await db
    .update(creativeAssets)
    .set({
      metadata: sql`jsonb_set(coalesce(${creativeAssets.metadata}, '{}'::jsonb) || jsonb_build_object('activityParts', coalesce(${creativeAssets.metadata} -> 'activityParts', '{}'::jsonb)), ${`{activityParts,${key}}`}::text[], ${JSON.stringify(scores)}::jsonb, true)`,
    })
    .where(eq(creativeAssets.id, a.id));
}

// ---------------------------------------------------------------- the edit's track

export type ScreenWhen = "all" | "writing";
export interface ScreenChoice {
  layout: ScreenLayout;
  when: ScreenWhen;
}

const LAYOUTS: ScreenLayout[] = ["corner", "side", "screen"];
export function screenChoiceOf(v: unknown): ScreenChoice | null {
  if (!v || typeof v !== "object") return null;
  const x = v as { layout?: unknown; when?: unknown };
  const layout = LAYOUTS.includes(x.layout as ScreenLayout) ? (x.layout as ScreenLayout) : null;
  if (!layout) return null;
  return { layout, when: x.when === "writing" ? "writing" : "all" };
}

/**
 * The screen recording's track for an edit of your camera video (cameraS
 * long, before any auto-cut). Throws with what to do when it isn't ready
 * (not lined up yet; still finding the writing). `note` explains a fallback.
 */
export function screenTrackFor(screen: Asset, cameraS: number, choice: ScreenChoice): { track: StoredScreen; note: string } {
  const meta = screenMeta(screen);
  if (!meta.sync) throw new Error("Line up your screen recording with your video first (under “Your screen recording”).");
  const lengthS = screenLength(screen);
  if (lengthS <= 0) throw new Error("Your screen recording's length is unknown. Upload it again.");
  const aspect = screen.width && screen.height ? Math.round((screen.width / screen.height) * 10_000) / 10_000 : 16 / 9;
  const base = {
    screenId: screen.id,
    aspect,
    offsetS: meta.sync.offsetS,
    lengthS,
    ...(meta.corner ? { corner: meta.corner } : {}),
    ...(meta.me ? { me: meta.me } : {}),
  };
  const whole = wholeSpan(meta.sync.offsetS, lengthS, cameraS, choice.layout);
  if (!whole.length) throw new Error("Your screen recording and your video don't overlap with this sync. Check the line-up under “Your screen recording”.");
  if (choice.when === "all") return { track: { ...base, spans: whole, when: "all" }, note: "" };
  const { scores, done, total } = activityOf(screen);
  if (!scores) {
    throw new Error(
      meta.activityError
        ? `Finding when you're writing failed (${meta.activityError}). Pick “The whole video”, or try again from “Your screen recording”.`
        : `Still finding when you're writing (${done} of ${total} parts done). Try again in a minute, or pick “The whole video”.`
    );
  }
  const spans = writingSpans(scores, meta.sync.offsetS, lengthS, cameraS, choice.layout);
  if (!spans.length) {
    return { track: { ...base, spans: whole, when: "all" }, note: " I couldn't see any writing in the screen recording, so it shows for the whole video." };
  }
  return { track: { ...base, spans, when: "writing" }, note: "" };
}

/** The track as Remotion takes it: the screen recording freshly signed. */
export async function signedScreen(stored: StoredScreen, seconds: number): Promise<ScreenTrack> {
  const [a] = await db.select().from(creativeAssets).where(eq(creativeAssets.id, stored.screenId)).limit(1);
  const src = a?.storagePath ? (await signPaths([a.storagePath], seconds)).get(a.storagePath) : undefined;
  if (!src) throw new Error("The screen recording in this edit was removed or replaced. Start the edit again to use the one on the page.");
  const { screenId: _id, when: _when, ...track } = stored;
  void _id;
  void _when;
  return { ...track, src };
}
