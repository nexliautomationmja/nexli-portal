import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { creativeProjects } from "@/lib/creative-studio/tables";
import { loadProject, notFound, requireStudioAdmin } from "@/lib/creative-studio/access";
import { framesOf, projectDetail, replaceScript, scenesOf, scriptInputFor } from "@/lib/creative-studio/service";
import { claudeError, generateScript } from "@/lib/creative-studio/script";
import { cleanFormatRig } from "@/lib/creative-studio/validate";
import { presenterForStudio } from "@/lib/creative-studio/presenters";
import { generateReactionScript, markReactionWritten, reactionInputFor, readySource } from "@/lib/creative-studio/reaction";
import { markMediaWritten, readyMedia } from "@/lib/creative-studio/media";
import { generateOnscreenScript, onscreenInputFor } from "@/lib/creative-studio/onscreen";
import { pinFrameSpec, pinnedFrameSpec } from "@/lib/youtube-studio/pins";

// A full VSL script (30–50 clips) can take a couple of minutes.
// A Nexli VSL (the VSL framework, about 73 clips) can take Claude several minutes.
export const maxDuration = 800;

type Ctx = { params: Promise<{ projectId: string }> };

/**
 * Write the script from the frame + what you said the video is about.
 * Body: { direction, format } — format is the only question ("ad or VSL?").
 * Claude reads the presenter setup (solo / selfie / duo / trio) from the frame.
 */
export async function POST(req: NextRequest, { params }: Ctx) {
  const access = await requireStudioAdmin();
  if (!access.ok) return access.response;
  let project = await loadProject(access.ownerId, (await params).projectId);
  if (!project) return notFound();
  const body = (await req.json().catch(() => null)) as { direction?: string; format?: string } | null;

  if (body && (typeof body.direction === "string" || body.format)) {
    const direction = typeof body.direction === "string" ? body.direction.slice(0, 6000) : project.brief?.direction ?? "";
    const { format } = cleanFormatRig(body.format ?? project.format, project.rig);
    const [updated] = await db
      .update(creativeProjects)
      .set({ brief: { ...project.brief, direction }, format, updatedAt: new Date() })
      .where(eq(creativeProjects.id, project.id))
      .returning();
    project = updated;
  }
  // A reaction video or a video to recreate can go without: Claude decides the take from the video.
  if (!project.reaction && project.media?.mode !== "recreate" && !project.brief?.direction?.trim() && !project.brief?.oldBelief?.trim()) {
    return NextResponse.json({ error: "Tell it what the video is about first." }, { status: 400 });
  }

  const frames = await framesOf(project.id);
  if (frames.length === 0) {
    return NextResponse.json({ error: "Pick the opening frame first. The script is written from it." }, { status: 400 });
  }
  const missing = scenesOf(project, frames).findIndex((sc) => !sc.frameId);
  if (missing >= 0) {
    return NextResponse.json({ error: `Scene ${missing + 1} doesn't have a frame yet. The script is written from every scene.` }, { status: 400 });
  }

  // The presenter as saved now (their voice or look may have been edited since they were picked).
  if (project.presenter?.id) {
    const fresh = await presenterForStudio(access.ownerId, project.studioId, project.presenter.id);
    if (fresh && JSON.stringify(fresh) !== JSON.stringify(project.presenter)) {
      const [updated] = await db.update(creativeProjects).set({ presenter: fresh }).where(eq(creativeProjects.id, project.id)).returning();
      project = updated;
    }
  }

  // A reaction video: Claude watches the video first (its stills and words must be ready).
  const ready = project.reaction ? await readySource(project) : null;
  if (ready && "error" in ready) return NextResponse.json({ error: ready.error }, { status: ready.status });
  // Clips on screen / a video to recreate: Claude reads every one first.
  const media = project.media ? await readyMedia(project) : null;
  if (media && "error" in media) return NextResponse.json({ error: media.error }, { status: media.status });

  try {
    if (ready) {
      const result = await generateReactionScript(await reactionInputFor(project, ready.source));
      await replaceScript(
        project,
        { frameSpec: result.frame, notes: result.notes, clips: result.clips, rig: result.rig, title: result.title },
        "Replaced by a new script"
      );
      await markReactionWritten(project, ready.source, result.source);
    } else if (media && project.media?.mode === "onscreen") {
      // Clips on screen: written around them, each line saying which clip shows and how.
      const result = await generateOnscreenScript(await onscreenInputFor(project, media.items));
      await replaceScript(
        project,
        { frameSpec: result.frame, notes: result.notes, clips: result.clips, rig: result.rig, title: result.title },
        "Replaced by a new script"
      );
      await markMediaWritten(project);
    } else {
      const result = await generateScript(await scriptInputFor(project, "write"));
      // A YouTube chapter keeps its chapter title and shares one description of the frame with its video's other chapters.
      const chapterOf = project.youtubeVideoId;
      const pinned = chapterOf ? await pinnedFrameSpec(chapterOf) : null;
      await replaceScript(
        project,
        { frameSpec: pinned ?? result.frame, notes: result.notes, clips: result.clips, rig: result.rig, ...(chapterOf ? {} : { title: result.title }) },
        "Replaced by a new script"
      );
      if (chapterOf && !pinned) await pinFrameSpec(chapterOf, result.frame);
      if (media) await markMediaWritten(project);
    }
  } catch (err) {
    console.error("[creative-studio] script generation failed:", err);
    return NextResponse.json({ error: claudeError(err, "Script generation failed") }, { status: 502 });
  }

  const fresh = await loadProject(access.ownerId, project.id);
  return NextResponse.json(await projectDetail(fresh!));
}
