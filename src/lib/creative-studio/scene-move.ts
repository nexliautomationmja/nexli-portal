import { eq } from "drizzle-orm";
import { db } from "@/db";
import { creativeClips, creativeProjects, type ClipFields } from "@/lib/creative-studio/tables";
import { clipColumns, clipFieldsOf, derivedClip, framesOf, scenesOf } from "@/lib/creative-studio/service";
import { describeNewScenes, redescribeFrames } from "@/lib/creative-studio/redescribe";
import { describedFor } from "@/lib/creative-studio/remake-shared";

type Project = typeof creativeProjects.$inferSelect;
type Clip = typeof creativeClips.$inferSelect;

export class SceneMoveError extends Error {}

/**
 * Pick the scene a clip is made in, before it goes to Kling (Dec 2 2026).
 * Marcel adds a scene after the script is written and wants to point clips
 * at it without spending credits. A scene the script doesn't describe yet (or
 * every scene, on a script written for one frame) is described by Claude for
 * Kling first, then the clip's frame and prompt follow it. Nothing is sent to
 * Kling, and an approved video stays approved: only which frame the clip
 * starts from changed.
 */
export async function moveClipToScene(project: Project, clip: Clip, frameId: string): Promise<{ project: Project; notes: string }> {
  if (clip.upload) throw new SceneMoveError("That clip is your own video, so it has no scene to pick.");
  if (clip.status === "rendering" || clip.status === "queued") {
    throw new SceneMoveError("That clip is already on Kling. When it's done, use Fix this clip to re-make it in another scene.");
  }
  const slots = scenesOf(project, await framesOf(project.id)).filter((sc): sc is typeof sc & { frameId: string } => Boolean(sc.frameId));
  if (!slots.some((sc) => sc.frameId === frameId)) throw new SceneMoveError("That scene isn't in this video any more. Reload the page and pick again.");
  if ((clip.frameAssetId ?? slots[0]?.frameId) === frameId) return { project, notes: "" };

  let current = project;
  const notes: string[] = [];
  // A scene the script doesn't describe yet: Claude describes it for Kling (a one-frame script gets every scene).
  if (!current.frameSpec?.scenes?.some((sc) => sc.frameId === frameId)) {
    const d = await describeNewScenes(current, [frameId]);
    current = d.project;
    if (d.notes) notes.push(d.notes);
  }
  // Its frame was swapped since it was described: catch the description up first.
  if (!describedFor(current.frameSpec, frameId)) {
    const d = await redescribeFrames(current, [frameId]);
    current = d.project;
    if (d.notes) notes.push(d.notes);
  }

  // Fresh row: describing may have rebuilt every prompt.
  const [fresh] = await db.select().from(creativeClips).where(eq(creativeClips.id, clip.id)).limit(1);
  if (!fresh) throw new SceneMoveError("That clip is gone. Reload the page.");
  // Sent to Kling while Claude was describing the scene: leave it alone (the scene's description is saved).
  if (fresh.status === "rendering" || fresh.status === "queued") {
    throw new SceneMoveError(`Clip ${fresh.idx + 1} went to Kling before the move finished. When it's done, use Fix this clip to re-make it in scene ${slots.findIndex((sc) => sc.frameId === frameId) + 1}.`);
  }
  const fields = clipFieldsOf(fresh);
  // Someone other than the presenter speaks only if they're in the new scene's frame.
  const scene = current.frameSpec?.scenes?.find((sc) => sc.frameId === frameId);
  const speaker = fields.speaker && scene && !scene.people.some((p) => p.position === fields.speaker) ? null : fields.speaker;
  const next: ClipFields = { ...fields, speaker, frameId };
  await db
    .update(creativeClips)
    .set({ ...clipColumns(next), ...derivedClip(current, next), frameAssetId: frameId, updatedAt: new Date() })
    .where(eq(creativeClips.id, clip.id));
  const [updated] = await db.update(creativeProjects).set({ updatedAt: new Date() }).where(eq(creativeProjects.id, project.id)).returning();
  return { project: updated ?? current, notes: notes.join(" ") };
}
