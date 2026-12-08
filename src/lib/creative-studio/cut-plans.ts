import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  creativeAssets,
  type creativeClips,
  type creativeCuts,
  type creativeProjects,
  type CutClipPlan,
  type CutOverride,
  type CutSettings,
  type ManualTrim,
  type TimeCut,
} from "@/lib/creative-studio/tables";
import { buildClipPlan } from "@/lib/creative-studio/autocut";

/**
 * The pure side of an auto-cut (no ffmpeg, no storage): which fixes apply to
 * a clip, its plan, and how far a running cut is. Shared by the page's
 * project detail and the server's cut runner (cut-runner.ts).
 */

type Project = typeof creativeProjects.$inferSelect;
type Clip = typeof creativeClips.$inferSelect;
type Cut = typeof creativeCuts.$inferSelect;

/**
 * Clips being cut at once, across every video (Dec 8 2026: cuts run on the
 * server). Each machine also cuts at most two itself (cut-runner.ts): Vercel
 * can hand one machine several requests, and four at once ran one out of
 * memory and time (Dec 7).
 */
export const CUTS_AT_ONCE = 6;
/** A claim this old belongs to a request that died (the routes stop at 300 s). */
export const CUT_CLAIM_STALE_S = 320;
/** The same, for SQL. */
export const CUT_CLAIM_STALE = sql.raw(`interval '${CUT_CLAIM_STALE_S} seconds'`);

/** A clip's fixes in this cut (overrides + manual trim) — only if they were made on its current take. */
export function entryFor(cut: Cut | null, clip: Clip): { overrides: CutOverride[]; manual: ManualTrim | null; sections: TimeCut[] } {
  const e = cut?.plan.find((p) => p.clipId === clip.id);
  if (!e || e.version !== clip.version) return { overrides: [], manual: null, sections: [] };
  return { overrides: e.overrides ?? [], manual: e.manual ?? null, sections: e.sections ?? [] };
}

export function planFor(
  project: Project,
  clip: Clip,
  settings: CutSettings,
  overrides: CutOverride[],
  manual: ManualTrim | null = null,
  sections: TimeCut[] = []
): CutClipPlan {
  const t = clip.transcript && clip.transcript.version === clip.version ? clip.transcript : null;
  return buildClipPlan({
    clipId: clip.id,
    version: clip.version,
    transcript: t,
    sourceS: t?.durationS || clip.durationS,
    settings,
    overrides,
    format: project.format,
    manual,
    sections,
  });
}

/** The plan hash of a clip's piece in this cut, or null until its words are known (Scribe). */
export function pieceHash(project: Project, cut: Cut, clip: Clip): string | null {
  if (!clip.transcript || clip.transcript.version !== clip.version) return null;
  const e = entryFor(cut, clip);
  return planFor(project, clip, cut.settings, e.overrides, e.manual, e.sections).hash;
}

/** Ready pieces among these hashes, as "projectId:hash". */
export async function readyPieces(projectIds: string[], hashes: string[]): Promise<Set<string>> {
  if (projectIds.length === 0 || hashes.length === 0) return new Set();
  const rows = await db
    .select({ projectId: creativeAssets.projectId, hash: sql<string>`${creativeAssets.metadata}->>'hash'` })
    .from(creativeAssets)
    .where(
      and(
        inArray(creativeAssets.projectId, projectIds),
        eq(creativeAssets.kind, "cut_part"),
        eq(creativeAssets.status, "ready"),
        inArray(sql`${creativeAssets.metadata}->>'hash'`, hashes)
      )
    );
  return new Set(rows.map((r) => `${r.projectId}:${r.hash}`));
}

export interface CutProgress {
  /** Clips whose piece is cut. */
  done: number;
  total: number;
  /** Clips of this video being cut right now. */
  cutting: number;
  /** Every cutter is busy with other videos: this one is in line. */
  waiting: boolean;
}

/** How far a running cut is, for the page. */
export async function cutProgress(project: Project, cut: Cut, clips: Clip[]): Promise<CutProgress> {
  const hashes = clips.map((c) => pieceHash(project, cut, c));
  const ready = await readyPieces([project.id], hashes.filter((h): h is string => Boolean(h)));
  const done = hashes.filter((h) => h && ready.has(`${project.id}:${h}`)).length;
  let cutting = 0;
  let live = 0;
  try {
    const rows = (await db.execute(sql`
      SELECT "cut_id" FROM "creative_cut_work"
      WHERE "holder" IS NOT NULL AND "at" > now() - ${CUT_CLAIM_STALE}
    `)) as unknown as { rows?: { cut_id: string }[] } | { cut_id: string }[];
    const list = Array.isArray(rows) ? rows : (rows.rows ?? []);
    live = list.length;
    cutting = list.filter((r) => r.cut_id === cut.id).length;
  } catch {
    /* the work table isn't there yet: no claims */
  }
  return { done, total: clips.length, cutting, waiting: cutting === 0 && done < clips.length && live >= CUTS_AT_ONCE };
}
