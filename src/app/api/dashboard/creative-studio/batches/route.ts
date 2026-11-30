import { NextRequest, NextResponse } from "next/server";
import { and, desc, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { presenterForStudio } from "@/lib/creative-studio/presenters";
import { creativeBatches, creativeProjects, type BatchPlanItem } from "@/lib/creative-studio/tables";
import { EMPTY_BRIEF } from "@/lib/creative-studio/prompts";
import { cleanFormatRig } from "@/lib/creative-studio/validate";
import { requireStudioAdmin } from "@/lib/creative-studio/access";
import { inStudio, studioFromRequest, studioNotFound } from "@/lib/creative-studio/studios";
import { BATCH_MAX } from "@/lib/creative-studio/batch-shared";
import { RECREATE_BATCH_MAX } from "@/lib/creative-studio/reaction-shared";
import type { VslAudience } from "@/lib/creative-studio/vsl-shared";

/** Batches for one studio's home (`?studio=`), with how far their videos have got. */
export async function GET(req: NextRequest) {
  const access = await requireStudioAdmin();
  if (!access.ok) return access.response;
  const studio = await studioFromRequest(access.ownerId, req);
  if (!studio) return studioNotFound();
  const batches = await db
    .select()
    .from(creativeBatches)
    .where(and(eq(creativeBatches.ownerId, access.ownerId), inStudio(creativeBatches.studioId, studio)))
    .orderBy(desc(creativeBatches.createdAt))
    .limit(30);
  const ids = batches.map((b) => b.id);
  const projects = ids.length
    ? await db
        .select({ batchId: creativeProjects.batchId, status: creativeProjects.status })
        .from(creativeProjects)
        .where(inArray(creativeProjects.batchId, ids))
    : [];
  return NextResponse.json({
    batches: batches.map((b) => {
      const mine = projects.filter((p) => p.batchId === b.id);
      const count = (...st: string[]) => mine.filter((p) => st.includes(p.status)).length;
      return {
        id: b.id,
        format: b.format,
        count: mine.length,
        brief: b.brief,
        titles: b.plan.map((i) => i.title),
        scripted: count("scripted"),
        rendering: count("approved", "rendering"),
        clipsReady: count("clips_ready"),
        createdAt: b.createdAt.toISOString(),
      };
    }),
  });
}

/**
 * Create a batch from the approved plan: the batch row and one project per
 * video (same as "New video", with its own brief). Pasted frames are
 * uploaded to their projects by the browser afterwards.
 * POST { format, brief, items: [{ title, direction, shot, frame }] }
 * POST { format, brief, recreate: true, items: [{ title, direction? }] } —
 *   videos to recreate (Nov 19 2026, up to 5): each gets its reference video
 *   from the browser right after, and Manus makes its look from that (no shot).
 */
export async function POST(req: NextRequest) {
  const access = await requireStudioAdmin();
  if (!access.ok) return access.response;
  const studio = await studioFromRequest(access.ownerId, req);
  if (!studio) return studioNotFound();
  const body = (await req.json().catch(() => null)) as { format?: unknown; brief?: unknown; items?: unknown; recreate?: unknown; vslAudience?: unknown } | null;
  const recreate = body?.recreate === true;
  const { format, rig } = cleanFormatRig(body?.format, null);
  const brief = typeof body?.brief === "string" ? body.brief.trim().slice(0, 6000) : "";
  // A Nexli VSL's audience (vsl-shared.ts), the same for every video in the batch.
  const vslAudience: VslAudience | null = body?.vslAudience === "running_ads" || body?.vslAudience === "better_clients" ? body.vslAudience : null;
  const raw = Array.isArray(body?.items) ? (body.items as Record<string, unknown>[]) : [];
  const items: BatchPlanItem[] = raw
    .map((i) => ({
      title: typeof i?.title === "string" && i.title.trim() ? i.title.trim().slice(0, 120) : "Untitled video",
      direction: typeof i?.direction === "string" ? i.direction.trim().slice(0, 4000) : "",
      shot: typeof i?.shot === "string" ? i.shot.trim().slice(0, 600) : "",
      frame: typeof i?.frame === "number" && Number.isInteger(i.frame) && i.frame >= 0 ? i.frame : null,
      ...(recreate ? { recreate: true, shot: "", frame: null } : {}),
    }))
    // A video to recreate needs no description: Claude takes it from the reference.
    .filter((i) => recreate || i.direction);
  if (items.length < 2) return NextResponse.json({ error: recreate ? "Recreating several videos needs at least 2" : "A batch needs at least 2 videos with a description" }, { status: 400 });
  if (recreate && items.length > RECREATE_BATCH_MAX) {
    return NextResponse.json({ error: `You can recreate up to ${RECREATE_BATCH_MAX} videos at once` }, { status: 400 });
  }
  if (!recreate && items.length > BATCH_MAX[format]) {
    return NextResponse.json({ error: `A batch can be at most ${BATCH_MAX[format]} ${format === "vsl_16x9" ? "VSLs" : "ads"}` }, { status: 400 });
  }

  // A firm with an AI avatar: every video in the batch is theirs (Manus frames use its photos).
  const presenter = (await presenterForStudio(access.ownerId, studio.id, studio.defaultPresenterId)) ?? null;

  const [batch] = await db
    .insert(creativeBatches)
    .values({ ownerId: access.ownerId, createdBy: access.actorId, studioId: studio.id, format, count: items.length, brief, plan: items })
    .returning({ id: creativeBatches.id });
  const projects = await db
    .insert(creativeProjects)
    .values(
      items.map((it, i) => ({
        ownerId: access.ownerId,
        createdBy: access.actorId,
        studioId: studio.id,
        title: it.title,
        format,
        rig,
        brief: { ...EMPTY_BRIEF, direction: it.direction, ...(vslAudience ? { vslAudience } : {}) },
        batchId: batch.id,
        batchIndex: i,
        ...(presenter ? { presenter } : {}),
      }))
    )
    .returning({ id: creativeProjects.id, index: creativeProjects.batchIndex });
  return NextResponse.json({ ok: true, id: batch.id, projects: projects.map((p) => ({ id: p.id, index: p.index ?? 0 })) });
}
