import { createWriteStream, promises as fs } from "fs";
import path from "path";
import { Readable } from "stream";
import { pipeline } from "stream/promises";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import type Anthropic from "@anthropic-ai/sdk";
import { db } from "@/db";
import { creativeAssets, creativeProjects, type StoredMedia } from "@/lib/creative-studio/tables";
import { askClaude } from "@/lib/creative-studio/script";
import { captionWords } from "@/lib/creative-studio/edit-service";
import { clipsOf } from "@/lib/creative-studio/service";
import { makeBrollCopy, tempDir } from "@/lib/creative-studio/autocut";
import { writeStorage } from "@/lib/creative-studio/frames";
import { removePaths } from "@/lib/creative-studio/storage";
import { AUDIENCE } from "@/lib/creative-studio/offer-facts";
import { stockProvider, StockError, type StockClip } from "@/lib/youtube-studio/stock";

/**
 * Stock B-roll for a YouTube chapter (Nov 29 2026; Marcel: "for the B-roll
 * … something that's a little bit better for B-roll, that good YouTubers or
 * big YouTubers use"). After the chapter's cut is approved, before its edit:
 *   1. Claude picks the moments (3–7 s, on the words, ≥ 15 s apart, ≤ 25% of
 *      the chapter) and plain visual search words for each;
 *   2. the stock library (Pexels) finds candidates;
 *   3. Claude looks at up to four per moment and picks one (or drops it);
 *   4. each pick is cut to the seconds it shows, 1920×1080, no sound.
 * The shots become full-screen cues on the chapter's edit (StoredMedia,
 * layout "full"): the presenter keeps talking over them. Every shot is a
 * creative_assets row (kind "broll"); a "broll_plan" row marks the cut planned.
 */

type Project = typeof creativeProjects.$inferSelect;
type Asset = typeof creativeAssets.$inferSelect;

export interface BrollMeta {
  finalCutId: string;
  start: number;
  end: number;
  query: string;
  alternatives: string[];
  why: string;
  candidates: StockClip[];
  pick: number;
  credit?: string;
  proxyPath?: string;
  claimedAt?: string | null;
  error?: string | null;
}

const MIN_S = 2.5;
const MAX_S = 8;
const GAP_S = 12;
const SHARE = 0.25;
const r2 = (n: number) => Math.round(n * 100) / 100;

const PLAN_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["moments"],
  properties: {
    moments: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["start", "end", "query", "alternatives", "why"],
        properties: {
          start: { type: "number" },
          end: { type: "number" },
          query: { type: "string" },
          alternatives: { type: "array", items: { type: "string" } },
          why: { type: "string" },
        },
      },
    },
  },
} as const;

const PICK_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["picks"],
  properties: {
    picks: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["moment", "pick"],
        properties: { moment: { type: "integer" }, pick: { type: "integer" } },
      },
    },
  },
} as const;

const PLAN_SYSTEM = `You place stock B-roll cutaways in one chapter of a long-form YouTube video on Nexli's channel, for owners of C-P-A firms doing ${AUDIENCE.written}. The presenter keeps talking; a cutaway shows real stock footage full-screen over her voice for a few seconds, then cuts back to her.

Rules:
- Each cutaway is 3 to 7 seconds, starts and ends on the words (use the word times given), and stays inside one line.
- At least 15 seconds between cutaways, and all of them together at most a quarter of the chapter.
- Pick moments where the words name something you could film (an invoice, a calendar, a tax return, a client meeting, a team at work, a city at night), or where a line has a "B-roll:" hint. Never cut away while she makes a key claim, states a number she's explaining, or speaks straight to the viewer about them.
- The query is 2 to 4 plain visual words for a stock library ("accountant reviewing documents", "business owner calculator", "office team meeting"). No brands, logos, readable text, screens with words, celebrities, or anything that implies a real person endorses Nexli. Give 2 alternative queries.
- "why" is one short line on what the shot shows.
- It's fine to return few moments, or none: only where footage helps.`;

/** Plan this chapter's B-roll on its final cut (replacing any earlier plan for it). Returns the shots planned. */
export async function planBroll(project: Project, finalCut: Asset, position: { index: number; count: number }): Promise<number> {
  const built = await captionWords(project, finalCut);
  const words = built.words;
  const clips = await clipsOf(project.id);
  const hints = clips.filter((c) => /B-roll:/i.test(c.editNote)).map((c) => `Clip ${c.idx + 1}: ${c.editNote.match(/B-roll:\s*([^.;\n]+)/i)?.[1]?.trim()}`);
  const duration = words.length ? words[words.length - 1].end : finalCut.durationMs ? finalCut.durationMs / 1000 : 0;
  if (duration < 20 || words.length < 20) return markPlanned(project, finalCut.id, 0);

  const lines = built.lines
    .filter((l) => l.start !== null && l.end !== null)
    .map((l) => {
      const ws = words.filter((w) => w.start >= (l.start as number) - 0.05 && w.end <= (l.end as number) + 0.05);
      return `Line ${l.number} [${(l.start as number).toFixed(1)}–${(l.end as number).toFixed(1)}s] "${l.line}"\n  words: ${ws.map((w) => `${w.word.toLowerCase()}@${w.start.toFixed(2)}`).join(" ")}`;
    })
    .join("\n");
  const raw = (await askClaude({
    system: PLAN_SYSTEM,
    content: [
      {
        type: "text",
        text: [
          `Chapter ${position.index + 1} of ${position.count}, ${duration.toFixed(0)} seconds.`,
          position.index === 0 ? "This is the first chapter: no cutaway in its first 6 seconds (the hook is on her face)." : "",
          position.index === position.count - 1 ? "This is the last chapter: no cutaway in its last 10 seconds (the call to action is on her face)." : "",
          hints.length ? `B-roll hints from the script:\n${hints.join("\n")}` : "",
          "",
          lines,
        ]
          .filter(Boolean)
          .join("\n"),
      },
    ],
    schema: PLAN_SCHEMA,
    maxTokens: 8000,
    effort: "medium",
    refusal: "Claude declined to plan the B-roll.",
    tooLong: "The B-roll plan came back too long. Try again.",
    unreadable: "The B-roll plan came back unreadable. Try again.",
  })) as { moments?: { start: number; end: number; query: string; alternatives: string[]; why: string }[] };

  // Snap each moment to the words, keep the gaps and the share, skip the hook and the close.
  const lo = position.index === 0 ? 6 : 0;
  const hi = position.index === position.count - 1 ? duration - 10 : duration;
  const kept: { start: number; end: number; query: string; alternatives: string[]; why: string }[] = [];
  let total = 0;
  for (const m of [...(raw.moments ?? [])].sort((a, b) => a.start - b.start)) {
    const startW = words.find((w) => w.start >= m.start - 0.15);
    const endW = [...words].reverse().find((w) => w.end <= m.end + 0.15);
    if (!startW || !endW) continue;
    const start = r2(startW.start);
    const end = r2(Math.min(endW.end, start + MAX_S));
    if (end - start < MIN_S || start < lo || end > hi) continue;
    const prev = kept[kept.length - 1];
    if (prev && start - prev.end < GAP_S) continue;
    if (total + (end - start) > duration * SHARE) break;
    const query = String(m.query ?? "").trim().slice(0, 80);
    if (!query) continue;
    kept.push({ start, end, query, alternatives: (m.alternatives ?? []).map((q) => String(q).trim().slice(0, 80)).filter(Boolean).slice(0, 3), why: String(m.why ?? "").slice(0, 200) });
    total += end - start;
  }

  // Candidates for each moment (the query, then the alternatives).
  const provider = stockProvider();
  const withCandidates: { m: (typeof kept)[number]; candidates: StockClip[] }[] = [];
  for (const m of kept) {
    const need = m.end - m.start + 0.5;
    let candidates: StockClip[] = [];
    for (const q of [m.query, ...m.alternatives]) {
      candidates = (await provider.search(q, { minDurationS: need, perPage: 8 })).slice(0, 4);
      if (candidates.length >= 2) break;
    }
    if (candidates.length) withCandidates.push({ m, candidates });
  }

  // Claude looks at them and picks one per moment (or none).
  let picks = new Map<number, number>();
  if (withCandidates.length) {
    const content: Anthropic.ContentBlockParam[] = [
      {
        type: "text",
        text: `Pick the best stock shot for each cutaway in a YouTube video for C-P-A firm owners. Choose the one that best shows what the moment says, looks like a real business setting (not cheesy or obviously staged), and has no readable text or logos. Answer pick = -1 to drop a moment when none fits.`,
      },
    ];
    withCandidates.forEach(({ m, candidates }, i) => {
      content.push({ type: "text", text: `Moment ${i}: ${m.why} (searched "${m.query}")` });
      candidates.forEach((c, j) => {
        content.push({ type: "text", text: `Moment ${i}, option ${j}:` });
        content.push({ type: "image", source: { type: "url", url: c.previewUrl } });
      });
    });
    const answer = (await askClaude({
      system: "You choose stock footage for a YouTube editor. Reply only with the picks.",
      content,
      schema: PICK_SCHEMA,
      maxTokens: 4000,
      effort: "low",
      refusal: "Claude declined to pick the B-roll.",
      tooLong: "The B-roll picks came back too long. Try again.",
      unreadable: "The B-roll picks came back unreadable. Try again.",
    })) as { picks?: { moment: number; pick: number }[] };
    picks = new Map((answer.picks ?? []).map((p) => [p.moment, p.pick]));
  }

  // Replace any earlier plan for this cut.
  await clearBroll(project.id);
  const rows = withCandidates
    .map(({ m, candidates }, i) => ({ m, candidates, pick: picks.has(i) ? (picks.get(i) as number) : 0 }))
    .filter((x) => x.pick >= 0 && x.pick < x.candidates.length)
    .map((x, i) => {
      const meta: BrollMeta = {
        finalCutId: finalCut.id,
        start: x.m.start,
        end: x.m.end,
        query: x.m.query,
        alternatives: x.m.alternatives,
        why: x.m.why,
        candidates: x.candidates,
        pick: x.pick,
        credit: provider.credit(x.candidates[x.pick]),
        claimedAt: null,
        error: null,
      };
      return { projectId: project.id, kind: "broll", status: "pending", source: provider.id, sort: i, metadata: meta as unknown as Record<string, unknown> };
    });
  if (rows.length) await db.insert(creativeAssets).values(rows);
  return markPlanned(project, finalCut.id, rows.length);
}

async function markPlanned(project: Project, finalCutId: string, count: number, skipped = false): Promise<number> {
  await db.delete(creativeAssets).where(and(eq(creativeAssets.projectId, project.id), eq(creativeAssets.kind, "broll_plan")));
  await db.insert(creativeAssets).values({ projectId: project.id, kind: "broll_plan", status: "ready", source: "claude", metadata: { finalCutId, count, skipped, at: new Date().toISOString() } });
  return count;
}

/** No B-roll on this chapter's cut (the board then goes straight to the edit). */
export async function skipBroll(project: Project, finalCutId: string): Promise<void> {
  await clearBroll(project.id);
  await markPlanned(project, finalCutId, 0, true);
}

/** Remove every B-roll shot of the chapter (and their files). */
export async function clearBroll(projectId: string): Promise<void> {
  const old = await db.select().from(creativeAssets).where(and(eq(creativeAssets.projectId, projectId), eq(creativeAssets.kind, "broll")));
  await removePaths(old.map((a) => a.storagePath));
  if (old.length) await db.delete(creativeAssets).where(inArray(creativeAssets.id, old.map((a) => a.id)));
}

export const brollMeta = (a: Pick<Asset, "metadata">) => (a.metadata ?? {}) as unknown as BrollMeta;

/** The chapter's B-roll shots, in time order. */
export async function brollOf(projectId: string): Promise<Asset[]> {
  const rows = await db.select().from(creativeAssets).where(and(eq(creativeAssets.projectId, projectId), eq(creativeAssets.kind, "broll"))).orderBy(asc(creativeAssets.sort));
  return rows.sort((a, b) => brollMeta(a).start - brollMeta(b).start);
}

/** The latest B-roll plan marker for the chapter (null = not planned). */
export async function brollPlanOf(projectId: string): Promise<{ finalCutId: string; count: number; skipped: boolean } | null> {
  const [row] = await db
    .select()
    .from(creativeAssets)
    .where(and(eq(creativeAssets.projectId, projectId), eq(creativeAssets.kind, "broll_plan")))
    .orderBy(desc(creativeAssets.createdAt))
    .limit(1);
  const m = (row?.metadata ?? null) as { finalCutId?: string; count?: number; skipped?: boolean } | null;
  return m?.finalCutId ? { finalCutId: m.finalCutId, count: m.count ?? 0, skipped: Boolean(m.skipped) } : null;
}

/** Claim a pending shot to fetch (two requests never fetch one together). */
async function claimShot(id: string): Promise<boolean> {
  const rows = await db
    .update(creativeAssets)
    .set({ metadata: sql`coalesce(${creativeAssets.metadata}, '{}'::jsonb) || jsonb_build_object('claimedAt', now()::text)` })
    .where(
      and(
        eq(creativeAssets.id, id),
        eq(creativeAssets.status, "pending"),
        sql`coalesce((${creativeAssets.metadata}->>'claimedAt')::timestamptz, 'epoch'::timestamptz) < now() - interval '320 seconds'`
      )
    )
    .returning({ id: creativeAssets.id });
  return rows.length > 0;
}

/** Download a shot's pick and cut it to the seconds it shows. Never throws: a failure is kept on the shot. */
export async function fetchShot(shot: Asset): Promise<void> {
  if (!(await claimShot(shot.id))) return;
  const meta = brollMeta(shot);
  const clip = meta.candidates[meta.pick];
  const dir = await tempDir("cs-broll");
  try {
    if (!clip) throw new Error("No stock clip picked.");
    const res = await fetch(clip.fileUrl);
    if (!res.ok || !res.body) throw new Error(`Couldn't download the stock clip (${res.status}).`);
    const file = path.join(dir, "stock.mp4");
    await pipeline(Readable.fromWeb(res.body as import("stream/web").ReadableStream), createWriteStream(file));
    const out = path.join(dir, "shot.mp4");
    await makeBrollCopy(file, out, { seconds: meta.end - meta.start, timeoutMs: 120_000 });
    const storagePath = `${shot.projectId}/broll/${shot.id}-${meta.pick}.mp4`;
    await writeStorage(storagePath, await fs.readFile(out), "video/mp4");
    await db
      .update(creativeAssets)
      .set({
        status: "ready",
        storagePath,
        mime: "video/mp4",
        width: 1920,
        height: 1080,
        durationMs: Math.round((meta.end - meta.start + 0.5) * 1000),
        error: null,
        metadata: { ...meta, proxyPath: storagePath, claimedAt: null, error: null, credit: stockProvider().credit(clip) } as unknown as Record<string, unknown>,
      })
      .where(eq(creativeAssets.id, shot.id));
  } catch (err) {
    const message = err instanceof StockError ? err.message : err instanceof Error ? err.message.slice(0, 300) : "Getting the shot failed.";
    console.error("[youtube-studio] B-roll shot failed:", message);
    await db
      .update(creativeAssets)
      .set({ status: "failed", error: message, metadata: { ...meta, claimedAt: null, error: message } as unknown as Record<string, unknown> })
      .where(eq(creativeAssets.id, shot.id));
  } finally {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

/** Swap a shot to its next candidate (and fetch it again). */
export async function swapShot(shot: Asset): Promise<void> {
  const meta = brollMeta(shot);
  if (meta.candidates.length < 2) throw new Error("There's no other option for this moment.");
  const pick = (meta.pick + 1) % meta.candidates.length;
  await removePaths([shot.storagePath]);
  const [fresh] = await db
    .update(creativeAssets)
    .set({ status: "pending", storagePath: null, error: null, metadata: { ...meta, pick, proxyPath: undefined, claimedAt: null, error: null } as unknown as Record<string, unknown> })
    .where(eq(creativeAssets.id, shot.id))
    .returning();
  await fetchShot(fresh);
}

/** The chapter's ready shots on `finalCutId` as full-screen cues for its edit (null when there are none). */
export async function brollTrack(projectId: string, finalCutId: string): Promise<{ media?: StoredMedia; note: string }> {
  const ready = (await brollOf(projectId)).filter((a) => a.status === "ready" && brollMeta(a).finalCutId === finalCutId && brollMeta(a).proxyPath);
  if (ready.length === 0) return { note: "" };
  return {
    media: {
      clips: ready.map((a) => ({ mediaId: a.id, aspect: 16 / 9 })),
      cues: ready.map((a, i) => {
        const m = brollMeta(a);
        return { clip: i, start: m.start, end: m.end, from: 0, to: r2(m.end - m.start), layout: "full" as const };
      }),
    },
    note: ` ${ready.length} stock B-roll shot${ready.length === 1 ? " plays" : "s play"} full screen over her voice.`,
  };
}
