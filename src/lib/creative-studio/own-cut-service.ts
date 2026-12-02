import Anthropic from "@anthropic-ai/sdk";
import { eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { creativeAssets, creativeEdits, creativeProjects, type TranscriptWord } from "@/lib/creative-studio/tables";
import { heardWords, latestEdit } from "@/lib/creative-studio/edit-service";
import {
  cleanFillers,
  cutCaptionWords,
  matchMarks,
  moveOverlays,
  newOwnCut,
  ownCutOf,
  ownLength,
  ownPlateCut,
  ruleFillers,
  sameCut,
  sourceLengthOf,
  type FillerHit,
  type FillerKind,
  type OwnCutInfo,
} from "@/lib/creative-studio/own-cut";
import type { PlateCut } from "@/remotion/cut";
import type { CaptionWord } from "@/remotion/types";

/**
 * Your own video's auto-cut, server side (the Remotion tab): what Scribe heard,
 * the fillers (the rules + Claude), the cut saved on the upload, and that cut
 * put on the video's edit. The maths is in own-cut.ts.
 */

type Project = typeof creativeProjects.$inferSelect;
type Asset = typeof creativeAssets.$inferSelect;

const MODEL = "claude-opus-5-5";

/** Keep the upload's length the browser read (uploads from before Dec 2026 have none stored). */
export async function rememberLength(finalCut: Asset, hint: unknown): Promise<void> {
  if (finalCut.durationMs && finalCut.durationMs > 0) return;
  if (typeof hint !== "number" || !Number.isFinite(hint) || hint <= 0.5 || hint >= 3600) return;
  const ms = Math.round(hint * 1000);
  await db.update(creativeAssets).set({ durationMs: ms }).where(eq(creativeAssets.id, finalCut.id));
  finalCut.durationMs = ms;
}

/** Save the auto-cut on the upload (merged in, nothing else on it is touched). */
export async function saveOwnCut(finalCut: Asset, info: OwnCutInfo): Promise<void> {
  await db
    .update(creativeAssets)
    .set({ metadata: sql`coalesce(${creativeAssets.metadata}, '{}'::jsonb) || ${JSON.stringify({ ownCut: info })}::jsonb` })
    .where(eq(creativeAssets.id, finalCut.id));
  finalCut.metadata = { ...(finalCut.metadata ?? {}), ownCut: info };
}

const FILLER_SYSTEM = `You clean up the transcript of someone talking to camera in a video they made themselves, so the video can be auto-cut to sound cohesive. The words you mark are cut out of the video (audio and picture), so whatever is left must still read and sound like natural, complete sentences.

Mark these (kind in brackets):
- [filler] Hesitation sounds: um, uh, er, erm, ah, hmm, mm. Always.
- [phrase] Filler uses of: like, you know, I mean, so, basically, actually, literally, kind of, sort of, right, okay, well, anyway — ONLY where they carry no meaning ("so, um, today" → cut "so"; "it was like, really good" → cut "like"). Keep them where they mean something ("I like this", "you know the answer", "so that we can", "kind of business", "actually is" when it contrasts).
- [repeat] Stutters and repeated words: "I I think" → cut the first "I"; "we we're" → cut "we"; "the the" → cut one.
- [false_start] An abandoned start the speaker restarts: "we're going to — we've been doing" → cut "we're going to". At most 6 words.

Never mark numbers, names, negations (not, never, don't), or anything that changes the meaning. When unsure, leave it. Never mark more than 6 words in one item. Items must not overlap.

Return each item as the first and last word index (inclusive) and the exact words at those indexes.`;

const FILLER_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["cuts"],
  properties: {
    cuts: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["from", "to", "kind", "words"],
        properties: {
          from: { type: "integer" },
          to: { type: "integer" },
          kind: { type: "string", enum: ["filler", "phrase", "repeat", "false_start"] },
          words: { type: "string" },
        },
      },
    },
  },
} as const;

async function claudeFillers(words: TranscriptWord[]): Promise<FillerHit[]> {
  const numbered = words.map((w, i) => `[${i}]${w.text}`).join(" ");
  const client = new Anthropic({ timeout: 200_000, maxRetries: 1 });
  const params = {
    model: MODEL,
    max_tokens: 16_000,
    system: FILLER_SYSTEM,
    messages: [{ role: "user", content: `The transcript, each word with its index:\n\n${numbered}` }],
    output_config: { effort: "medium", format: { type: "json_schema", schema: FILLER_SCHEMA } },
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
  } as unknown as Parameters<typeof client.beta.messages.stream>[0];
  const message = await client.beta.messages.stream(params).finalMessage();
  if (message.stop_reason === "refusal" || message.stop_reason === "max_tokens") throw new Error(`Claude stopped (${message.stop_reason})`);
  const text = message.content
    .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text")
    .map((b) => b.text)
    .join("");
  const raw = JSON.parse(text) as { cuts?: { from: number; to: number; kind: FillerKind; words: string }[] };
  return matchMarks(raw.cuts ?? [], words);
}

/**
 * The fillers in what Scribe heard: hesitation sounds by rule (always), plus
 * Claude's filler phrases, stutters and false starts. Without Claude (down,
 * or no words), the rules alone.
 */
export async function findFillers(words: TranscriptWord[]): Promise<{ fillers: FillerHit[]; by: OwnCutInfo["by"] }> {
  const rules = ruleFillers(words);
  if (words.length < 3) return { fillers: rules, by: "rules" };
  try {
    const claude = await claudeFillers(words);
    // The rules' single words go first so a hesitation inside one of Claude's items doesn't split it.
    return { fillers: cleanFillers([...claude, ...rules.filter((r) => !claude.some((c) => r.from >= c.from && r.from <= c.to))], words.length), by: "claude" };
  } catch (err) {
    console.error("[creative-studio] finding fillers with Claude failed; using the rules:", err instanceof Error ? err.message : err);
    return { fillers: rules, by: "rules" };
  }
}

/** Hear the upload (if not yet) and find its fillers: a fresh auto-cut at 1.2×, saved on the upload. */
export async function prepareOwnCut(finalCut: Asset): Promise<OwnCutInfo> {
  const words = await heardWords(finalCut);
  const { fillers, by } = await findFillers(words);
  const info = newOwnCut(fillers, by);
  await saveOwnCut(finalCut, info);
  return info;
}

/** The cut, the caption words on it and its length, for an edit of this upload (no auto-cut yet = the whole video). */
export async function ownEditBasis(
  finalCut: Asset,
  opts: { hear: boolean }
): Promise<{ cut: PlateCut | null; words: CaptionWord[]; durationS: number; sourceS: number; heard: TranscriptWord[] }> {
  const meta = (finalCut.metadata ?? {}) as { words?: TranscriptWord[] };
  const heard = opts.hear ? await heardWords(finalCut) : meta.words ?? [];
  const sourceS = sourceLengthOf(finalCut, heard);
  const cut = ownPlateCut(heard, sourceS, ownCutOf(finalCut));
  return { cut, words: heard.length ? cutCaptionWords(heard, cut) : [], durationS: ownLength(cut, sourceS), sourceS, heard };
}

/**
 * Put the upload's auto-cut on its edit (when the newest edit is on this
 * upload, isn't rendering and has another cut): a new version, so Undo
 * brings the old one back. Captions are re-timed from what Scribe heard,
 * graphics move with the moments they were on. Returns whether it did.
 */
export async function applyOwnCut(project: Project, finalCut: Asset): Promise<boolean> {
  const edit = await latestEdit(project.id);
  if (!edit || edit.finalCutAssetId !== finalCut.id || edit.status === "rendering") return false;
  const basis = await ownEditBasis(finalCut, { hear: edit.props.words.length > 0 });
  if (sameCut(edit.props.cut, basis.cut)) return false;
  const info = ownCutOf(finalCut);
  const overlays = moveOverlays(edit.props.overlays, { cut: edit.props.cut ?? null, length: edit.props.durationS }, { cut: basis.cut, length: basis.durationS });
  const { cut: _old, ...rest } = edit.props;
  void _old;
  const removed = info ? info.fillers.filter((f) => !info.keep.includes(f.from)).length : 0;
  // Caption words fixed by hand (they differ from what the old cut gives) are heard again: say so.
  const said = (w: CaptionWord[]) => w.map((x) => x.word).join(" ");
  const fixedByHand = edit.props.words.length > 0 && basis.heard.length > 0 && said(edit.props.words) !== said(cutCaptionWords(basis.heard, edit.props.cut ?? null));
  const what = !basis.cut
    ? "Auto-cut off: the whole video, at normal speed."
    : `Auto-cut: ${removed} filler${removed === 1 ? "" : "s"} out, pauses tightened, ${basis.cut.speed}× — ${clock(basis.sourceS)} → ${clock(basis.durationS)}.`;
  await db.insert(creativeEdits).values({
    projectId: project.id,
    version: edit.version + 1,
    style: edit.style,
    finalCutAssetId: edit.finalCutAssetId,
    props: {
      ...rest,
      durationS: basis.durationS,
      // Captions follow the cut (hand-fixed caption words are heard again).
      words: edit.props.words.length > 0 ? basis.words : [],
      overlays,
      ...(basis.cut ? { cut: basis.cut } : {}),
    },
    notes: `${what}${edit.status === "done" ? " Render again to get the new video." : ""}${fixedByHand ? " Captions were re-timed from what Scribe heard, so redo any caption words you fixed by hand." : ""}`,
    note: null,
  });
  return true;
}

const clock = (s: number) => {
  const t = Math.round(s);
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`;
};
