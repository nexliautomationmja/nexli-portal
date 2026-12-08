import { and, asc, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import {
  creativeAssets,
  creativeClips,
  creativeCuts,
  creativeEdits,
  creativeFeedRenders,
  creativeProjects,
  isWaiting,
  type ClipFields,
  type ManusActivitySnapshot,
  type SceneSlot,
  type ScriptSnapshot,
  type SourceMeta,
} from "@/lib/creative-studio/tables";
import { buildKlingPrompt, clipDuration, isStory, klingModelForClip, presenterOf, watchClipDuration } from "@/lib/creative-studio/prompts";
import { signPaths } from "@/lib/creative-studio/storage";
import { claimLive, sourceTranscriptLines } from "@/lib/creative-studio/reaction-shared";
import { framesToRedescribe, takeOutdated } from "@/lib/creative-studio/remake-shared";
import { normalizeCopy } from "@/lib/creative-studio/ad-copy";
import { firmBrief, studioById, studioRef } from "@/lib/creative-studio/studios";
import type { ReferenceVideo, ScriptInput } from "@/lib/creative-studio/script";
import { recreateEvidence, recreateFocus } from "@/lib/creative-studio/recreate-focus";
import { VSL_RULES } from "@/lib/creative-studio/rules.generated";
import { isNexliVsl, VSL_AUDIENCE_LINE, vslAudienceOf } from "@/lib/creative-studio/vsl-shared";
import { scoreEligible, scoreIsCurrent, scriptKey } from "@/lib/creative-studio/script-score-shared";
import { ownCutOf, ownCutView, sourceLengthOf, type OwnCutView } from "@/lib/creative-studio/own-cut";
import { screenView } from "@/lib/creative-studio/screen-meta";
import { cutProgress } from "@/lib/creative-studio/cut-plans";
import type { TranscriptWord } from "@/lib/creative-studio/tables";
export { scoreEligible };

type Project = typeof creativeProjects.$inferSelect;
type Clip = typeof creativeClips.$inferSelect;
type Asset = typeof creativeAssets.$inferSelect;

export function clipFieldsOf(c: Clip): ClipFields {
  return {
    section: c.section,
    speaker: c.speaker ?? null,
    line: c.line,
    register: c.register,
    action: c.action,
    editNote: c.editNote,
    cues: c.cues,
    listenerReactions: c.listenerReactions ?? [],
    kind: c.kind ?? "to_camera",
    frameId: c.frameAssetId ?? null,
    // Only a reaction video's watch clips have one (every other clip reads exactly as before).
    ...(c.watch ? { watch: c.watch } : {}),
    // Only an on-screen video's lines with a clip on screen.
    ...(c.show ? { show: c.show } : {}),
  };
}

/** The creative_clips columns a clip's fields write (its scene goes in frame_asset_id, set by the caller). */
export function clipColumns(f: ClipFields) {
  return {
    section: f.section,
    speaker: f.speaker ?? null,
    line: f.line,
    register: f.register,
    action: f.action,
    editNote: f.editNote,
    cues: f.cues,
    listenerReactions: f.listenerReactions,
    kind: f.kind ?? "to_camera",
    watch: f.kind === "silent" ? f.watch ?? null : null,
    show: f.kind !== "silent" ? f.show ?? null : null,
  };
}

/** Duration + full Kling prompt + model for a clip, from the project's format, rig, frame (scenes) and presenter. */
export function derivedClip(project: Project, fields: ClipFields) {
  return {
    // A reaction video's watch clip lasts as long as the part of the video she watches.
    durationS: fields.kind === "silent" && fields.watch ? watchClipDuration(fields.watch) : clipDuration(fields.kind === "silent" ? "" : fields.line),
    prompt: buildKlingPrompt({
      format: project.format,
      rig: project.rig,
      frame: project.frameSpec,
      clip: fields,
      presenter: presenterOf(project),
    }),
    model: klingModelForClip(project.rig, project.frameSpec, fields),
  };
}

/**
 * The video's scenes in story order. A classic one-frame video (scenes null)
 * has one scene: its opening frame.
 */
export function scenesOf(project: Pick<Project, "scenes">, frames: Pick<Asset, "id">[]): SceneSlot[] {
  if (project.scenes) return project.scenes;
  const first = frames[0];
  return first ? [{ id: first.id, label: "", shot: "", frameId: first.id }] : [];
}

/** A story video: several scenes, a chosen presenter, or a script already written as a story. */
export function storyVideo(project: Project, scenes: SceneSlot[], mode: "write" | "change"): boolean {
  if (mode === "change") return isStory(project.frameSpec);
  return scenes.filter((s) => s.frameId).length > 1 || Boolean(project.presenter);
}

/**
 * What Claude needs to write ("write") or change ("change") this video's
 * script. One-frame videos send exactly what they always did: every frame
 * when writing (`classicFrames: "all"`), the opening frame otherwise.
 */
export async function scriptInputFor(
  project: Project,
  mode: "write" | "change",
  classicFrames: "all" | "first" = mode === "write" ? "all" : "first"
): Promise<ScriptInput> {
  const frames = await framesOf(project.id);
  const scenes = scenesOf(project, frames).filter((s) => s.frameId);
  const story = storyVideo(project, scenes, mode);
  const studio = await studioById(project.ownerId, project.studioId);
  const reference = await referenceVideoOf(project);
  // A YouTube Studio chapter: the YouTube rules, the video's outline and this chapter's place (Nov 29 2026).
  // Recreating in Nexli's own studio: written for the current offer and to the grader's points, with his hook results.
  // One of Nexli's own VSLs: the Nexli VSL framework (v3), with the approved script as the model (Nov 30 2026).
  const nexliVsl = isNexliVsl(project);
  const recreate = reference && studio.id === null ? recreateFocus(await recreateEvidence(project.ownerId)) : "";
  const addendum = project.youtubeVideoId
    ? ((await (await import("@/lib/youtube-studio/focus")).youtubeFocus(project.youtubeVideoId, project.youtubeIndex ?? 0)) ?? "")
    : nexliVsl
      ? `${VSL_RULES}\n\n${VSL_AUDIENCE_LINE[vslAudienceOf(project.brief)]}${recreate}`
      : recreate;
  const base = {
    title: project.title,
    format: project.format,
    rig: project.rig,
    brief: project.brief,
    firm: firmBrief(studio),
    ...(reference ? { reference } : {}),
    ...(addendum ? { addendum } : {}),
    ...(nexliVsl ? { longForm: true } : {}),
  };
  if (!story) {
    const pick = classicFrames === "all" ? frames : frames.slice(0, 1);
    const signed = await signPaths(pick.map((f) => f.storagePath));
    return { ...base, frameUrls: pick.map((f) => (f.storagePath ? signed.get(f.storagePath) : undefined)).filter(Boolean) as string[] };
  }
  const byId = new Map(frames.map((f) => [f.id, f]));
  const sceneFrames = scenes.slice(0, 8).flatMap((sc) => {
    const f = sc.frameId ? byId.get(sc.frameId) : undefined;
    return f?.storagePath ? [{ sc, path: f.storagePath }] : [];
  });
  const signed = await signPaths(sceneFrames.map((x) => x.path));
  const list = sceneFrames
    .map(({ sc, path }) => ({ frameId: sc.frameId as string, label: sc.label, url: signed.get(path) ?? "" }))
    .filter((x) => x.url);
  return { ...base, frameUrls: list.map((x) => x.url), story: { scenes: list }, presenter: presenterOf(project) };
}

/** The words of the video to recreate (the score's "copied from the reference" check), or null. */
export async function referenceTextOf(project: Project): Promise<string | null> {
  const id = project.media?.mode === "recreate" ? project.media.ids[0] : null;
  if (!id) return null;
  const [a] = await db
    .select({ metadata: creativeAssets.metadata })
    .from(creativeAssets)
    .where(and(eq(creativeAssets.id, id), eq(creativeAssets.projectId, project.id), eq(creativeAssets.kind, "media_video")))
    .limit(1);
  const m = (a?.metadata ?? {}) as SourceMeta;
  return m.text?.trim() || (m.words ?? []).map((w) => w.text).join(" ").trim() || null;
}

/** A video to recreate, as the script writer reads it (null when there's none or it isn't read yet). */
async function referenceVideoOf(project: Project): Promise<ReferenceVideo | null> {
  const id = project.media?.mode === "recreate" ? project.media.ids[0] : null;
  if (!id) return null;
  const [a] = await db
    .select()
    .from(creativeAssets)
    .where(and(eq(creativeAssets.id, id), eq(creativeAssets.projectId, project.id), eq(creativeAssets.kind, "media_video")))
    .limit(1);
  const m = (a?.metadata ?? {}) as SourceMeta;
  if (!a || !m.analyzedAt) return null;
  // Up to 12 stills spread through it (enough to read the beats and the look).
  const all = m.stills ?? [];
  const step = Math.max(1, Math.ceil(all.length / 12));
  const stills = all.filter((_, i) => i % step === 0).slice(0, 12);
  const signed = await signPaths(stills.map((st) => st.path), 2 * 3600);
  return {
    durationS: a.durationMs ? a.durationMs / 1000 : stills[stills.length - 1]?.t ?? 0,
    lines: sourceTranscriptLines(m.words ?? []),
    stills: stills.map((st) => ({ t: st.t, url: signed.get(st.path) ?? "" })).filter((st) => st.url),
  };
}

export async function framesOf(projectId: string) {
  return db
    .select()
    .from(creativeAssets)
    .where(and(eq(creativeAssets.projectId, projectId), eq(creativeAssets.kind, "frame")))
    .orderBy(asc(creativeAssets.sort), asc(creativeAssets.createdAt));
}

export async function clipsOf(projectId: string) {
  return db
    .select()
    .from(creativeClips)
    .where(eq(creativeClips.projectId, projectId))
    .orderBy(asc(creativeClips.idx));
}

/** Your own video's upload: whether Scribe has heard it, and its auto-cut for the page (null until the fillers are found). */
function ownCutDetail(f: Asset): { heard: boolean; ownCut: OwnCutView | null } {
  const words = ((f.metadata ?? {}) as { words?: TranscriptWord[] }).words;
  const info = ownCutOf(f);
  return {
    heard: Array.isArray(words),
    ownCut: info ? ownCutView(words ?? [], sourceLengthOf(f, words ?? []), info) : null,
  };
}

/** Everything the project page needs, with signed frame URLs. */
export async function projectDetail(project: Project) {
  const [frames, clips, extras, cuts, edits, studio, feeds] = await Promise.all([
    framesOf(project.id),
    clipsOf(project.id),
    db
      .select()
      .from(creativeAssets)
      .where(and(eq(creativeAssets.projectId, project.id), inArray(creativeAssets.kind, ["frame_option", "manus_task", "final_cut", "render", "feed_render", "ad_copy", "source_video", "media_video", "broll", "screen_video"])))
      .orderBy(asc(creativeAssets.createdAt)),
    db.select().from(creativeCuts).where(eq(creativeCuts.projectId, project.id)).orderBy(asc(creativeCuts.version)),
    db.select().from(creativeEdits).where(eq(creativeEdits.projectId, project.id)).orderBy(asc(creativeEdits.version)),
    studioById(project.ownerId, project.studioId),
    db.select().from(creativeFeedRenders).where(eq(creativeFeedRenders.projectId, project.id)),
  ]);
  // A cut the server is working on (cut-runner.ts): how far it is, for the card.
  const runningCut = [...cuts].reverse().find((c) => c.status === "cutting") ?? null;
  const runningProgress = runningCut ? await cutProgress(project, runningCut, clips).catch(() => null) : null;
  const cutAssetIds = cuts.map((c) => c.assetId).filter((v): v is string => Boolean(v));
  const cutAssets = cutAssetIds.length ? await db.select().from(creativeAssets).where(inArray(creativeAssets.id, cutAssetIds)) : [];
  const cutPath = new Map(cutAssets.map((a) => [a.id, a.storagePath]));
  const options = extras.filter((a) => a.kind === "frame_option");
  const manusTasks = extras.filter((a) => a.kind === "manus_task");
  const finalCuts = extras.filter((a) => a.kind === "final_cut");
  const renders = new Map(extras.filter((a) => a.kind === "render" || a.kind === "feed_render").map((a) => [a.id, a.storagePath]));
  const feedOf = new Map(feeds.map((f) => [f.editId, f]));
  const videoIds = clips.map((c) => c.videoAssetId).filter((v): v is string => Boolean(v));
  const videos = videoIds.length
    ? await db.select().from(creativeAssets).where(inArray(creativeAssets.id, videoIds))
    : [];
  const videoPath = new Map(videos.map((v) => [v.id, v.storagePath]));
  // A reaction video's source: the upload, its light copy and its stills.
  const source = project.reaction ? extras.find((a) => a.kind === "source_video" && a.id === project.reaction?.sourceId) ?? null : null;
  const sourceMeta = (source?.metadata ?? {}) as SourceMeta;
  // Videos shown on screen / to recreate, in upload order (clip 1, 2, …).
  const mediaById = new Map(extras.filter((a) => a.kind === "media_video").map((a) => [a.id, a]));
  const media = (project.media?.ids ?? []).map((id) => mediaById.get(id)).filter((a): a is Asset => Boolean(a));
  const mediaFiles = media.flatMap((a) => {
    const m = (a.metadata ?? {}) as SourceMeta;
    return [a.storagePath, m.proxyPath, ...(m.stills ?? []).map((st) => st.path)];
  });
  // A YouTube chapter's stock B-roll shots (youtube-studio/broll.ts), for the edit's preview.
  const broll = extras.filter((a) => a.kind === "broll" && a.status === "ready" && a.storagePath);
  // AI avatars popping up in Daniela's new-way edits (avatar-broll.ts): their videos' cuts, for the preview.
  const avatarIds = [...new Set(edits.flatMap((e) => (e.props?.media?.clips ?? []).filter((c) => c.avatar).map((c) => c.mediaId)))];
  const avatarCuts = avatarIds.length
    ? await db.select().from(creativeAssets).where(and(inArray(creativeAssets.id, avatarIds), eq(creativeAssets.kind, "final_cut")))
    : [];
  // Your own video's screen recording (the newest; screen-meta.ts).
  const screenAsset = project.ownVideo ? [...extras].reverse().find((a) => a.kind === "screen_video") ?? null : null;
  const signed = await signPaths(
    [
      ...mediaFiles,
      ...(screenAsset ? [screenAsset.storagePath] : []),
      ...broll.map((a) => a.storagePath),
      ...avatarCuts.map((a) => a.storagePath),
      ...[...frames, ...videos, ...options, ...finalCuts, ...cutAssets, ...extras.filter((a) => a.kind === "render" || a.kind === "feed_render")].map((a) => a.storagePath),
      ...(source ? [source.storagePath, sourceMeta.proxyPath, ...(sourceMeta.stills ?? []).map((st) => st.path)] : []),
    ],
    6 * 3600
  );
  const url = (path: string | null) => (path ? signed.get(path) ?? null : null);
  // Renders too big to copy into storage stay in the Lambda bucket (signed there).
  // (Keyed by the edit's id, or the feed version's.)
  const s3Outputs = new Map<string, string>();
  // …and a second link that saves the file: browsers ignore <a download> on S3's links (presignDownload).
  const s3Downloads = new Map<string, string>();
  const onS3 = [...edits, ...feeds].filter((e) => e.status === "done" && !e.outputAssetId && e.outputKey && e.renderBucket);
  if (onS3.length) {
    const { mp4Name, presignDownload, presignOutput } = await import("@/lib/creative-studio/remotion");
    const editById = new Map(edits.map((e) => [e.id, e]));
    const nameOf = (e: (typeof onS3)[number]) => {
      const feedOfEdit = "editId" in e ? editById.get(e.editId) : undefined;
      const ed = feedOfEdit ?? ("version" in e ? e : undefined);
      const tail = feedOfEdit ? ["feed-4x5"] : project.format === "vsl_16x9" ? [] : ["reels-9x16"];
      return mp4Name(project.title, ...(ed ? [ed.style, `v${ed.version}`] : []), ...tail);
    };
    await Promise.all(
      onS3.map(async (e) => {
        const [u, d] = await Promise.all([
          presignOutput(e.renderBucket!, e.outputKey!).catch(() => null),
          presignDownload(e.renderBucket!, e.outputKey!, nameOf(e)).catch(() => null),
        ]);
        if (u) s3Outputs.set(e.id, u);
        if (d) s3Downloads.set(e.id, d);
      })
    );
  }
  const latestEditId = edits[edits.length - 1]?.id;
  const frameById = new Map(frames.map((f) => [f.id, f]));
  return {
    /** The video's scenes in story order (one for a classic one-frame video). */
    scenes: scenesOf(project, frames).map((sc, i) => {
      const f = sc.frameId ? frameById.get(sc.frameId) : undefined;
      return {
        id: sc.id,
        number: i + 1,
        label: sc.label,
        shot: sc.shot,
        frameId: sc.frameId,
        url: f?.storagePath ? signed.get(f.storagePath) ?? null : null,
        width: f?.width ?? null,
        height: f?.height ?? null,
      };
    }),
    /** The script was written as a story (scene descriptions per frame). */
    story: isStory(project.frameSpec),
    project: {
      id: project.id,
      title: project.title,
      format: project.format,
      rig: project.rig,
      brief: project.brief,
      frameSpec: project.frameSpec,
      status: project.status,
      scriptNotes: project.scriptNotes,
      scriptVersion: project.scriptVersion,
      history: (project.scriptHistory ?? []).map((h) => ({
        version: h.version,
        createdAt: h.createdAt,
        reason: h.reason,
        clips: h.clips.length,
      })),
      direction: project.brief?.direction ?? "",
      batchId: project.batchId ?? null,
      /** A chapter of a YouTube Studio video or a free training (its page links back to it); null on every other video. */
      youtube: project.youtubeVideoId ? { videoId: project.youtubeVideoId, index: project.youtubeIndex ?? 0, training: await isTrainingChapter(project.youtubeVideoId) } : null,
      /** Your own video, dropped in for the Remotion edit only (the Remotion tab): no frame, script or clips. */
      ownVideo: project.ownVideo,
      /** Which studio this video lives in (Nexli's or a client firm's). */
      studio: studioRef(studio),
      /** The chosen presenter (null = the studio's default: Daniela in Nexli's studio). */
      presenter: project.presenter ?? null,
      /** Scripts recreated in Nexli's studio are scored out of 100 on the grader's points (script-score-shared.ts). */
      scoreEligible: scoreEligible(project),
      /** The script's score; `stale` once the lines changed since it was scored. */
      scriptScore: project.scriptScore
        ? { ...project.scriptScore, stale: !scoreIsCurrent(project.scriptScore, scriptKey(clips.map((c) => ({ section: c.section, line: c.line })))) }
        : null,
      /** Made from a hook test: the original video, the new hook, and whether the original's edit can be put on it. */
      hookOf: project.hookOf
        ? {
            testId: project.hookOf.testId,
            projectId: project.hookOf.projectId,
            title: project.hookOf.title,
            line: project.hookOf.line,
            look: project.hookOf.look ? { style: project.hookOf.look.style, instruction: project.hookOf.look.instruction ?? null } : null,
            trims: Object.values(project.hookOf.cut?.entries ?? {}).filter((e) => e.manual || e.sections.length || e.overrides.length).length,
          }
        : null,
      approvedAt: project.approvedAt?.toISOString() ?? null,
      updatedAt: project.updatedAt.toISOString(),
    },
    frames: frames.map((f) => ({
      id: f.id,
      url: f.storagePath ? signed.get(f.storagePath) ?? null : null,
      width: f.width,
      height: f.height,
      source: f.source,
      sort: f.sort,
    })),
    frameOptions: options.map((o) => ({
      id: o.id,
      url: url(o.storagePath),
      width: o.width,
      height: o.height,
      /** The scene Manus made it for (a scene's own redo), else any. */
      sceneId: ((o.metadata ?? {}) as { sceneId?: string }).sceneId ?? null,
    })),
    manus: manusTasks.map((t) => ({
      id: t.id,
      status: t.status,
      error: t.error,
      shot: ((t.metadata ?? {}) as { shot?: string }).shot ?? "",
      /** The scenes it's making: a storyboard's, or one scene's redo. */
      scenes: ((t.metadata ?? {}) as { storyboard?: string[] }).storyboard ?? (((t.metadata ?? {}) as { sceneId?: string }).sceneId ? [((t.metadata ?? {}) as { sceneId: string }).sceneId] : []),
      taskUrl: ((t.metadata ?? {}) as { taskUrl?: string | null }).taskUrl ?? null,
      activity: ((t.metadata ?? {}) as { activity?: ManusActivitySnapshot }).activity ?? null,
      waiting:
        t.status === "waiting"
          ? (((t.metadata ?? {}) as { waiting?: { kind: "question" | "confirm"; prompt: string; options: string[] } }).waiting ?? null)
          : null,
      startedAt: t.createdAt.toISOString(),
    })),
    finalCuts: finalCuts.map((f) => ({
      id: f.id,
      url: url(f.storagePath),
      note: ((f.metadata ?? {}) as { note?: string }).note ?? "",
      filename: ((f.metadata ?? {}) as { filename?: string }).filename ?? "final cut",
      /** Its shape as the browser read it at upload (null for older uploads). */
      width: f.width ?? null,
      height: f.height ?? null,
      /** Its size and length (your own video: too heavy a file crashes the renders; render-copy.ts). */
      sizeBytes: ((f.metadata ?? {}) as { sizeBytes?: number }).sizeBytes ?? null,
      durationS: f.durationMs ? f.durationMs / 1000 : null,
      /** Your own video: Scribe has heard it, and its auto-cut (fillers out, 1.2×) once found. */
      ...(project.ownVideo ? ownCutDetail(f) : {}),
      uploadedAt: f.createdAt.toISOString(),
    })),
    cuts: cuts.map((c) => ({
      id: c.id,
      version: c.version,
      status: c.status,
      note: c.note,
      error: c.error,
      settings: c.settings,
      plan: c.plan.map((pl) => ({
        clipId: pl.clipId,
        version: pl.version,
        segments: pl.segments,
        sourceS: pl.sourceS,
        keptS: pl.keptS,
        overrides: pl.overrides ?? [],
        manual: pl.manual ?? null,
        sections: pl.sections ?? [],
      })),
      url: c.assetId ? url(cutPath.get(c.assetId) ?? null) : null,
      /** While the server cuts it: clips cut so far, being cut, or waiting for a free cutter. */
      progress: c.id === runningCut?.id ? runningProgress : null,
      createdAt: c.createdAt.toISOString(),
    })),
    edits: edits.map((e) => ({
      id: e.id,
      version: e.version,
      style: e.style,
      status: e.status,
      progress: e.progress,
      /** In line for a free AWS Lambda slot (render-queue.ts). */
      waiting: isWaiting(e),
      renderAttempts: e.renderAttempts,
      renderCrashes: e.renderCrashes,
      finalCutId: e.finalCutAssetId,
      durationS: e.props.durationS,
      // The full layout only for the newest version (VSL word lists are long).
      props: e.id === latestEditId ? e.props : null,
      notes: e.notes,
      note: e.note,
      error: e.error,
      specs: e.specs ?? null,
      outputUrl: e.outputAssetId ? url(renders.get(e.outputAssetId) ?? null) : s3Outputs.get(e.id) ?? null,
      /** Only for renders kept on S3: the link that saves the file (storage links download via ?download=). */
      outputDownloadUrl: s3Downloads.get(e.id) ?? null,
      /** The render's 4:5 feed version (feed-render.ts); null = none yet (a VSL never has one). */
      feed: (() => {
        const f = feedOf.get(e.id);
        if (!f) return null;
        return {
          status: f.status,
          progress: f.progress,
          waiting: isWaiting(f),
          error: f.error,
          specs: f.specs ?? null,
          url: f.status === "done" ? (f.outputAssetId ? url(renders.get(f.outputAssetId) ?? null) : s3Outputs.get(f.id) ?? null) : null,
          downloadUrl: f.status === "done" ? s3Downloads.get(f.id) ?? null : null,
        };
      })(),
      createdAt: e.createdAt.toISOString(),
    })),
    /** Frames whose clips have takes from an old frame and whose description hasn't caught up (re-described before a re-make). */
    redescribe: framesToRedescribe(project.frameSpec, clips),
    /** A reaction video: the video she reacts to (null on every other video). */
    reaction: project.reaction
      ? {
          /** The source the script was written for (another one = rewrite the script). */
          scriptFor: project.reaction.scriptFor ?? null,
          source: source ? sourceDetail(source, sourceMeta, url) : null,
        }
      : null,
    /** Videos shown on screen (clip 1…10) or one video to recreate; null on every other video. */
    media: project.media
      ? {
          mode: project.media.mode,
          /** The clips the script was written for, joined (other clips = rewrite the script). */
          scriptFor: project.media.scriptFor ?? null,
          items: media.map((a) => sourceDetail(a, (a.metadata ?? {}) as SourceMeta, url)),
        }
      : null,
    /** A YouTube chapter's ready B-roll shots (played by the edit's preview like clips on screen). */
    broll: broll.map((a) => {
      const m = (a.metadata ?? {}) as { start?: number; end?: number; query?: string; credit?: string };
      return { id: a.id, proxyUrl: url(a.storagePath), start: m.start ?? 0, end: m.end ?? 0, query: m.query ?? "", credit: m.credit ?? "" };
    }),
    /** The AI avatars' videos that pop up in this video's edits (played by the preview like clips on screen). */
    avatarBroll: avatarCuts.map((a) => ({ id: a.id, proxyUrl: url(a.storagePath) })),
    /** Your own video's screen recording (played beside you in the edit's preview); null when there's none. */
    screen: screenAsset ? screenView(screenAsset, url) : null,
    adCopies: extras
      .filter((a) => a.kind === "ad_copy")
      .map((a) => ({ id: a.id, ...normalizeCopy(a.metadata), createdAt: a.createdAt.toISOString() })),
    clips: clips.map((c) => ({
      id: c.id,
      idx: c.idx,
      ...clipFieldsOf(c),
      durationS: c.durationS,
      prompt: c.prompt,
      model: c.model,
      status: c.status,
      version: c.version,
      error: c.error,
      videoUrl: c.videoAssetId ? signed.get(videoPath.get(c.videoAssetId) ?? "") ?? null : null,
      previousTakes: (c.previous ?? []).length,
      /** Its take was made from another frame than the one it uses now (re-make it from the new one). */
      outdated: takeOutdated(c),
      words: c.transcript && c.transcript.version === c.version ? c.transcript.words : null,
      /** Your own video added as a clip (never made on Kling); null for a Kling clip. */
      upload: c.upload
        ? { filename: c.upload.filename, hasAudio: c.upload.hasAudio ?? null, hdr: Boolean(c.upload.hdr), aspect: c.upload.aspect ?? null }
        : null,
    })),
  };
}

export type ProjectDetail = Awaited<ReturnType<typeof projectDetail>>;

function sourceDetail(a: Asset, m: SourceMeta, url: (path: string | null) => string | null) {
  return {
    id: a.id,
    /** processing | ready | failed */
    status: a.status,
    error: a.error,
    filename: m.filename ?? "video",
    durationS: a.durationMs ? a.durationMs / 1000 : null,
    width: a.width,
    height: a.height,
    url: url(a.storagePath),
    /** The light copy (what the edit plays in the corner); null until it's made. */
    proxyUrl: url(m.proxyPath ?? null),
    analyzed: Boolean(m.analyzedAt),
    analyzeError: m.analyzeError ?? null,
    proxyError: m.proxyError ?? null,
    /** Steps another request is working on right now. */
    running: { analyze: claimLive(m.claims?.analyze), proxy: claimLive(m.claims?.proxy) },
    stills: (m.stills ?? []).map((st) => ({ t: st.t, url: url(st.path) })),
    /** How many words Scribe heard (0 = no speech). */
    words: m.words?.length ?? 0,
    hasAudio: m.hasAudio ?? null,
    summary: m.summary ?? null,
    captioned: m.captioned ?? null,
    /** Ready for the script: read, and light-copied unless it's only a video to recreate. */
    ready: Boolean(m.analyzedAt) && (m.role === "recreate" || Boolean(m.proxyPath)),
    uploadedAt: a.createdAt.toISOString(),
  };
}

/** Snapshot of the current script, for the version history (kept so the user can revert). */
export async function snapshotOf(project: Project, reason: string): Promise<ScriptSnapshot | null> {
  const clips = await clipsOf(project.id);
  if (clips.length === 0) return null;
  return {
    version: project.scriptVersion,
    rig: project.rig,
    createdAt: new Date().toISOString(),
    reason,
    frameSpec: project.frameSpec,
    notes: project.scriptNotes,
    clips: clips.map(clipFieldsOf),
  };
}

/**
 * Replace the project's clips with `clips` (a new script version). The
 * current script is pushed onto the history first. No transactions on
 * neon-http, so rows are replaced delete-then-insert.
 */
export async function replaceScript(
  project: Project,
  next: {
    frameSpec: Project["frameSpec"];
    notes: string | null;
    clips: ClipFields[];
    rig?: Project["rig"];
    title?: string;
  },
  reason: string
): Promise<void> {
  const snapshot = await snapshotOf(project, reason);
  const history = [...(project.scriptHistory ?? []), ...(snapshot ? [snapshot] : [])].slice(-20);
  const version = project.scriptVersion + 1;
  const rig = next.rig ?? project.rig;
  const updated: Project = { ...project, frameSpec: next.frameSpec, rig };
  const frames = await framesOf(project.id);
  const scenes = scenesOf(project, frames);
  const sceneFrames = new Set(scenes.map((sc) => sc.frameId).filter(Boolean));
  const primaryFrame = scenes.find((sc) => sc.frameId)?.frameId ?? frames[0]?.id ?? null;

  await db.delete(creativeClips).where(eq(creativeClips.projectId, project.id));
  if (next.clips.length > 0) {
    await db.insert(creativeClips).values(
      next.clips.map((fields, i) => {
        // A story clip plays in its own scene; anything else opens on scene 1.
        const frameId = fields.frameId && sceneFrames.has(fields.frameId) ? fields.frameId : primaryFrame;
        const f: ClipFields = { ...fields, frameId };
        return {
          projectId: project.id,
          idx: i,
          ...clipColumns(f),
          ...derivedClip(updated, f),
          frameAssetId: frameId,
        };
      })
    );
  }
  await db
    .update(creativeProjects)
    .set({
      frameSpec: next.frameSpec,
      rig,
      ...(next.title && project.title === "Untitled video" ? { title: next.title } : {}),
      scriptNotes: next.notes,
      scriptVersion: version,
      scriptHistory: history,
      status: "scripted",
      approvedAt: null,
      updatedAt: new Date(),
    })
    .where(eq(creativeProjects.id, project.id));
}

/** Editing an approved script unlocks it again. */
export async function touchProject(project: Project): Promise<void> {
  await db
    .update(creativeProjects)
    .set({
      updatedAt: new Date(),
      ...(project.status === "approved" ? { status: "scripted", approvedAt: null } : {}),
    })
    .where(eq(creativeProjects.id, project.id));
}

/** Rebuild every clip's prompt (after the frame description or rig changes). */
export async function rebuildPrompts(project: Project): Promise<void> {
  const clips = await clipsOf(project.id);
  for (const c of clips) {
    // Your own video has no Kling prompt, and its length is the file's.
    if (c.upload) continue;
    const d = derivedClip(project, clipFieldsOf(c));
    await db
      .update(creativeClips)
      .set({ prompt: d.prompt, durationS: d.durationS, model: d.model, updatedAt: new Date() })
      .where(eq(creativeClips.id, c.id));
  }
}

/** Whether a chapter's long video is a free training (Dec 7 2026), not a YouTube video. */
async function isTrainingChapter(videoId: string): Promise<boolean> {
  const { youtubeVideos } = await import("@/lib/youtube-studio/tables");
  const [row] = await db.select({ kind: youtubeVideos.kind }).from(youtubeVideos).where(eq(youtubeVideos.id, videoId)).limit(1);
  return row?.kind === "training";
}
