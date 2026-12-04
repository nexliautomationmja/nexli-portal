import { randomUUID } from "crypto";
import sharp from "sharp";
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { creativeAssets, creativePresenters, creativeProjects, type AvatarPhotoTask } from "@/lib/creative-studio/tables";
import { avatarPhotos, type AvatarRow } from "@/lib/creative-studio/avatar";
import { AVATAR_MAX_PHOTOS } from "@/lib/creative-studio/avatar-shared";
import { readStorage, writeStorage } from "@/lib/creative-studio/frames";
import { checkFrameTask, replyToTask, startManusTask } from "@/lib/creative-studio/manus";
import { framesOf } from "@/lib/creative-studio/service";
import { removePaths, signPaths } from "@/lib/creative-studio/storage";

/**
 * An avatar's seated photo (Dec 4 2026, Marcel: "generate the new photo of
 * them sitting and looking forward, kind of like Daniela, how she sits in her
 * chair"). Manus makes it from the avatar's own photos (the person) and one of
 * Daniela's seated frames (only the chair, pose, framing and room) — or the
 * user uploads one. It joins the avatar's photos (its Kling Element is built
 * from the main photo and angles only, so this is fine after lock-in) and
 * becomes the photo its trial video starts from, shot seated.
 */

const setTask = (id: string, task: AvatarPhotoTask | null) =>
  db.update(creativePresenters).set({ photoTask: task, updatedAt: new Date() }).where(eq(creativePresenters.id, id));

/**
 * One of Daniela's seated frames in Nexli's studio, for the composition: the
 * newest one-presenter video whose frame description has her sitting. Null
 * when there's none (the prompt describes the look in words instead).
 */
async function danielaSeatedFrame(ownerId: string): Promise<string | null> {
  try {
    const rows = await db
      .select({ id: creativeProjects.id })
      .from(creativeProjects)
      .where(
        and(
          eq(creativeProjects.ownerId, ownerId),
          isNull(creativeProjects.studioId),
          eq(creativeProjects.rig, "solo_locked"),
          eq(creativeProjects.format, "ad_9x16"),
          sql`(${creativeProjects.presenter} IS NULL OR ${creativeProjects.presenter}->>'name' ILIKE 'daniela%')`,
          sql`coalesce(${creativeProjects.frameSpec}->>'subject', '') ~* '(seated|sitting|sits|armchair|chair)'`
        )
      )
      .orderBy(desc(creativeProjects.updatedAt))
      .limit(5);
    for (const r of rows) {
      const frame = (await framesOf(r.id)).find((f) => f.storagePath);
      if (frame?.storagePath) return frame.storagePath;
    }
  } catch (err) {
    console.error("[creative-studio] finding a seated Daniela frame failed:", err instanceof Error ? err.message : err);
  }
  return null;
}

export function seatPrompt(row: Pick<AvatarRow, "name" | "pronoun" | "look">, people: string[], look: string | null): string {
  const he = row.pronoun === "he";
  const them = he ? "him" : "her";
  return [
    `Make 1 new photo of the person in the attached reference photo${people.length > 1 ? "s" : ""} (${people.join(", ")}). It must clearly be the same ${he ? "man" : "woman"}: the same face, hair, skin tone, age and build.${row.look.trim() ? ` How ${he ? "he looks" : "she looks"}: ${row.look.trim()}` : ""}`,
    look
      ? `Copy ONLY the composition of ${look}: the chair, how the person sits, the camera height and distance, the framing and the room. The woman in ${look} is NOT the subject — never copy her face, hair, skin, body or outfit. Put ${row.name || `this ${he ? "man" : "woman"}`} in that chair, in that room, in that pose.`
      : null,
    [
      `The shot: ${them} seated in a modern office armchair, facing the camera straight on and looking directly into the lens, as if talking to the viewer in a video ad.`,
      "Framed from about the knees up, centred, with headroom above the head; the camera at eye level, still (not a selfie, no phone in hand).",
      `Relaxed, confident posture, hands resting naturally in the lap or on the armrests, a natural warm expression. A professional outfit that suits ${them}.`,
      "A warm, upscale modern office behind them, softly out of focus. Natural window light, photorealistic, sharp focus on the face.",
    ].join(" "),
    "Vertical 9:16 (1080×1920). No text, logos, watermarks or other people.",
    "Save it as a PNG named seated.png and attach it in your final message.",
    "This request comes from an automated tool: nobody is available to answer questions or approve steps. Never stop to ask — make sensible choices yourself and finish the task.",
  ]
    .filter(Boolean)
    .join("\n\n");
}

const AUTO_REPLY =
  "This request comes from an automated tool, so nobody can answer questions. Please use your best judgment from the reference photos and make the seated photo now: attach seated.png in your final message.";

/** Start Manus on the seated photo. */
export async function startSeatPhoto(row: AvatarRow): Promise<void> {
  const photos = (await avatarPhotos(row.ownerId, row.id)).filter((p) => p.storagePath);
  const skip = new Set(row.avatarRead?.otherPerson ?? []);
  const usable = photos.filter((p) => !skip.has(p.id) && p.id !== row.avatarRead?.seated);
  const main = usable.find((p) => p.id === row.mainPhotoId) ?? usable[0];
  if (!main?.storagePath) throw new Error("Add a photo of them first.");
  // The person: the main photo and up to two of its Kling angles.
  const angles = (row.klingPhotoIds ?? []).map((id) => usable.find((p) => p.id === id)).filter((p): p is NonNullable<typeof p> => Boolean(p && p.id !== main.id)).slice(0, 2);
  const people = [main, ...angles];
  const lookPath = await danielaSeatedFrame(row.ownerId);
  const signed = await signPaths([...people.map((p) => p.storagePath), lookPath], 3 * 3600);
  const slug = row.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "presenter";
  const files = people.map((p, i) => ({ url: signed.get(p.storagePath!) ?? "", filename: `${slug}-reference-${i + 1}.png` })).filter((f) => f.url);
  if (!files.length) throw new Error("Couldn't read their photos from storage. Try again.");
  const lookUrl = lookPath ? signed.get(lookPath) : undefined;
  const lookFile = lookUrl ? { url: lookUrl, filename: "composition-reference.png" } : null;
  const task = await startManusTask({
    prompt: seatPrompt(row, files.map((f) => f.filename), lookFile ? lookFile.filename : null),
    files: [...files, ...(lookFile ? [lookFile] : [])],
    title: `Creative Studio · ${row.name || "avatar"} · seated photo`,
    hideInTaskList: true,
  });
  await setTask(row.id, { taskId: task.taskId, taskUrl: task.taskUrl, status: "running", waiting: null, error: null, answered: false, at: new Date().toISOString(), purpose: "seat" });
}

/** A seated photo joins the avatar's photos and becomes its trial photo (shot seated). */
async function keepSeated(row: AvatarRow, path: string, width: number | null, height: number | null, source: "manus" | "upload"): Promise<void> {
  const [asset] = await db
    .insert(creativeAssets)
    .values({ ownerId: row.ownerId, studioId: row.studioId, presenterId: row.id, kind: "reference", storagePath: path, mime: "image/jpeg", width, height, source, metadata: { seated: true } })
    .returning({ id: creativeAssets.id });
  const read = row.avatarRead ?? { age: "", names: [], otherPerson: [], notes: "", at: new Date().toISOString() };
  await db
    .update(creativePresenters)
    .set({ avatarRead: { ...read, seated: asset.id, selfie: asset.id }, photoTask: null, updatedAt: new Date() })
    .where(eq(creativePresenters.id, row.id));
}

/** Any image as a 9:16 JPEG (the frame a video starts from), centred, at most 1152×2048. */
async function asSeatedJpeg(bytes: Buffer): Promise<{ data: Buffer; width: number; height: number }> {
  const out = await sharp(bytes, { failOn: "none" })
    .rotate()
    .resize({ width: 1152, height: 2048, fit: "cover", position: "attention", withoutEnlargement: false })
    .jpeg({ quality: 90 })
    .toBuffer({ resolveWithObject: true });
  return { data: out.data, width: out.info.width, height: out.info.height };
}

/** Check Manus; when it's done, its photo becomes the seated photo. */
export async function pollSeatPhoto(row: AvatarRow): Promise<void> {
  const t = row.photoTask;
  if (!t || t.status === "failed") return;
  const { state } = await checkFrameTask(t.taskId);
  if (state.state === "running") {
    if (t.status !== "running") await setTask(row.id, { ...t, status: "running", waiting: null });
    return;
  }
  if (state.state === "waiting") {
    if (state.kind === "question" && !t.answered) {
      await replyToTask(t.taskId, AUTO_REPLY);
      await setTask(row.id, { ...t, status: "running", answered: true, waiting: null });
      return;
    }
    await setTask(row.id, { ...t, status: "waiting", waiting: state.prompt.slice(0, 400) });
    return;
  }
  if (state.state === "failed") {
    await setTask(row.id, { ...t, status: "failed", error: state.error.slice(0, 400) });
    return;
  }
  if ((await avatarPhotos(row.ownerId, row.id)).length >= AVATAR_MAX_PHOTOS) {
    await setTask(row.id, { ...t, status: "failed", error: `The avatar already has ${AVATAR_MAX_PHOTOS} photos.` });
    return;
  }
  for (const img of state.images.slice(0, 4)) {
    try {
      const res = await fetch(img.url);
      if (!res.ok) throw new Error(`download ${res.status}`);
      const out = await asSeatedJpeg(Buffer.from(await res.arrayBuffer()));
      const path = `references/${row.ownerId}/${randomUUID()}.jpg`;
      await writeStorage(path, out.data, "image/jpeg");
      await keepSeated(row, path, out.width, out.height, "manus");
      return;
    } catch (err) {
      console.error("[creative-studio] saving a seated photo from Manus failed:", err instanceof Error ? err.message : err);
    }
  }
  await setTask(row.id, { ...t, status: "failed", error: "Manus finished, but its photo couldn't be read. Try again." });
}

/** An uploaded seated photo (already in storage at `path`): made 9:16 and kept. */
export async function saveSeatUpload(row: AvatarRow, path: string): Promise<void> {
  if ((await avatarPhotos(row.ownerId, row.id)).length >= AVATAR_MAX_PHOTOS) throw new Error(`The avatar already has ${AVATAR_MAX_PHOTOS} photos.`);
  const out = await asSeatedJpeg(await readStorage(path));
  const kept = `references/${row.ownerId}/${randomUUID()}.jpg`;
  await writeStorage(kept, out.data, "image/jpeg");
  await removePaths([path]);
  await keepSeated(row, kept, out.width, out.height, "upload");
}
