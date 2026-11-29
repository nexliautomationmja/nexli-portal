import { randomUUID } from "crypto";
import sharp from "sharp";
import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { creativeAssets } from "@/lib/creative-studio/tables";
import { askClaude } from "@/lib/creative-studio/script";
import { checkFrameTask, confirmTaskAction, isNotConfirmable, replyToTask, startManusTask, stopTask } from "@/lib/creative-studio/manus";
import { referenceFiles } from "@/lib/creative-studio/photo-ads-service";
import { resolveStudio } from "@/lib/creative-studio/studios";
import { writeStorage } from "@/lib/creative-studio/frames";
import { removePaths, signPaths } from "@/lib/creative-studio/storage";
import { AUDIENCE } from "@/lib/creative-studio/offer-facts";
import type { YoutubeVideo } from "@/lib/youtube-studio/access";

/**
 * YouTube thumbnails with Manus (Nov 29 2026; Marcel: "I mainly use Manus for
 * the thumbnail. I already have a couple of images … as a reference to
 * recreate"). His reference thumbnails are kept once for every video
 * (creative_assets "yt_thumb_ref"); Claude proposes three concepts for the
 * video; each concept is one Manus task that recreates the reference style
 * with the presenter from her photos. A thumbnail is a creative_assets row
 * ("yt_thumb") whose status moves queued → running → (waiting) → done; saved
 * at 1280×720 as a JPEG under YouTube's 2 MB limit. Manus actions are only
 * ever approved on his click; one question gets "use your judgment".
 */

export interface ThumbConcept {
  text: string;
  scene: string;
  look: string;
}

export interface ThumbMeta {
  videoId: string;
  concept: ThumbConcept;
  taskId?: string | null;
  taskUrl?: string | null;
  waiting?: { kind: string; prompt: string; eventId: string | null; key: string } | null;
  answeredKey?: string | null;
  autoReplies?: number;
  note?: string | null;
}

export interface ThumbView {
  id: string;
  status: string;
  concept: ThumbConcept;
  url: string | null;
  error: string | null;
  waiting: ThumbMeta["waiting"];
  taskUrl: string | null;
}

const AUTO_REPLY =
  "This request comes from an automated tool, so nobody can answer questions. Use your best judgment from the brief and the reference images and make the thumbnail now: attach thumbnail.png (1280×720) in your final message.";

// ── His reference thumbnails (workspace-wide) ──

export async function thumbRefs(ownerId: string) {
  const rows = await db
    .select()
    .from(creativeAssets)
    .where(and(eq(creativeAssets.ownerId, ownerId), eq(creativeAssets.kind, "yt_thumb_ref"), isNull(creativeAssets.projectId)))
    .orderBy(desc(creativeAssets.createdAt))
    .limit(8);
  const signed = await signPaths(rows.map((r) => r.storagePath), 3 * 3600);
  return rows.map((r) => ({ id: r.id, url: r.storagePath ? signed.get(r.storagePath) ?? null : null }));
}

/** The presenter's photos for Manus: a saved presenter's own, or Daniela's (Nexli's studio references). */
async function presenterRefs(ownerId: string, presenterId: string | null): Promise<{ url: string; filename: string }[]> {
  if (presenterId) {
    const rows = await db
      .select({ storagePath: creativeAssets.storagePath })
      .from(creativeAssets)
      .where(and(eq(creativeAssets.ownerId, ownerId), eq(creativeAssets.kind, "reference"), eq(creativeAssets.presenterId, presenterId)))
      .orderBy(desc(creativeAssets.createdAt))
      .limit(6);
    const signed = await signPaths(rows.map((r) => r.storagePath), 3 * 3600);
    const urls = rows.map((r) => (r.storagePath ? signed.get(r.storagePath) : undefined)).filter((u): u is string => Boolean(u));
    if (urls.length) return urls.map((url, i) => ({ url, filename: `presenter-reference-${i + 1}.png` }));
  }
  const studio = await resolveStudio(ownerId, "nexli");
  return studio ? (await referenceFiles(ownerId, studio)).map((f, i) => ({ ...f, filename: `presenter-reference-${i + 1}.png` })) : [];
}

// ── Concepts ──

const CONCEPT_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["concepts"],
  properties: {
    concepts: {
      type: "array",
      items: { type: "object", additionalProperties: false, required: ["text", "scene", "look"], properties: { text: { type: "string" }, scene: { type: "string" }, look: { type: "string" } } },
    },
  },
} as const;

/** Three thumbnail concepts for the video (text ≤ 4 words, a scene, a look). */
export async function writeConcepts(video: YoutubeVideo): Promise<ThumbConcept[]> {
  const raw = (await askClaude({
    system: `You plan YouTube thumbnails for Nexli's channel (owners of CPA firms doing ${AUDIENCE.written}). Each concept: "text" is the words on the thumbnail, 4 words or fewer, big and punchy, true to the video, never a promise of results (write "CPA", not C-P-A); "scene" is what the presenter is doing and what's around her in one line; "look" is the framing, expression and colors in one line. Three different angles.`,
    content: [{ type: "text", text: [`Title: ${video.title}`, video.outline?.hook ? `Hook: ${video.outline.hook}` : "", `Chapters: ${(video.outline?.chapters ?? []).map((c) => c.title).join(" · ")}`].filter(Boolean).join("\n") }],
    schema: CONCEPT_SCHEMA,
    maxTokens: 3000,
    effort: "medium",
    refusal: "Claude declined to plan thumbnails.",
    tooLong: "The thumbnail concepts came back too long. Try again.",
    unreadable: "The thumbnail concepts came back unreadable. Try again.",
  })) as { concepts?: ThumbConcept[] };
  return (raw.concepts ?? []).slice(0, 3).map(cleanConcept);
}

export const cleanConcept = (c: Partial<ThumbConcept>): ThumbConcept => ({
  text: String(c.text ?? "").trim().split(/\s+/).slice(0, 6).join(" ").slice(0, 60),
  scene: String(c.scene ?? "").trim().slice(0, 300),
  look: String(c.look ?? "").trim().slice(0, 300),
});

export function thumbnailPrompt(c: ThumbConcept, opts: { styleRefs: number; presenterRefs: number; note?: string | null }): string {
  return [
    "Make one YouTube thumbnail, exactly 1280×720 pixels (16:9), and attach it as thumbnail.png in your final message.",
    opts.styleRefs
      ? `Recreate the style of the attached thumbnail-reference images (${opts.styleRefs}): their layout, framing, typography, colors and energy. Don't copy their people, logos or words.`
      : "Use a bold, high-contrast YouTube style: one face, big type, clean background.",
    opts.presenterRefs ? "The person in it is the woman in the attached presenter-reference photos: keep her recognisably the same person (face, hair, look)." : "",
    `The words on it, exactly and only: "${c.text}". Big, bold, readable on a phone at 160 pixels wide. No other text.`,
    c.scene ? `Scene: ${c.scene}` : "",
    c.look ? `Look: ${c.look}` : "",
    "Keep the bottom-right corner clear (YouTube puts the video length there). No YouTube logos, no play buttons, no borders, no watermarks, no fake UI.",
    opts.note ? `Change from the last try: ${opts.note}` : "",
    "Don't ask questions: use your judgment and make it.",
  ]
    .filter(Boolean)
    .join("\n");
}

// ── Thumbnails ──

const meta = (a: { metadata: unknown }) => (a.metadata ?? {}) as ThumbMeta;
const setThumb = (id: string, patch: { status?: string; error?: string | null; storagePath?: string | null; metadata?: ThumbMeta }) => {
  const { metadata, ...rest } = patch;
  return db
    .update(creativeAssets)
    .set({ ...rest, ...(metadata ? { metadata: metadata as unknown as Record<string, unknown> } : {}) })
    .where(eq(creativeAssets.id, id));
};

export async function thumbsOf(ownerId: string, videoId: string) {
  return db
    .select()
    .from(creativeAssets)
    .where(and(eq(creativeAssets.ownerId, ownerId), eq(creativeAssets.kind, "yt_thumb"), isNull(creativeAssets.projectId), sql`${creativeAssets.metadata}->>'videoId' = ${videoId}`))
    .orderBy(desc(creativeAssets.createdAt));
}

export async function thumbViews(ownerId: string, videoId: string): Promise<ThumbView[]> {
  const rows = await thumbsOf(ownerId, videoId);
  const signed = await signPaths(rows.map((r) => r.storagePath), 6 * 3600);
  return rows.map((r) => ({
    id: r.id,
    status: r.status,
    concept: meta(r).concept,
    url: r.storagePath ? signed.get(r.storagePath) ?? null : null,
    error: r.error,
    waiting: meta(r).waiting ?? null,
    taskUrl: meta(r).taskUrl ?? null,
  }));
}

/** Queue one thumbnail per concept. */
export async function queueThumbs(ownerId: string, video: YoutubeVideo, concepts: ThumbConcept[]): Promise<void> {
  if (concepts.length === 0) return;
  await db.insert(creativeAssets).values(
    concepts.map((c) => ({ ownerId, kind: "yt_thumb", status: "queued", source: "manus", metadata: { videoId: video.id, concept: cleanConcept(c), autoReplies: 0 } as unknown as Record<string, unknown> }))
  );
}

/** Start queued thumbnails on Manus, check running ones, save finished ones. */
export async function advanceThumbs(ownerId: string, video: YoutubeVideo): Promise<void> {
  const rows = await thumbsOf(ownerId, video.id);
  const queued = rows.filter((r) => r.status === "queued");
  if (queued.length) {
    const [style, people] = await Promise.all([refsAsFiles(ownerId), presenterRefs(ownerId, video.presenter?.id ?? null)]);
    for (const t of queued) {
      const [claimed] = await db.update(creativeAssets).set({ status: "starting" }).where(and(eq(creativeAssets.id, t.id), eq(creativeAssets.status, "queued"))).returning({ id: creativeAssets.id });
      if (!claimed) continue;
      const m = meta(t);
      try {
        const task = await startManusTask({
          prompt: thumbnailPrompt(m.concept, { styleRefs: style.length, presenterRefs: people.length, note: m.note }),
          files: [...style, ...people],
          title: "Nexli YouTube Studio · thumbnail",
        });
        await setThumb(t.id, { status: "running", error: null, metadata: { ...m, taskId: task.taskId, taskUrl: task.taskUrl, waiting: null, answeredKey: null, autoReplies: 0 } });
      } catch (err) {
        const message = err instanceof Error ? err.message : "Couldn't start Manus";
        // Manus busy: back in line for the next check.
        await setThumb(t.id, /concurren|too many|limit|rate|busy|429/i.test(message) ? { status: "queued" } : { status: "failed", error: message.slice(0, 400) });
      }
    }
  }
  for (const t of rows.filter((r) => r.status === "running" || r.status === "waiting")) await checkThumb(t);
}

async function refsAsFiles(ownerId: string): Promise<{ url: string; filename: string }[]> {
  return (await thumbRefs(ownerId)).filter((r) => r.url).map((r, i) => ({ url: r.url as string, filename: `thumbnail-reference-${i + 1}.png` }));
}

async function checkThumb(t: typeof creativeAssets.$inferSelect): Promise<void> {
  const m = meta(t);
  if (!m.taskId) return;
  const { state } = await checkFrameTask(m.taskId);
  if (state.state === "running") {
    if (t.status === "waiting") await setThumb(t.id, { status: "running", metadata: { ...m, waiting: null } });
    return;
  }
  if (state.state === "waiting") {
    const key = state.eventId ?? `q:${state.prompt.slice(0, 200)}`;
    if (m.answeredKey === key) return;
    if (state.kind === "question" && (m.autoReplies ?? 0) < 1) {
      await replyToTask(m.taskId, AUTO_REPLY);
      await setThumb(t.id, { metadata: { ...m, autoReplies: (m.autoReplies ?? 0) + 1, answeredKey: key } });
      return;
    }
    await setThumb(t.id, { status: "waiting", metadata: { ...m, waiting: { kind: state.kind, prompt: state.prompt, eventId: state.eventId, key } } });
    return;
  }
  if (state.state === "failed") {
    await setThumb(t.id, { status: "failed", error: state.error.slice(0, 400), metadata: { ...m, waiting: null } });
    return;
  }
  // Done: claim the save so two pages checking at once don't both store it.
  const [claimed] = await db.update(creativeAssets).set({ status: "saving" }).where(and(eq(creativeAssets.id, t.id), inArray(creativeAssets.status, ["running", "waiting"]))).returning();
  if (!claimed) return;
  for (const img of state.images.slice(0, 6)) {
    try {
      const res = await fetch(img.url);
      if (!res.ok) throw new Error(`download ${res.status}`);
      const jpg = await sharp(Buffer.from(await res.arrayBuffer()), { failOn: "none" }).rotate().resize(1280, 720, { fit: "cover", position: "attention" }).jpeg({ quality: 88, mozjpeg: true }).toBuffer();
      const path = `youtube/${m.videoId}/thumbs/${t.id}-${randomUUID().slice(0, 8)}.jpg`;
      await writeStorage(path, jpg, "image/jpeg");
      await removePaths([t.storagePath]);
      await db.update(creativeAssets).set({ status: "done", storagePath: path, mime: "image/jpeg", width: 1280, height: 720, error: null, metadata: { ...m, waiting: null } as unknown as Record<string, unknown> }).where(eq(creativeAssets.id, t.id));
      return;
    } catch (err) {
      console.error("[youtube-studio] saving a thumbnail failed:", err instanceof Error ? err.message : err);
    }
  }
  await setThumb(t.id, { status: "failed", error: "Manus finished, but its image couldn't be read. Try Redo.", metadata: { ...m, waiting: null } });
}

/** His answer, his approval, stop, or redo with a note. Approvals only ever come from his click. */
export async function actOnThumb(
  t: typeof creativeAssets.$inferSelect,
  action: { type: "reply"; text: string } | { type: "allow" } | { type: "stop" } | { type: "redo"; note: string }
): Promise<string | null> {
  const m = meta(t);
  const active = ["running", "waiting", "starting"].includes(t.status);
  if (action.type === "redo") {
    if (m.taskId && active) await stopTask(m.taskId).catch(() => {});
    await setThumb(t.id, { status: "queued", error: null, metadata: { ...m, taskId: null, taskUrl: null, waiting: null, answeredKey: null, autoReplies: 0, note: action.note.trim().slice(0, 600) || null } });
    return null;
  }
  if (action.type === "stop") {
    if (m.taskId && active) await stopTask(m.taskId).catch(() => {});
    await setThumb(t.id, { status: "failed", error: "Stopped.", metadata: { ...m, waiting: null } });
    return null;
  }
  if (t.status !== "waiting" || !m.waiting || !m.taskId) return "Manus isn't waiting on anything for this thumbnail.";
  if (action.type === "reply") {
    const text = action.text.trim().slice(0, 4000);
    if (!text) return "Type an answer first.";
    await replyToTask(m.taskId, text);
  } else {
    if (!m.waiting.eventId) return "There's nothing to approve.";
    try {
      await confirmTaskAction(m.taskId, m.waiting.eventId);
    } catch (err) {
      if (!isNotConfirmable(err)) throw err;
    }
  }
  await setThumb(t.id, { status: "running", metadata: { ...m, waiting: null, answeredKey: m.waiting.key } });
  return null;
}
