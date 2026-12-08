import { randomUUID } from "crypto";
import { promises as fs } from "fs";
import path from "path";
import { and, asc, eq, gt, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { creativeAssets, creativeClips, creativeCuts, creativeEdits, creativeProjects } from "@/lib/creative-studio/tables";
import { DEFAULT_CUT, joinPieces, probeDuration, renderPiece } from "@/lib/creative-studio/autocut";
import { claimPiece, clipVideoFile, ensureTranscript, findPiece, latestCut, releasePiece, tempDir } from "@/lib/creative-studio/autocut-service";
import { CUT_CLAIM_STALE, CUTS_AT_ONCE, entryFor, pieceHash, planFor, readyPieces } from "@/lib/creative-studio/cut-plans";
import { readStorage, writeStorage } from "@/lib/creative-studio/frames";
import { isNexliVsl, VSL_CUT } from "@/lib/creative-studio/vsl-shared";
import { withGate } from "@/lib/creative-studio/render-queue";

/**
 * Auto-cuts on the server (Dec 8 2026: "I need the auto cuts to cut
 * regardless of being in the actual creative and having the ability to have
 * multiple autocuts going at once"). Before, the open page cut each clip and
 * joined them, one cut per tab. Now:
 *
 *  - a cut starts when every clip is rendered (the page, or the every-minute
 *    cron for a video nobody has open);
 *  - workers (/api/cron/cut-worker) take one clip at a time from any running
 *    cut, fairly across videos, up to CUTS_AT_ONCE across the account and two
 *    per machine; each claim is a row in creative_cut_work, so no clip is cut
 *    twice and a worker that died lets go after 320 s;
 *  - when a cut's clips are all cut, one worker joins them;
 *  - a clip that fails three times (or an ElevenLabs key/credit problem,
 *    once) marks the cut failed with the reason, like the page did.
 *
 * The page only starts cuts and shows progress.
 */

type Project = typeof creativeProjects.$inferSelect;
type Clip = typeof creativeClips.$inferSelect;
type Cut = typeof creativeCuts.$inferSelect;

/** Clips one machine cuts at once (Fluid compute shares one process between requests). */
const PER_MACHINE = 2;
/** Tries per clip (or join) before the cut is marked failed. */
const MAX_TRIES = 3;
/** A worker takes new work for this long; a piece on a busy machine can take ~2 min and the route stops at 300 s. */
const WORK_WINDOW_MS = 150_000;
/** Only cuts started in the last 3 days are worked on (older ones wait for Try again). */
const RECENT = sql.raw(`interval '3 days'`);

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const rowsOf = <T>(r: unknown): T[] => (Array.isArray(r) ? r : ((r as { rows?: T[] }).rows ?? [])) as T[];
const message = (err: unknown) => (err instanceof Error ? err.message : String(err));

async function clipsOf(projectId: string): Promise<Clip[]> {
  return db.select().from(creativeClips).where(eq(creativeClips.projectId, projectId)).orderBy(asc(creativeClips.idx));
}

const allRendered = (clips: Clip[]) => clips.length > 0 && clips.every((c) => c.status === "done" && c.videoAssetId);

// ───────────────────────── start ─────────────────────────

/**
 * Start a new cut version once every clip is rendered. Settings and per-clip
 * fixes carry over from the previous version (a re-rendered take starts
 * clean). A cut already running is returned as it is.
 */
export async function startCut(project: Project, note?: string | null): Promise<{ cutId: string; started: boolean } | { error: string }> {
  const clips = await clipsOf(project.id);
  if (!allRendered(clips)) return { error: "The auto-cut starts once every clip is rendered." };
  const base = await latestCut(project.id);
  if (base?.status === "cutting") return { cutId: base.id, started: false };
  // A video made from a hook test: its first cut starts from the original's trims on the clips it reuses.
  const seed = base ? null : (project.hookOf?.cut ?? null);
  const version = (base?.version ?? 0) + 1;
  const [cut] = await db
    .insert(creativeCuts)
    .values({
      projectId: project.id,
      version,
      // A Nexli VSL starts at 1× (the VSL framework: "never speed up the voice"), with its 0.45 s beat.
      settings: base?.settings ?? seed?.settings ?? (isNexliVsl(project) ? VSL_CUT : DEFAULT_CUT),
      plan: clips.map((c) => {
        const carried = seed?.entries[c.id];
        const prev = carried && carried.version === c.version ? carried : entryFor(base, c);
        return { clipId: c.id, version: c.version, overrides: prev.overrides, manual: prev.manual, sections: prev.sections, segments: [], sourceS: 0, keptS: 0, hash: "" };
      }),
      status: "cutting",
      note: note === undefined ? (base ? "New takes" : null) : note ? note.slice(0, 500) : null,
    })
    .returning({ id: creativeCuts.id });
  // The page and the server starting the same video at the same moment: the first one stays, the other steps back.
  const twins = await db
    .select({ id: creativeCuts.id })
    .from(creativeCuts)
    .where(and(eq(creativeCuts.projectId, project.id), eq(creativeCuts.version, version)))
    .orderBy(asc(creativeCuts.createdAt), asc(creativeCuts.id));
  if (twins.length > 1 && twins[0].id !== cut.id) {
    await db.delete(creativeCuts).where(eq(creativeCuts.id, cut.id));
    return { cutId: twins[0].id, started: false };
  }
  return { cutId: cut.id, started: true };
}

/**
 * Videos whose clips all finished while nobody had them open: start their
 * cut, exactly when the page would have (cut-card.tsx) — the first cut when
 * there's no final cut or edit yet, a new one when takes changed.
 */
export async function autoStartCuts(): Promise<number> {
  const projects = await db
    .select()
    .from(creativeProjects)
    .where(and(eq(creativeProjects.status, "clips_ready"), sql`${creativeProjects.updatedAt} > now() - interval '2 days'`))
    .limit(60);
  let started = 0;
  for (const project of projects) {
    try {
      const clips = await clipsOf(project.id);
      if (!allRendered(clips)) continue;
      const latest = await latestCut(project.id);
      if (latest?.status === "cutting") continue;
      if (!latest) {
        const [final] = await db
          .select({ id: creativeAssets.id })
          .from(creativeAssets)
          .where(and(eq(creativeAssets.projectId, project.id), eq(creativeAssets.kind, "final_cut")))
          .limit(1);
        const [edit] = await db.select({ id: creativeEdits.id }).from(creativeEdits).where(eq(creativeEdits.projectId, project.id)).limit(1);
        if (final || edit) continue;
      } else {
        const stale =
          latest.plan.some((pl) => clips.find((c) => c.id === pl.clipId)?.version !== pl.version) ||
          clips.some((c) => !latest.plan.some((pl) => pl.clipId === c.id));
        if (!stale) continue;
      }
      const r = await startCut(project);
      if ("cutId" in r && r.started) {
        started++;
        console.info("[cut-runner] started a cut nobody had open:", project.id);
      }
    } catch (err) {
      console.error("[cut-runner] auto-start failed:", project.id, message(err));
    }
  }
  return started;
}

// ───────────────────────── one clip, the join ─────────────────────────

export type PieceResult = { hash: string; keptS: number; cached: boolean } | { pending: true; hash: string };

/**
 * Cut one clip: word timings (once per take) → plan → render the piece, or
 * reuse a cached one. `pending` while another request renders the same piece.
 */
export async function cutPiece(project: Project, cut: Cut, clip: Clip, driver: string): Promise<PieceResult> {
  const dir = await tempDir("cs-cut");
  let claim: string | null = null;
  try {
    let current = clip;
    let video: string | null = null;
    if (!current.transcript || current.transcript.version !== current.version) {
      video = await clipVideoFile(current, dir);
      current = await ensureTranscript(current, video);
    }
    const e = entryFor(cut, clip);
    const plan = planFor(project, current, cut.settings, e.overrides, e.manual, e.sections);
    if (await findPiece(project.id, plan.hash)) return { hash: plan.hash, keptS: plan.keptS, cached: true };
    claim = await claimPiece(project.id, plan.hash, clip, driver);
    if (!claim) return { pending: true, hash: plan.hash };

    video = video ?? (await clipVideoFile(current, dir));
    const out = path.join(dir, `piece-${plan.hash}.mp4`);
    await renderPiece(video, out, plan, cut.settings, project.format);
    // Its true length (an editor timeline places each clip by it).
    const pieceS = await probeDuration(out).catch(() => 0);
    const storagePath = `${project.id}/cut/${plan.hash}.mp4`;
    await writeStorage(storagePath, await fs.readFile(out), "video/mp4");
    // The claim becomes the piece.
    await db
      .update(creativeAssets)
      .set({
        status: "ready",
        storagePath,
        mime: "video/mp4",
        durationMs: Math.round((plan.keptS / cut.settings.speed) * 1000),
        metadata: { clipId: clip.id, hash: plan.hash, version: clip.version, ...(pieceS > 0 ? { durationS: pieceS } : {}) },
      })
      .where(eq(creativeAssets.id, claim));
    claim = null;
    return { hash: plan.hash, keptS: plan.keptS, cached: false };
  } finally {
    if (claim) await releasePiece(claim).catch(() => {});
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

/** Join every clip's piece (same encode → no re-encode) into the rough cut. Returns the clips still missing a piece, or null when joined. */
export async function assembleCut(project: Project, cut: Cut): Promise<{ missing: string[] } | null> {
  const clips = await clipsOf(project.id);
  const plans = clips.map((c) => {
    const e = entryFor(cut, c);
    return planFor(project, c, cut.settings, e.overrides, e.manual, e.sections);
  });
  const pieces = await Promise.all(plans.map((pl) => findPiece(project.id, pl.hash)));
  const missing = clips.filter((_, i) => !pieces[i]).map((c) => c.id);
  if (missing.length > 0) return { missing };

  const dir = await tempDir("cs-join");
  try {
    const files: string[] = [];
    for (let i = 0; i < pieces.length; i++) {
      const file = path.join(dir, `${String(i).padStart(3, "0")}.mp4`);
      await fs.writeFile(file, await readStorage(pieces[i]!.storagePath!));
      files.push(file);
    }
    const out = path.join(dir, "rough.mp4");
    await joinPieces(files, out, dir);
    const storagePath = `${project.id}/cut/rough-v${cut.version}.mp4`;
    await writeStorage(storagePath, await fs.readFile(out), "video/mp4");
    const totalKept = plans.reduce((t, p) => t + p.keptS, 0);
    const [asset] = await db
      .insert(creativeAssets)
      .values({
        projectId: project.id,
        kind: "rough_cut",
        storagePath,
        mime: "video/mp4",
        durationMs: Math.round((totalKept / cut.settings.speed) * 1000),
        source: "autocut",
        metadata: { cutId: cut.id, version: cut.version },
      })
      .returning({ id: creativeAssets.id });
    await db.update(creativeCuts).set({ plan: plans, status: "ready", assetId: asset.id, error: null }).where(eq(creativeCuts.id, cut.id));
    return null;
  } finally {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

/** Give up on a running cut: the card shows the reason and "Try again" (pieces already cut are kept). */
export async function failCut(projectId: string, cutId: string, error: string) {
  await db
    .update(creativeCuts)
    .set({ status: "failed", error: (error || "The cut didn't finish.").slice(0, 500) })
    .where(and(eq(creativeCuts.id, cutId), eq(creativeCuts.projectId, projectId), eq(creativeCuts.status, "cutting")));
  await db.execute(sql`DELETE FROM "creative_cut_work" WHERE "cut_id" = ${cutId}`).catch(() => {});
}

// ───────────────────────── the work list ─────────────────────────

interface Work {
  /** The clip's id (a piece) or the cut's id (the join). */
  key: string;
  kind: "piece" | "join";
  projectId: string;
  cutId: string;
  /** The clip's number, for messages. */
  n: number;
}

/**
 * What's left to do across running cuts, fairest first: videos with the fewest
 * clips being cut go first, then the oldest cut, then clip order. Clips taken
 * by a live claim (here or a page cutting the old way) are left out.
 */
export async function findWork(): Promise<{ items: Work[]; live: number }> {
  const cuts = await db
    .select()
    .from(creativeCuts)
    .where(and(eq(creativeCuts.status, "cutting"), gt(creativeCuts.createdAt, sql`now() - ${RECENT}`)))
    .orderBy(asc(creativeCuts.createdAt))
    .limit(30);
  const liveRows = rowsOf<{ key: string; cut_id: string }>(
    await db.execute(sql`SELECT "key", "cut_id" FROM "creative_cut_work" WHERE "holder" IS NOT NULL AND "at" > now() - ${CUT_CLAIM_STALE}`)
  );
  if (cuts.length === 0) return { items: [], live: liveRows.length };
  const liveKeys = new Set(liveRows.map((r) => r.key));
  const busy = new Map<string, number>();
  for (const r of liveRows) busy.set(r.cut_id, (busy.get(r.cut_id) ?? 0) + 1);

  const projectIds = [...new Set(cuts.map((c) => c.projectId))];
  const [projects, clips] = await Promise.all([
    db.select().from(creativeProjects).where(inArray(creativeProjects.id, projectIds)),
    db.select().from(creativeClips).where(inArray(creativeClips.projectId, projectIds)).orderBy(asc(creativeClips.idx)),
  ]);
  const projectById = new Map(projects.map((p) => [p.id, p]));
  const clipsBy = new Map<string, Clip[]>();
  for (const c of clips) clipsBy.set(c.projectId, [...(clipsBy.get(c.projectId) ?? []), c]);

  const hashed = cuts.map((cut) => {
    const project = projectById.get(cut.projectId);
    const list = clipsBy.get(cut.projectId) ?? [];
    return { cut, project, list, hashes: project ? list.map((c) => pieceHash(project, cut, c)) : [] };
  });
  const allHashes = [...new Set(hashed.flatMap((h) => h.hashes).filter((h): h is string => Boolean(h)))];
  const ready = await readyPieces(projectIds, allHashes);
  // Pieces a page is rendering the old way (cut/clip route): leave them to it.
  const renderingRows = allHashes.length
    ? await db
        .select({ projectId: creativeAssets.projectId, hash: sql<string>`${creativeAssets.metadata}->>'hash'` })
        .from(creativeAssets)
        .where(
          and(
            inArray(creativeAssets.projectId, projectIds),
            eq(creativeAssets.kind, "cut_part"),
            eq(creativeAssets.status, "rendering"),
            gt(creativeAssets.createdAt, sql`now() - ${CUT_CLAIM_STALE}`),
            inArray(sql`${creativeAssets.metadata}->>'hash'`, allHashes)
          )
        )
    : [];
  const rendering = new Set(renderingRows.map((r) => `${r.projectId}:${r.hash}`));

  const items: (Work & { order: [number, number, number] })[] = [];
  hashed.forEach(({ cut, project, list, hashes }, ci) => {
    // Takes still rendering (a re-render from a cut note): the cut waits for them.
    if (!project || !allRendered(list)) return;
    const todo = list.filter((c, i) => {
      const h = hashes[i];
      return !(h && ready.has(`${project.id}:${h}`));
    });
    const b = busy.get(cut.id) ?? 0;
    if (todo.length === 0) {
      if (!liveKeys.has(cut.id)) items.push({ key: cut.id, kind: "join", projectId: project.id, cutId: cut.id, n: 0, order: [b, ci, 0] });
      return;
    }
    for (const c of todo) {
      const h = hashes[list.indexOf(c)];
      if (liveKeys.has(c.id) || (h && rendering.has(`${project.id}:${h}`))) continue;
      items.push({ key: c.id, kind: "piece", projectId: project.id, cutId: cut.id, n: c.idx + 1, order: [b, ci, c.idx] });
    }
  });
  items.sort((a, b) => a.order[0] - b.order[0] || a.order[1] - b.order[1] || a.order[2] - b.order[2]);
  return { items: items.map((w) => ({ key: w.key, kind: w.kind, projectId: w.projectId, cutId: w.cutId, n: w.n })), live: liveRows.length };
}

/**
 * Claim one piece of work, if fewer than CUTS_AT_ONCE are being cut. A claim
 * left by a worker that died counts as a failed try. Returns the tries so far
 * (and the last error), "full" when every cutter is busy, or null when someone
 * else took it.
 */
async function claim(item: Work, holder: string): Promise<{ tries: number; error: string | null } | "full" | null> {
  for (let attempt = 0; attempt < 6; attempt++) {
    const result = await withGate(2, async () => {
      const [{ live }] = rowsOf<{ live: number }>(
        await db.execute(sql`SELECT count(*)::int AS "live" FROM "creative_cut_work" WHERE "holder" IS NOT NULL AND "at" > now() - ${CUT_CLAIM_STALE}`)
      );
      if (live >= CUTS_AT_ONCE) return "full" as const;
      const rows = rowsOf<{ tries: number; error: string | null }>(
        await db.execute(sql`
          INSERT INTO "creative_cut_work" ("key", "project_id", "cut_id", "kind", "holder", "at", "tries", "error")
          VALUES (${item.key}::uuid, ${item.projectId}::uuid, ${item.cutId}::uuid, ${item.kind}, ${holder}, now(), 0, NULL)
          ON CONFLICT ("key") DO UPDATE SET
            "holder" = EXCLUDED."holder",
            "at" = now(),
            "kind" = EXCLUDED."kind",
            "project_id" = EXCLUDED."project_id",
            "tries" = CASE
              WHEN "creative_cut_work"."cut_id" <> EXCLUDED."cut_id" THEN 0
              WHEN "creative_cut_work"."holder" IS NOT NULL THEN "creative_cut_work"."tries" + 1
              ELSE "creative_cut_work"."tries" END,
            "error" = CASE
              WHEN "creative_cut_work"."cut_id" <> EXCLUDED."cut_id" THEN NULL
              WHEN "creative_cut_work"."holder" IS NOT NULL THEN 'The server stopped while cutting it (out of time or memory), three times.'
              ELSE "creative_cut_work"."error" END,
            "cut_id" = EXCLUDED."cut_id"
          WHERE "creative_cut_work"."holder" IS NULL OR "creative_cut_work"."at" < now() - ${CUT_CLAIM_STALE}
          RETURNING "tries", "error"
        `)
      );
      return rows.length > 0 ? rows[0] : ("taken" as const);
    });
    if (result === "taken") return null;
    if (result !== null) return result;
    // The gate is held by another worker for a moment.
    await sleep(250 + Math.random() * 500);
  }
  return null;
}

async function done(key: string, holder: string) {
  await db.execute(sql`DELETE FROM "creative_cut_work" WHERE "key" = ${key}::uuid AND "holder" = ${holder}`);
}

/** Let go without counting a try (someone else is on it). */
async function release(key: string, holder: string) {
  await db.execute(sql`UPDATE "creative_cut_work" SET "holder" = NULL WHERE "key" = ${key}::uuid AND "holder" = ${holder}`);
}

async function failed(key: string, holder: string, error: string): Promise<number> {
  const [row] = rowsOf<{ tries: number }>(
    await db.execute(sql`
      UPDATE "creative_cut_work" SET "holder" = NULL, "tries" = "tries" + 1, "error" = ${error.slice(0, 500)}
      WHERE "key" = ${key}::uuid AND "holder" = ${holder}
      RETURNING "tries"
    `)
  );
  return row?.tries ?? MAX_TRIES;
}

/** A problem no retry fixes: the cut stops at once with it. */
const fatal = (msg: string) => /ElevenLabs|ELEVENLABS_API_KEY|has no rendered video|video is missing/i.test(msg);

// ───────────────────────── the worker ─────────────────────────

/** Clips this machine is cutting now (Fluid compute shares one process between requests). */
let onThisMachine = 0;

/**
 * Take work until there's none, every cutter is busy, this machine has two
 * going, or the window closes. Returns why it stopped ("time" = more to do,
 * the caller sends another worker).
 */
export async function runCutWorker(): Promise<{ done: number; stopped: "nothing" | "full" | "machine" | "time" }> {
  const started = Date.now();
  const holder = randomUUID();
  let finished = 0;
  for (;;) {
    if (Date.now() - started > WORK_WINDOW_MS) return { done: finished, stopped: "time" };
    if (onThisMachine >= PER_MACHINE) return { done: finished, stopped: "machine" };
    // Held from here, so two requests on this machine can't both see a free spot.
    onThisMachine++;
    try {
      const { items, live } = await findWork();
      if (items.length === 0) return { done: finished, stopped: "nothing" };
      if (live >= CUTS_AT_ONCE) return { done: finished, stopped: "full" };
      let got: { item: Work; tries: number; error: string | null } | null = null;
      for (const item of items.slice(0, 8)) {
        const c = await claim(item, holder);
        if (c === "full") return { done: finished, stopped: "full" };
        if (c) {
          got = { item, ...c };
          break;
        }
      }
      if (!got) return { done: finished, stopped: "full" };
      if (await work(got.item, got.tries, got.error, holder)) finished++;
      // More waiting than cutters on it, and room for another: send a worker (it may land on a free machine).
      if (items.length > live + 1 && live + 1 < CUTS_AT_ONCE) void kickCutWorkers(1).catch(() => {});
    } finally {
      onThisMachine--;
    }
  }
}

/** Do one claimed piece of work. Returns true when a piece was cut or a cut joined. */
async function work(item: Work, tries: number, lastError: string | null, holder: string): Promise<boolean> {
  const label = item.kind === "piece" ? `Clip ${item.n}` : "Joining the clips";
  if (tries >= MAX_TRIES) {
    await failCut(item.projectId, item.cutId, `${label}: ${lastError ?? "it kept failing."}`);
    return false;
  }
  const [[project], [cut]] = await Promise.all([
    db.select().from(creativeProjects).where(eq(creativeProjects.id, item.projectId)).limit(1),
    db.select().from(creativeCuts).where(eq(creativeCuts.id, item.cutId)).limit(1),
  ]);
  if (!project || !cut || cut.status !== "cutting") {
    await done(item.key, holder);
    return false;
  }
  const t0 = Date.now();
  try {
    if (item.kind === "piece") {
      const [clip] = await db.select().from(creativeClips).where(eq(creativeClips.id, item.key)).limit(1);
      if (!clip || clip.projectId !== project.id || clip.status !== "done") {
        await done(item.key, holder);
        return false;
      }
      const r = await cutPiece(project, cut, clip, holder);
      if ("pending" in r) {
        await release(item.key, holder);
        return false;
      }
      await done(item.key, holder);
      if (!r.cached) console.info(`[cut-runner] cut clip ${item.n} of ${project.id} in ${Math.round((Date.now() - t0) / 1000)} s`);
      return true;
    }
    const r = await assembleCut(project, cut);
    await done(item.key, holder);
    if (r) return false;
    await db.execute(sql`DELETE FROM "creative_cut_work" WHERE "cut_id" = ${cut.id}`).catch(() => {});
    console.info(`[cut-runner] joined ${project.id} v${cut.version} in ${Math.round((Date.now() - t0) / 1000)} s`);
    return true;
  } catch (err) {
    const msg = message(err);
    console.error(`[cut-runner] ${label} of ${project.id} failed:`, msg);
    const n = await failed(item.key, holder, msg).catch(() => MAX_TRIES);
    if (n >= MAX_TRIES || fatal(msg)) await failCut(project.id, cut.id, `${label}: ${msg}`);
    return false;
  }
}

// ───────────────────────── sending workers ─────────────────────────

/**
 * Send up to `want` workers (default: as many as there are free cutters and
 * clips waiting). Each is its own request to /api/cron/cut-worker, so Vercel
 * can run them on different machines. Production only (the cron and the
 * portal's own address live there).
 */
export async function kickCutWorkers(want = CUTS_AT_ONCE): Promise<number> {
  if (process.env.VERCEL_ENV !== "production" || !process.env.CRON_SECRET) return 0;
  const { items, live } = await findWork();
  const n = Math.min(want, CUTS_AT_ONCE - live, items.length);
  if (n <= 0) return 0;
  const base = (process.env.NEXT_PUBLIC_PORTAL_URL || "https://portal.nexli.net").replace(/\/+$/, "");
  await Promise.all(
    Array.from({ length: n }, (_, i) =>
      sleep(i * 300).then(() =>
        fetch(`${base}/api/cron/cut-worker`, {
          method: "POST",
          headers: { authorization: `Bearer ${process.env.CRON_SECRET}` },
          signal: AbortSignal.timeout(10_000),
        })
          .then((r) => {
            if (!r.ok) console.warn("[cut-runner] worker didn't start:", r.status);
          })
          .catch((err) => console.warn("[cut-runner] worker didn't start:", message(err)))
      )
    )
  );
  return n;
}
