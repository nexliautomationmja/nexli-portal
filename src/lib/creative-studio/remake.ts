import { eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { creativeClips, creativeProjects, type ClipFields } from "@/lib/creative-studio/tables";
import { clipColumns, clipFieldsOf, clipsOf, derivedClip, framesOf, scenesOf, scriptInputFor } from "@/lib/creative-studio/service";
import { rewriteClip } from "@/lib/creative-studio/script";
import { reactionInputFor, readySource, rewriteReactionClip } from "@/lib/creative-studio/reaction";
import { describeNewScenes, redescribeFrames } from "@/lib/creative-studio/redescribe";
import { describedFor, framesToRedescribe } from "@/lib/creative-studio/remake-shared";
import { submitClips, type SubmitReport } from "@/lib/creative-studio/render";

/**
 * Re-make clips that already have a take (Nov 2026): after a new frame, or
 * just because. Frames whose description is still the old frame's are
 * re-described first (lines kept), each old take is kept in the clip's
 * history, and the clips go to Kling again from the frame they use now.
 * The single-clip "Fix this clip" redo goes through here too.
 *
 * `frameId` (Dec 2026): a clip made in the wrong scene is re-made in another
 * of the video's scenes, from that scene's frame and description (Claude
 * describes the scene first when the script doesn't yet).
 */

type Project = typeof creativeProjects.$inferSelect;
type Clip = typeof creativeClips.$inferSelect;

export class RemakeError extends Error {}

/** One clip's redo: the old take into its history, a new version, ready to send. */
export function resetColumns(project: Project, clip: Clip, fields: ClipFields) {
  const hadTake = Boolean(clip.klingTaskId || clip.videoAssetId);
  const previous = hadTake
    ? [
        ...(clip.previous ?? []),
        {
          version: clip.version,
          klingTaskId: clip.klingTaskId,
          videoAssetId: clip.videoAssetId,
          frameId: clip.takeFrameId ?? clip.frameAssetId,
          line: clip.line,
          cues: clip.cues,
          status: clip.status,
          error: clip.error,
          at: new Date().toISOString(),
        },
      ]
    : clip.previous ?? [];
  return {
    ...clipColumns(fields),
    ...derivedClip(project, fields),
    // A redo stays in its scene (the frame the clip uses now), unless it was moved to another one.
    frameAssetId: fields.frameId ?? clip.frameAssetId,
    version: hadTake ? clip.version + 1 : clip.version,
    previous,
    klingTaskId: null,
    videoAssetId: null,
    takeFrameId: null,
    status: "draft",
    error: null,
    updatedAt: new Date(),
  };
}

export async function remakeClips(
  token: string,
  project: Project,
  chosen: Clip[],
  opts: { note?: string; line?: string; cues?: string; frameId?: string | null } = {}
): Promise<{ report: SubmitReport; notes: string }> {
  if (chosen.length === 0) throw new RemakeError("Pick the clips to re-make.");
  const own = chosen.find((c) => c.upload);
  if (own) {
    throw new RemakeError(`Clip ${own.idx + 1} is your own video, so it can't be made on Kling. Trim it in the auto-cut, or remove it and add another.`);
  }
  if (chosen.some((c) => c.status === "rendering" || c.status === "queued")) {
    throw new RemakeError(chosen.length === 1 ? "That clip is already rendering." : "Some of those clips are still rendering. Wait for them first.");
  }
  // Another scene: it must be one of this video's scenes, and one Kling has a description of.
  const moveTo = opts.frameId && chosen.some((c) => c.frameAssetId !== opts.frameId) ? opts.frameId : null;
  // Its number in story order (as Claude and the page count scenes).
  let sceneNumber = 0;
  if (moveTo) {
    const slots = scenesOf(project, await framesOf(project.id)).filter((sc) => sc.frameId);
    const at = slots.findIndex((sc) => sc.frameId === moveTo);
    if (at < 0) throw new RemakeError("That scene isn't in this video any more. Reload the page and pick again.");
    sceneNumber = at + 1;
  }
  let current = project;
  let notes = "";
  // A scene the script doesn't describe yet (added after it was written, or a one-frame script): Claude describes it for Kling first.
  if (moveTo && !project.frameSpec?.scenes?.some((sc) => sc.frameId === moveTo)) {
    const d = await describeNewScenes(project, [moveTo]);
    current = d.project;
    notes = d.notes;
  }
  // A new frame: Claude describes it before anything goes to Kling (lines kept).
  // Moving to another scene: only that scene matters (re-described first when its frame was swapped since).
  const stale = moveTo
    ? describedFor(current.frameSpec, moveTo)
      ? []
      : [moveTo]
    : framesToRedescribe(current.frameSpec, chosen);
  if (stale.length) {
    const d = await redescribeFrames(current, stale);
    current = d.project;
    notes = [notes, d.notes].filter(Boolean).join(" ");
  }
  const ids = chosen.map((c) => c.id);
  const all = await clipsOf(project.id);
  const fresh = all.filter((c) => ids.includes(c.id));

  // A moved clip plays in its new scene; the rest stay where they are.
  const sceneOf = (clip: Clip) => moveTo ?? clip.frameAssetId ?? null;
  const moved = (clip: Clip) => Boolean(moveTo && clip.frameAssetId !== moveTo);
  const newScene = moveTo ? current.frameSpec?.scenes?.find((sc) => sc.frameId === moveTo) ?? null : null;
  // In its new scene, someone other than the presenter speaks only if they're in that scene's frame.
  const fitSpeaker = (clip: Clip, f: ClipFields): ClipFields =>
    moved(clip) && newScene && f.speaker && !newScene.people.some((p) => p.position === f.speaker) ? { ...f, speaker: null } : f;

  const reset: Clip[] = [];
  for (const clip of fresh) {
    let fields: ClipFields = fitSpeaker(clip, {
      ...clipFieldsOf(clip),
      ...(opts.line?.trim() ? { line: opts.line.trim().slice(0, 2000) } : {}),
      ...(typeof opts.cues === "string" ? { cues: opts.cues.slice(0, 2000) } : {}),
      frameId: sceneOf(clip),
    });
    // "What should change?" on one clip: Claude adjusts its line or cue first.
    const note = opts.note?.trim();
    if (note && fresh.length === 1) {
      const instruction = [
        `${note} (This clip already rendered on Kling; fix it with a targeted change to the line or a pronunciation cue, per the framework's redo pattern.)`,
        moved(clip) ? `It now plays in scene ${sceneNumber} instead of the scene it was in: keep it in scene ${sceneNumber} and make its action fit that scene's frame.` : "",
      ]
        .filter(Boolean)
        .join(" ");
      const index = all.findIndex((c) => c.id === clip.id);
      // A moved clip: Claude reads the script with it already in its new scene.
      const seen = all.map((c) => (c.id === clip.id && moved(clip) ? { ...clipFieldsOf(c), frameId: moveTo, speaker: fields.speaker } : clipFieldsOf(c)));
      const ready = current.reaction ? await readySource(current) : null;
      if (ready && "error" in ready) throw new RemakeError(ready.error);
      const rewritten = ready
        ? await rewriteReactionClip({ input: await reactionInputFor(current, ready.source), frame: current.frameSpec, clips: seen, index, instruction })
        : await rewriteClip({ input: await scriptInputFor(current, "change"), frame: current.frameSpec, clips: seen, index, instruction });
      // The prompt is built for the clip's scene (where it is now, or the one picked), whatever Claude says.
      // A clip on screen stays on its line (the edit shows it over the fixed take).
      fields = fitSpeaker(clip, { ...rewritten.clip, frameId: sceneOf(clip), ...(clip.show ? { show: clip.show } : {}) });
    }
    const [updated] = await db.update(creativeClips).set(resetColumns(current, clip, fields)).where(eq(creativeClips.id, clip.id)).returning();
    reset.push(updated);
  }
  const report = await submitClips(token, current, reset);
  return { report, notes };
}

/** This project's clips by id (all of them, or null when one isn't this project's). */
export async function clipsById(projectId: string, ids: string[]): Promise<Clip[] | null> {
  const unique = [...new Set(ids.filter((id) => /^[0-9a-f-]{36}$/i.test(id)))];
  if (unique.length === 0 || unique.length !== new Set(ids).size) return null;
  const rows = await db.select().from(creativeClips).where(inArray(creativeClips.id, unique));
  if (rows.length !== unique.length || rows.some((r) => r.projectId !== projectId)) return null;
  return rows.sort((a, b) => a.idx - b.idx);
}
