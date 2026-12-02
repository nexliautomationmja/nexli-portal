import { NextRequest, NextResponse } from "next/server";
import { loadProject, notFound, requireStudioAdmin } from "@/lib/creative-studio/access";
import { projectDetail } from "@/lib/creative-studio/service";
import { finalCutFor, heardWords } from "@/lib/creative-studio/edit-service";
import { applyOwnCut, prepareOwnCut, rememberLength, saveOwnCut } from "@/lib/creative-studio/own-cut-service";
import { OWN_SPEEDS, ownCutOf, type OwnCutInfo } from "@/lib/creative-studio/own-cut";

// Scribe on a long upload, then Claude reading every word.
export const maxDuration = 300;

type Ctx = { params: Promise<{ projectId: string }> };

/**
 * Your own video's auto-cut (the Remotion tab), driven by its page, one step per request:
 * POST { action: "listen" } → Scribe hears the upload (kept on it);
 * POST { action: "find" } → the fillers, a fresh auto-cut at 1.2× (only when it has none yet), put on the edit;
 * POST { action: "set", on?, speed?, keep? } → auto-cut on/off, another speed, fillers kept by hand; put on the edit.
 * `finalCutId` = which upload (default the newest); `durationS` = its length as the browser read it.
 */
export async function POST(req: NextRequest, { params }: Ctx) {
  const access = await requireStudioAdmin();
  if (!access.ok) return access.response;
  const project = await loadProject(access.ownerId, (await params).projectId);
  if (!project) return notFound();
  if (!project.ownVideo) return NextResponse.json({ error: "The auto-cut here is for your own videos (the Remotion tab)." }, { status: 400 });
  const body = (await req.json().catch(() => null)) as { action?: unknown; finalCutId?: unknown; durationS?: unknown; on?: unknown; speed?: unknown; keep?: unknown } | null;
  const finalCut = await finalCutFor(project.id, body?.finalCutId);
  if (!finalCut) return NextResponse.json({ error: "Upload your video first." }, { status: 400 });
  await rememberLength(finalCut, body?.durationS);

  try {
    if (body?.action === "listen") {
      await heardWords(finalCut);
      return NextResponse.json(await projectDetail(project));
    }
    if (body?.action === "find") {
      if (!ownCutOf(finalCut)) await prepareOwnCut(finalCut);
      await applyOwnCut(project, finalCut);
      return NextResponse.json(await projectDetail(project));
    }
    if (body?.action === "set") {
      const info = ownCutOf(finalCut);
      if (!info) return NextResponse.json({ error: "The auto-cut isn't ready yet." }, { status: 409 });
      const next: OwnCutInfo = { ...info };
      if (typeof body.on === "boolean") next.on = body.on;
      if (typeof body.speed === "number" && (OWN_SPEEDS as readonly number[]).includes(body.speed)) next.speed = body.speed;
      if (Array.isArray(body.keep)) {
        const known = new Set(info.fillers.map((f) => f.from));
        next.keep = [...new Set(body.keep.filter((i): i is number => typeof i === "number" && known.has(i)))].sort((a, b) => a - b);
      }
      await saveOwnCut(finalCut, next);
      await applyOwnCut(project, finalCut);
      return NextResponse.json(await projectDetail(project));
    }
    return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  } catch (err) {
    console.error("[creative-studio] own video auto-cut failed:", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: err instanceof Error ? err.message : "The auto-cut failed" }, { status: 500 });
  }
}
