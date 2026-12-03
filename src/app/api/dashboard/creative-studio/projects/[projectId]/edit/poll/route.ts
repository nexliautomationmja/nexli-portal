import { NextRequest, NextResponse } from "next/server";
import { loadProject, notFound, requireStudioAdmin } from "@/lib/creative-studio/access";
import { projectDetail } from "@/lib/creative-studio/service";
import { pollEditRender } from "@/lib/creative-studio/edit-poll";
import { pollFeedRenders } from "@/lib/creative-studio/feed-render";

export const maxDuration = 300;

type Ctx = { params: Promise<{ projectId: string }> };

/**
 * Check the Lambda render (edit-poll.ts) and its 4:5 feed version
 * (feed-render.ts). When one's done its specs are read and it's copied into
 * storage (or kept on S3 when it's big). The background cron does the same
 * every 5 minutes, so a render finishes with the page closed.
 */
export async function POST(_req: NextRequest, { params }: Ctx) {
  const access = await requireStudioAdmin();
  if (!access.ok) return access.response;
  const project = await loadProject(access.ownerId, (await params).projectId);
  if (!project) return notFound();
  try {
    await pollEditRender(project);
    await pollFeedRenders(project);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Saving the render failed";
    console.error("[creative-studio] render save failed:", message);
    return NextResponse.json({ error: message }, { status: 500 });
  }
  const fresh = await loadProject(access.ownerId, project.id);
  return NextResponse.json(await projectDetail(fresh!));
}
