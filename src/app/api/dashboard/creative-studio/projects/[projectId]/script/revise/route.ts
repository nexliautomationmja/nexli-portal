import { NextRequest, NextResponse } from "next/server";
import Anthropic from "@anthropic-ai/sdk";
import { loadProject, notFound, requireStudioAdmin } from "@/lib/creative-studio/access";
import { clipFieldsOf, clipsOf, projectDetail, replaceScript, scriptInputFor } from "@/lib/creative-studio/service";
import { reviseScript } from "@/lib/creative-studio/script";
import { markReactionWritten, reactionInputFor, readySource, reviseReactionScript } from "@/lib/creative-studio/reaction";
import { markMediaWritten, readyMedia } from "@/lib/creative-studio/media";
import { onscreenInputFor, reviseOnscreenScript } from "@/lib/creative-studio/onscreen";
import { pinnedFrameSpec } from "@/lib/youtube-studio/pins";

// A Nexli VSL (the VSL framework, about 73 clips) can take Claude several minutes.
export const maxDuration = 800;

type Ctx = { params: Promise<{ projectId: string }> };

/** "What should change?" — Claude revises the script from a plain-English note. Previous version kept. */
export async function POST(req: NextRequest, { params }: Ctx) {
  const access = await requireStudioAdmin();
  if (!access.ok) return access.response;
  const project = await loadProject(access.ownerId, (await params).projectId);
  if (!project) return notFound();
  const body = (await req.json().catch(() => null)) as { note?: string } | null;
  const note = typeof body?.note === "string" ? body.note.trim().slice(0, 3000) : "";
  if (!note) return NextResponse.json({ error: "Say what should change" }, { status: 400 });

  const clips = await clipsOf(project.id);
  if (clips.length === 0) return NextResponse.json({ error: "There's no script yet" }, { status: 400 });

  const ready = project.reaction ? await readySource(project) : null;
  if (ready && "error" in ready) return NextResponse.json({ error: ready.error }, { status: ready.status });
  const media = project.media ? await readyMedia(project) : null;
  if (media && "error" in media) return NextResponse.json({ error: media.error }, { status: media.status });

  try {
    if (ready) {
      const result = await reviseReactionScript({
        input: await reactionInputFor(project, ready.source),
        frame: project.frameSpec,
        clips: clips.map(clipFieldsOf),
        note,
      });
      await replaceScript(
        project,
        { frameSpec: result.frame, notes: result.notes, clips: result.clips, rig: result.rig },
        `Before: "${note.slice(0, 80)}"`
      );
      await markReactionWritten(project, ready.source, result.source);
    } else if (media && project.media?.mode === "onscreen") {
      const result = await reviseOnscreenScript({
        input: await onscreenInputFor(project, media.items),
        frame: project.frameSpec,
        clips: clips.map(clipFieldsOf),
        note,
      });
      await replaceScript(
        project,
        { frameSpec: result.frame, notes: result.notes, clips: result.clips, rig: result.rig },
        `Before: "${note.slice(0, 80)}"`
      );
      await markMediaWritten(project);
    } else {
      const result = await reviseScript({
        input: await scriptInputFor(project, "change"),
        frame: project.frameSpec,
        clips: clips.map(clipFieldsOf),
        note,
      });
      // A YouTube chapter keeps its video's one description of the frame.
      const pinned = project.youtubeVideoId ? await pinnedFrameSpec(project.youtubeVideoId) : null;
      await replaceScript(
        project,
        { frameSpec: pinned ?? result.frame, notes: result.notes, clips: result.clips, rig: result.rig },
        `Before: "${note.slice(0, 80)}"`
      );
      // A revision reads the video to recreate as it is now.
      if (media) await markMediaWritten(project);
    }
  } catch (err) {
    console.error("[creative-studio] revise failed:", err);
    const message =
      err instanceof Anthropic.APIError
        ? `Claude API error (${err.status ?? "network"}). Please try again.`
        : err instanceof Error
          ? err.message
          : "Revision failed";
    return NextResponse.json({ error: message }, { status: 502 });
  }
  const fresh = await loadProject(access.ownerId, project.id);
  return NextResponse.json(await projectDetail(fresh!));
}
