import { NextRequest, NextResponse } from "next/server";
import { loadProject, notFound, requireStudioAdmin } from "@/lib/creative-studio/access";
import { projectDetail } from "@/lib/creative-studio/service";
import { activityWindows, measureActivityWindow, mergeScreenMeta, screenLength, screenMeta, screenOf } from "@/lib/creative-studio/screen-service";

export const maxDuration = 300;

type Ctx = { params: Promise<{ projectId: string }> };

/**
 * Find when you're writing: one ~90 s window of the screen recording per
 * call (the page runs a few side by side until every window is measured).
 * POST { from } → the page.
 */
export async function POST(req: NextRequest, { params }: Ctx) {
  const access = await requireStudioAdmin();
  if (!access.ok) return access.response;
  const project = await loadProject(access.ownerId, (await params).projectId);
  if (!project) return notFound();
  const screen = await screenOf(project.id);
  if (!screen) return NextResponse.json({ error: "Upload your screen recording first." }, { status: 400 });
  const body = (await req.json().catch(() => null)) as { from?: unknown } | null;
  const from = typeof body?.from === "number" ? body.from : -1;
  if (!activityWindows(screenLength(screen)).includes(from)) return NextResponse.json({ error: "Unknown part of the recording" }, { status: 400 });
  try {
    await measureActivityWindow(screen, from);
    if (screenMeta(screen).activityError) await mergeScreenMeta(screen, { activityError: null });
  } catch (err) {
    const message = err instanceof Error ? err.message : "unknown error";
    console.error("[creative-studio] finding the writing failed:", message);
    await mergeScreenMeta(screen, { activityError: message.slice(0, 300) });
    return NextResponse.json({ error: `Finding when you're writing failed: ${message}` }, { status: 500 });
  }
  return NextResponse.json(await projectDetail(project));
}
