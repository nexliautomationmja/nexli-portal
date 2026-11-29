import { NextRequest, NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { creativeAssets, creativeEdits } from "@/lib/creative-studio/tables";
import { loadProject, notFound } from "@/lib/creative-studio/access";
import { projectDetail } from "@/lib/creative-studio/service";
import { finalCutFor, latestEdit } from "@/lib/creative-studio/edit-service";
import { claudeError } from "@/lib/creative-studio/script";
import { removePaths } from "@/lib/creative-studio/storage";
import { requireYoutubeAdmin } from "@/lib/youtube-studio/access";
import { brollMeta, brollOf, brollTrack, fetchShot, planBroll, skipBroll, swapShot } from "@/lib/youtube-studio/broll";
import { StockError } from "@/lib/youtube-studio/stock";
import { chaptersOf } from "@/lib/youtube-studio/view";

// Planning reads the chapter and looks at stock previews; fetching cuts each shot.
export const maxDuration = 300;

type Ctx = { params: Promise<{ projectId: string }> };

/**
 * A YouTube chapter's stock B-roll (youtube-studio/broll.ts).
 * POST { action: "plan" }  → Claude picks the moments, Pexels the candidates, Claude a shot each.
 * POST { action: "fetch" } → cut the planned shots (as many as fit in the request).
 * POST { action: "swap", assetId } → the moment's next option.
 * POST { action: "remove", assetId } → drop a shot.
 * POST { action: "skip" }  → no B-roll on this chapter.
 * POST { action: "apply" } → a new edit version with the current shots (after a swap or remove).
 */
export async function POST(req: NextRequest, { params }: Ctx) {
  const started = Date.now();
  const access = await requireYoutubeAdmin();
  if (!access.ok) return access.response;
  const project = await loadProject(access.ownerId, (await params).projectId);
  if (!project) return notFound();
  if (!project.youtubeVideoId) return NextResponse.json({ error: "B-roll is for YouTube Studio chapters." }, { status: 400 });
  const body = (await req.json().catch(() => null)) as { action?: string; assetId?: string } | null;
  const action = body?.action ?? "";
  const finalCut = await finalCutFor(project.id);
  const shotOf = async (id: unknown) =>
    typeof id === "string" && /^[0-9a-f-]{36}$/i.test(id)
      ? (await db.select().from(creativeAssets).where(and(eq(creativeAssets.id, id), eq(creativeAssets.projectId, project.id), eq(creativeAssets.kind, "broll"))).limit(1))[0] ?? null
      : null;

  try {
    if (action === "plan") {
      if (!finalCut) return NextResponse.json({ error: "Approve the chapter's auto-cut first." }, { status: 400 });
      const chapters = await chaptersOf(project.youtubeVideoId);
      await planBroll(project, finalCut, { index: project.youtubeIndex ?? 0, count: chapters.length });
    } else if (action === "fetch") {
      for (const shot of (await brollOf(project.id)).filter((a) => a.status === "pending")) {
        if (Date.now() - started > 220_000) break;
        await fetchShot(shot);
      }
    } else if (action === "swap") {
      const shot = await shotOf(body?.assetId);
      if (!shot) return NextResponse.json({ error: "Shot not found" }, { status: 404 });
      await swapShot(shot);
    } else if (action === "remove") {
      const shot = await shotOf(body?.assetId);
      if (!shot) return NextResponse.json({ error: "Shot not found" }, { status: 404 });
      await removePaths([shot.storagePath]);
      await db.delete(creativeAssets).where(eq(creativeAssets.id, shot.id));
    } else if (action === "skip") {
      if (!finalCut) return NextResponse.json({ error: "Approve the chapter's auto-cut first." }, { status: 400 });
      await skipBroll(project, finalCut.id);
    } else if (action === "apply") {
      const edit = await latestEdit(project.id);
      if (!edit) return NextResponse.json({ error: "The chapter isn't edited yet: its B-roll goes in when it is." }, { status: 409 });
      if (edit.status === "rendering") return NextResponse.json({ error: "Wait for the current render to finish." }, { status: 409 });
      const track = await brollTrack(project.id, edit.finalCutAssetId);
      const { media: _old, ...props } = edit.props;
      void _old;
      await db.insert(creativeEdits).values({
        projectId: project.id,
        version: edit.version + 1,
        style: edit.style,
        finalCutAssetId: edit.finalCutAssetId,
        props: { ...props, ...(track.media ? { media: track.media } : {}) },
        notes: `B-roll updated.${track.note}`.trim(),
        note: "B-roll updated",
      });
    } else {
      return NextResponse.json({ error: "Unknown action" }, { status: 400 });
    }
  } catch (err) {
    const message = err instanceof StockError ? err.message : claudeError(err, "The B-roll step failed");
    console.error(`[youtube-studio] B-roll ${action} failed:`, err instanceof Error ? err.message : err);
    return NextResponse.json({ error: message }, { status: err instanceof StockError ? 400 : 502 });
  }
  const fresh = await loadProject(access.ownerId, project.id);
  const shots = await brollOf(project.id);
  return NextResponse.json({
    ...(await projectDetail(fresh!)),
    shots: shots.map((a) => ({ id: a.id, status: a.status, error: a.error, ...pick(brollMeta(a)) })),
  });
}

const pick = (m: ReturnType<typeof brollMeta>) => ({ start: m.start, end: m.end, query: m.query, why: m.why, options: m.candidates?.length ?? 0, credit: m.credit ?? "" });
