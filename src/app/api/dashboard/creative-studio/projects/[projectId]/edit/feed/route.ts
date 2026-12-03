import { NextRequest, NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { loadProject, notFound, requireStudioAdmin } from "@/lib/creative-studio/access";
import { projectDetail } from "@/lib/creative-studio/service";
import { creativeEdits } from "@/lib/creative-studio/tables";
import { remotionMissing } from "@/lib/creative-studio/remotion";
import { hasFeedVersion, queueFeed } from "@/lib/creative-studio/feed-render";

export const maxDuration = 60;

type Ctx = { params: Promise<{ projectId: string }> };

/**
 * POST { editId } → make a rendered vertical video's 4:5 feed version
 * (feed-render.ts). New renders get theirs automatically; this is for videos
 * rendered before that, or to try again after one failed. It starts now if
 * AWS has room, otherwise it waits in line and the page's checks start it.
 */
export async function POST(req: NextRequest, { params }: Ctx) {
  const access = await requireStudioAdmin();
  if (!access.ok) return access.response;
  const project = await loadProject(access.ownerId, (await params).projectId);
  if (!project) return notFound();
  const missing = remotionMissing();
  if (missing.length) {
    return NextResponse.json({ error: `Remotion isn't connected yet: ${missing.join(", ")} not set in Vercel.` }, { status: 400 });
  }
  const body = (await req.json().catch(() => null)) as { editId?: unknown } | null;
  const editId = typeof body?.editId === "string" ? body.editId : null;
  if (!editId) return NextResponse.json({ error: "Which render?" }, { status: 400 });
  const [edit] = await db
    .select()
    .from(creativeEdits)
    .where(and(eq(creativeEdits.id, editId), eq(creativeEdits.projectId, project.id)))
    .limit(1);
  if (!edit) return notFound();
  if (!hasFeedVersion(edit)) return NextResponse.json({ error: "A landscape (16:9) video has no feed version." }, { status: 400 });
  if (edit.status !== "done") return NextResponse.json({ error: "Render the video first. Its feed version follows by itself." }, { status: 409 });
  try {
    await queueFeed(edit);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Starting the feed version failed";
    console.error("[creative-studio] feed version start failed:", message);
    return NextResponse.json({ error: `Remotion: ${message.slice(0, 300)}` }, { status: 500 });
  }
  return NextResponse.json(await projectDetail(project));
}
