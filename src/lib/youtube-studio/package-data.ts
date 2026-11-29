import { and, desc, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { creativeAssets, creativeCuts, creativeEdits, creativeProjects } from "@/lib/creative-studio/tables";
import { clipsOf } from "@/lib/creative-studio/service";
import { brollMeta, brollOf } from "@/lib/youtube-studio/broll";
import type { YoutubeVideo } from "@/lib/youtube-studio/access";
import type { StitchState } from "@/lib/youtube-studio/stitch";
import { chaptersOf } from "@/lib/youtube-studio/view";
import type { SrtChapter } from "@/lib/youtube-studio/srt";
import type { TimelineChapterInput } from "@/lib/youtube-studio/timeline";

type Project = typeof creativeProjects.$inferSelect;
type Asset = typeof creativeAssets.$inferSelect;

/** What the package is made from, per chapter: its approved cut, the cut's plan, its clips and B-roll. */
export interface ChapterMaterial {
  project: Project;
  index: number;
  title: string;
  /** The approved auto-cut the chapter's edit sits on (the clean plate, no graphics). */
  plate: Asset | null;
  plateS: number;
  speed: number;
  /** Per clip in order: its line, Scribe's words on its take, and the kept segments. */
  clips: { line: string; words: { text: string; start: number; end: number }[]; segments: { start: number; end: number }[]; keptS: number }[];
  broll: { start: number; end: number; storagePath: string; query: string; credit: string }[];
  /** Lines of the script (for the description). */
  lines: string[];
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "chapter";
const nn = (i: number) => String(i + 1).padStart(2, "0");

export async function chapterMaterials(video: YoutubeVideo): Promise<ChapterMaterial[]> {
  const chapters = await chaptersOf(video.id);
  const ids = chapters.map((c) => c.id);
  if (ids.length === 0) return [];
  const [edits, finals] = await Promise.all([
    db.select().from(creativeEdits).where(and(inArray(creativeEdits.projectId, ids), eq(creativeEdits.status, "done"))).orderBy(desc(creativeEdits.version)),
    db.select().from(creativeAssets).where(and(inArray(creativeAssets.projectId, ids), eq(creativeAssets.kind, "final_cut"))).orderBy(desc(creativeAssets.createdAt)),
  ]);
  const out: ChapterMaterial[] = [];
  for (const ch of chapters) {
    const index = ch.youtubeIndex ?? out.length;
    const edit = edits.find((e) => e.projectId === ch.id);
    const plate = (edit ? finals.find((f) => f.id === edit.finalCutAssetId) : undefined) ?? finals.find((f) => f.projectId === ch.id) ?? null;
    const cutId = (plate?.metadata as { fromCutId?: string } | null)?.fromCutId;
    const [cut] = cutId ? await db.select().from(creativeCuts).where(eq(creativeCuts.id, cutId)).limit(1) : [];
    const clips = await clipsOf(ch.id);
    const speed = cut?.settings.speed ?? 1.2;
    const material = clips.map((c) => {
      const e = cut?.plan.find((p) => p.clipId === c.id);
      const t = c.transcript && e && c.transcript.version === e.version ? c.transcript : null;
      return { line: c.line, words: t?.words ?? [], segments: e?.segments ?? [], keptS: e?.keptS ?? 0 };
    });
    const shots = plate
      ? (await brollOf(ch.id))
          .filter((a) => a.status === "ready" && a.storagePath && brollMeta(a).finalCutId === plate.id)
          .map((a) => ({ start: brollMeta(a).start, end: brollMeta(a).end, storagePath: a.storagePath!, query: brollMeta(a).query, credit: brollMeta(a).credit ?? "" }))
      : [];
    out.push({
      project: ch,
      index,
      title: video.outline?.chapters[index]?.title ?? ch.title,
      plate,
      plateS: plate?.durationMs ? plate.durationMs / 1000 : material.reduce((t, c) => t + c.keptS, 0) / speed,
      speed,
      clips: material,
      broll: shots,
      lines: clips.map((c) => c.line).filter(Boolean),
    });
  }
  return out.sort((a, b) => a.index - b.index);
}

/** Where each chapter starts in the joined video: the join's own numbers when it's current, else the cuts' lengths added up. */
export function chapterStarts(mats: ChapterMaterial[], stitch: StitchState | null): { starts: number[]; final: boolean } {
  const joined = stitch?.status === "done" && stitch.chapters?.length === mats.length ? stitch.chapters : null;
  if (joined && mats.every((m, i) => joined[i]?.projectId === m.project.id)) return { starts: joined.map((c) => c.start), final: true };
  let t = 0;
  return {
    starts: mats.map((m) => {
      const s = t;
      t += m.plateS;
      return s;
    }),
    final: false,
  };
}

export function srtInput(mats: ChapterMaterial[], starts: number[]): SrtChapter[] {
  return mats.map((m, i) => ({ offset: starts[i] ?? 0, speed: m.speed, clips: m.clips.filter((c) => c.segments.length) }));
}

/** Files in the folder he saves, with where each comes from in storage. */
export function mediaFiles(mats: ChapterMaterial[]): { relPath: string; storagePath: string }[] {
  return mats.flatMap((m) => [
    ...(m.plate?.storagePath ? [{ relPath: `chapters/${nn(m.index)}-${slug(m.title)}.mp4`, storagePath: m.plate.storagePath }] : []),
    ...m.broll.map((b, j) => ({ relPath: `broll/${nn(m.index)}-${String(j + 1).padStart(2, "0")}.mp4`, storagePath: b.storagePath })),
  ]);
}

export function timelineInput(mats: ChapterMaterial[]): TimelineChapterInput[] {
  return mats
    .filter((m) => m.plate?.storagePath)
    .map((m) => ({
      title: m.title,
      plate: { relPath: `chapters/${nn(m.index)}-${slug(m.title)}.mp4`, durationS: m.plateS },
      clipLengths: m.clips.map((c) => c.keptS / m.speed),
      broll: m.broll.map((b, j) => ({ relPath: `broll/${nn(m.index)}-${String(j + 1).padStart(2, "0")}.mp4`, start: b.start, end: b.end, name: `B-roll · ${b.query}` })),
    }));
}
