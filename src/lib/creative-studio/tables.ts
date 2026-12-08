import { db } from "@/db";
import { sql } from "drizzle-orm";
import { boolean, integer, jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { users } from "@/db/schema";
import type { CaptionWord, EditOverlays, EditStyle, PipTrack } from "@/remotion/types";
import type { HookBasis, HookIdea, HookOrigin, HookRead } from "@/lib/creative-studio/hook-shared";
import type { ScriptScore } from "@/lib/creative-studio/script-score-shared";
import type { VslAudience } from "@/lib/creative-studio/vsl-shared";

/**
 * Creative Studio tables (admin-only tab: frame → script → Kling clips →
 * edited video). Defined here rather than in src/db/schema.ts and created
 * lazily with CREATE TABLE IF NOT EXISTS, because this repo has no migration
 * pipeline (same approach as src/lib/client-success-tables.ts). Keep the DDL
 * below in sync with these pgTable definitions.
 *
 * Files are stored by storage path only and signed on read — never store a
 * signed URL (they expire).
 */

export type CreativeFormat = "ad_9x16" | "vsl_16x9";
export type CreativeRig = "solo_locked" | "solo_selfie" | "duo" | "trio";
export type ClipSpeaker = "LEFT" | "CENTER" | "RIGHT" | null;

/**
 * How a clip is shot (story videos; a classic one-frame video is always
 * to_camera): talks into the lens · talks to someone/something in the scene ·
 * acts while their voice narrates · nobody talks.
 */
export type ClipKind = "to_camera" | "in_scene" | "voiceover" | "silent";
export const CLIP_KINDS: ClipKind[] = ["to_camera", "in_scene", "voiceover", "silent"];
export type SceneCamera = "locked" | "selfie" | "handheld";
export type Pronoun = "she" | "he";

/** One person in a story scene, as Claude describes them from the frame. */
export interface ScenePerson {
  /** ONLY when they're alone in the frame. */
  position: "ONLY" | "LEFT" | "CENTER" | "RIGHT";
  /** The video's presenter. */
  presenter: boolean;
  /** "the man on the LEFT in the navy suit" */
  who: string;
  /** §5 Subject style: look, outfit, seat, pose, how they move from it. */
  look: string;
  /** "The man in navy" — for listener directions. */
  shortName: string;
  pronoun: Pronoun;
  /** No longer written (always ""): Kling picks every voice from the frame; only Daniela's is set. */
  voice: string;
}

/** A story scene's description (one per scene frame), written by Claude with the script. */
export interface SceneSpec {
  /** The scene's frame (creative_assets id). */
  frameId: string;
  label: string;
  camera: SceneCamera;
  /** §5 Room: props by side, background left to right, light. */
  setting: string;
  /** Who's in the frame (empty for a shot with nobody in it). */
  people: ScenePerson[];
  /** The frame was replaced after this was written (the script should catch up). */
  stale?: boolean;
}

/**
 * A scene of a story video, in story order: its frame, a short label and
 * (when Claude planned it) the shot Manus was asked for.
 */
export interface SceneSlot {
  id: string;
  label: string;
  shot: string;
  frameId: string | null;
}

/** Claude's read of frames that arrived without a direction, and its question. */
export interface SceneAsk {
  /** The frame ids it looked at, in order (a different set means it's out of date). */
  frames: string[];
  reads: { label: string; read: string }[];
  question: string;
  /** A direction the user could take as is. */
  suggestion: string;
}

/** Who presents a video (a snapshot of creative_presenters; null = the studio's default). */
export interface PresenterInfo {
  id: string;
  name: string;
  pronoun: Pronoun;
  /** Daniela's set voice line; "" for anyone else (Kling picks the voice from the frame). */
  voice: string;
  /** What they look like (Manus uses it when there are no photos). */
  look: string;
  /** An AI avatar from the Avatars tab: `voice` is its designed voice, the same in every clip (absent = any other presenter). */
  avatar?: true;
}

/** One of the 3 voices ElevenLabs designed for an avatar (an mp3 in storage). */
export interface AvatarVoiceOption {
  generatedVoiceId: string;
  path: string;
  durationS: number | null;
}

/** The voices on offer for an avatar that isn't locked in yet. */
export interface AvatarVoiceOptions {
  /** The description they were designed from, and the line they say. */
  description: string;
  sample: string;
  options: AvatarVoiceOption[];
  at: string;
}

/** An avatar's 5-second Kling test clip (Nov 12 2026; replaced by the trial video — kept for old rows). */
export interface AvatarTestClip {
  generationId: string;
  status: "rendering" | "done" | "failed";
  /** The mp4 in storage once it's done. */
  path: string | null;
  error: string | null;
  line: string;
  at: string;
}

/** Manus making more photos of an avatar (when the zip had too few angles). */
export interface AvatarPhotoTask {
  taskId: string;
  taskUrl: string | null;
  status: "running" | "waiting" | "failed";
  /** What Manus is waiting on (an action only the user may approve, in Manus). */
  waiting: string | null;
  error: string | null;
  /** Its first question was answered automatically. */
  answered: boolean;
  at: string;
  /** What Manus is making: 3 more angles (absent, every task before Dec 4 2026) or the seated photo (avatar-seat.ts). */
  purpose?: "angles" | "seat";
}

/** What Claude saw in an avatar's photos (besides what's stored in its own columns). */
export interface AvatarRead {
  age: string;
  /** Name ideas when none was typed. */
  names: string[];
  /** Photo (asset) ids that look like someone else — left out of Kling and Manus. */
  otherPerson: string[];
  notes: string;
  /** Their aura in a few words ("calm, seasoned, quietly confident") — how the trial video is delivered. */
  personality?: string;
  /** The trial video's line: they introduce themselves, in character (absent on avatars read before Nov 12). */
  intro?: string;
  /** The selfie-style photo the trial video starts from (asset id; null = none, the main photo is used). */
  selfie?: string | null;
  /**
   * The seated photo (Dec 4 2026, avatar-seat.ts): sitting in a chair facing the
   * camera like Daniela's seated ads — made by Manus or uploaded. A trial video
   * from it is shot seated, not as a selfie.
   */
  seated?: string | null;
  at: string;
}

export interface CreativeBrief {
  /** What Marcel says the video is about, in his own words (the simple flow). */
  direction?: string;
  /** A Nexli VSL's audience (vsl-shared.ts); absent = "running_ads". */
  vslAudience?: VslAudience;
  /**
   * Frames came in with no direction: what Claude sees in each one and the
   * one question it asks (for the frames listed in `frames`).
   */
  ask?: SceneAsk;
  /** Claude's note on how it split the story into scenes (the storyboard plan). */
  plan?: string;
  oldBelief: string;
  newBelief: string;
  proof: string;
  cta: string;
  requiredLines: string;
  notes: string;
}

export interface FramePosition {
  position: "LEFT" | "CENTER" | "RIGHT";
  /** "the woman on the RIGHT in the olive three-piece suit with a white shirt" */
  who: string;
  /** "the olive three-piece suit with a white shirt" */
  outfit: string;
  /** "The woman in olive" — used for listener directions. */
  shortName: string;
}

/** §5 frame description, written by Claude from the frame image. */
export interface FrameSpec {
  /** Single presenter: "Daniela, the woman with … ; as she talks she moves naturally from this pose" */
  subject: string;
  /** Props by side, background left to right, light. Ends "Warm natural daylight, soft background blur." */
  room: string;
  /** Multi-person: who they are, shared look. */
  base: string;
  /** Multi-person: one entry per position. Empty for a single presenter. */
  positions: FramePosition[];
  /**
   * A story video: one description per scene (subject/room above mirror
   * scene 1). Absent on a classic one-frame video.
   */
  scenes?: SceneSpec[];
  /** The presenter a story script was written for (null = the studio's default). */
  presenterId?: string | null;
  /**
   * A one-frame video re-described for a new frame (clips re-made from it):
   * that frame. Absent = the description is the one the script was written with.
   */
  describedFrameId?: string | null;
}

export interface ListenerReaction {
  shortName: string;
  reaction: string;
}

/** The editable fields of one clip (what a script version snapshots). */
export interface ClipFields {
  section: string;
  speaker: ClipSpeaker;
  line: string;
  register: string;
  action: string;
  editNote: string;
  cues: string;
  listenerReactions: ListenerReaction[];
  /** How it's shot (story videos); absent = to_camera. */
  kind?: ClipKind;
  /** The scene's frame (creative_clips.frame_asset_id); absent = the opening frame. */
  frameId?: string | null;
  /** A reaction video's watch clip: the part of the video she watches. Absent on every other clip. */
  watch?: WatchWindow | null;
  /** An on-screen video's cue: the clip shown while this line plays. Absent on every other clip. */
  show?: ShowCue | null;
}

/**
 * A reaction video (Nov 2026): the presenter holds her phone, opens with a
 * hook, watches a video, then reacts, with the video in the corner of the
 * edit. Null on every other video.
 */
export interface ReactionInfo {
  /** The creative_assets row (kind source_video) she reacts to. */
  sourceId: string;
  /** The source the current script was written for (a different one = the script needs rewriting). */
  scriptFor?: string | null;
}

/**
 * Videos uploaded for another use than a reaction (Nov 2026), creative_assets
 * of kind media_video, in upload order:
 * • onscreen — up to 10 clips shown on screen while the presenter talks;
 * • recreate — one reference video whose structure, hook and pacing the
 *   script copies (and whose look Manus recreates for the frame).
 * Null on every other video (and never together with `reaction`).
 */
export type MediaMode = "onscreen" | "recreate";
export interface MediaInfo {
  mode: MediaMode;
  ids: string[];
  /** The clips the current script was written for, joined (other clips = rewrite the script). */
  scriptFor?: string | null;
}
export const MEDIA_MAX: Record<MediaMode, number> = { onscreen: 10, recreate: 1 };

/** How an on-screen clip shows while the presenter talks. */
export type ShowLayout = "window" | "full" | "split" | "corner";
/** An on-screen cue on a script line: which clip, which part of it (seconds on the clip), and how it shows. */
export interface ShowCue {
  mediaId: string;
  from: number;
  to: number;
  layout: ShowLayout;
}

/** Seconds on the source video's own timeline. */
export interface WatchWindow {
  from: number;
  to: number;
}

/** One still taken from the source video, for Claude to look at. */
export interface SourceStill {
  path: string;
  /** Seconds into the source. */
  t: number;
}

/** creative_assets.metadata of a source_video. */
export interface SourceMeta {
  filename?: string;
  /** The light copy the edit plays in the corner (960 px, 30 fps, H.264, −16 LUFS). */
  proxyPath?: string;
  proxyError?: string;
  stills?: SourceStill[];
  /** What Scribe heard (empty for a video with no speech). */
  words?: TranscriptWord[];
  text?: string;
  analyzedAt?: string;
  analyzeError?: string;
  hasAudio?: boolean;
  fps?: number | null;
  /** In-flight work: when each step was claimed (a claim older than 320 s is dead). */
  claims?: { analyze?: string; proxy?: string };
  /** Claude's one-line read of the video (written with the script). */
  summary?: string;
  /** The video already shows its own captions (so the edit doesn't add a second set). */
  captioned?: boolean;
  /** A media_video only: a recreate reference needs no light copy (it's never shown). */
  role?: MediaMode;
}

export interface ScriptSnapshot {
  version: number;
  rig?: CreativeRig;
  createdAt: string;
  reason: string;
  frameSpec: FrameSpec | null;
  notes: string | null;
  clips: ClipFields[];
}

/**
 * A client firm's own Creative Studio. Nexli's studio is implicit (studio_id
 * null everywhere), so everything made before studios existed stays Nexli's.
 * Every admin in the workspace can open every studio.
 */
export const creativeStudios = pgTable("creative_studios", {
  id: uuid("id").defaultRandom().primaryKey(),
  ownerId: uuid("owner_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  /** What the firm offers, who it serves, where, its call to action — fed to every writer in this studio. */
  about: text("about"),
  website: text("website"),
  /** The firm's portal client account, when it has one (name/logo come from there). */
  clientUserId: uuid("client_user_id").references(() => users.id, { onDelete: "set null" }),
  /** The firm's own AI avatar (a creative_presenters row assigned here): new videos, batches and Photo Ads use it. */
  defaultPresenterId: uuid("default_presenter_id"),
  createdBy: uuid("created_by"),
  archivedAt: timestamp("archived_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

/**
 * Someone who presents videos in a studio, other than the default (Daniela
 * in Nexli's studio): name, pronoun, how they sound and how they look.
 * Their reference photos are creative_assets kind "reference" with
 * presenter_id set.
 */
export const creativePresenters = pgTable("creative_presenters", {
  id: uuid("id").defaultRandom().primaryKey(),
  ownerId: uuid("owner_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  /** null = Nexli's studio. */
  studioId: uuid("studio_id"),
  name: text("name").notNull(),
  pronoun: text("pronoun").$type<Pronoun>().notNull().default("she"),
  /**
   * An avatar's designed voice description (the same "Voice:" line in every
   * clip). Not used for other presenters: Kling picks their voice from the
   * frame (old rows may still hold text).
   */
  voice: text("voice").notNull().default(""),
  /** How they look (Manus works from this when there are no photos). */
  look: text("look").notNull().default(""),
  /**
   * AI avatars (Nov 2026): made in the Avatars tab from a zip of photos, with
   * a voice ElevenLabs designed from what Claude saw, locked in, then
   * assigned to ONE client firm's studio (studio_id moves there with its
   * photos). Unassigned avatars (studio_id null) are only in the library —
   * never offered in Nexli's own videos.
   */
  avatar: boolean("avatar").notNull().default(false),
  /** Marcel's note when creating it ("for estate-planning attorneys"). */
  note: text("note"),
  /** What kind of firm it suits (Claude, editable). */
  bestFor: text("best_for"),
  avatarRead: jsonb("avatar_read").$type<AvatarRead | null>(),
  /** The 3 designed voices to pick from (cleared at lock-in). */
  voiceOptions: jsonb("voice_options").$type<AvatarVoiceOptions | null>(),
  /** The ElevenLabs voice kept at lock-in (null if ElevenLabs couldn't keep it; the sample still works). */
  voiceId: text("voice_id"),
  /** The chosen voice sample (mp3 in storage) and the line it says — Kling's element voice. */
  voicePath: text("voice_path"),
  voiceSample: text("voice_sample"),
  /** The main photo and up to 3 more angles for Kling (asset ids). */
  mainPhotoId: uuid("main_photo_id"),
  klingPhotoIds: jsonb("kling_photo_ids").$type<string[] | null>(),
  lockedAt: timestamp("locked_at"),
  /** Kling Element (face + voice): id, what it was built from, the last error. */
  klingElementId: text("kling_element_id"),
  klingElementHash: text("kling_element_hash"),
  klingElementError: text("kling_element_error"),
  klingElementAt: timestamp("kling_element_at"),
  assignedAt: timestamp("assigned_at"),
  assignedBy: uuid("assigned_by"),
  /** No longer used (the trial video replaced it). */
  testClip: jsonb("test_clip").$type<AvatarTestClip | null>(),
  photoTask: jsonb("photo_task").$type<AvatarPhotoTask | null>(),
  /** Its trial video: a normal Creative Studio video where it introduces itself (auto-cut, captions, download). */
  trialProjectId: uuid("trial_project_id"),
  createdBy: uuid("created_by"),
  archivedAt: timestamp("archived_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const creativeProjects = pgTable("creative_projects", {
  id: uuid("id").defaultRandom().primaryKey(),
  ownerId: uuid("owner_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  /** The person who created it (team member id when a member did). */
  createdBy: uuid("created_by"),
  title: text("title").notNull(),
  format: text("format").$type<CreativeFormat>().notNull(),
  rig: text("rig").$type<CreativeRig>().notNull(),
  brief: jsonb("brief").$type<CreativeBrief>().notNull(),
  frameSpec: jsonb("frame_spec").$type<FrameSpec | null>(),
  /** draft → scripted → approved (→ rendering → clips_ready → editing → done in later phases) */
  status: text("status").notNull().default("draft"),
  scriptNotes: text("script_notes"),
  scriptVersion: integer("script_version").notNull().default(0),
  scriptHistory: jsonb("script_history").$type<ScriptSnapshot[]>().notNull().default([]),
  approvedAt: timestamp("approved_at"),
  /** Set when the video was made as part of a batch (creative_batches). */
  batchId: uuid("batch_id"),
  batchIndex: integer("batch_index"),
  /** The client studio it belongs to (creative_studios); null = Nexli's own studio. */
  studioId: uuid("studio_id"),
  /** A story video's scenes in order; null = a classic one-frame video (its first frame). */
  scenes: jsonb("scenes").$type<SceneSlot[] | null>(),
  /** Who presents it; null = the studio's default (Daniela in Nexli's studio). */
  presenter: jsonb("presenter").$type<PresenterInfo | null>(),
  /** A reaction video's source; null = every other video. */
  reaction: jsonb("reaction").$type<ReactionInfo | null>(),
  /** Videos shown on screen, or a video to recreate; null = every other video. */
  media: jsonb("media").$type<MediaInfo | null>(),
  /** Made from a hook test: the original video, the hook, and the original's trims and edit look. Null on every other video. */
  hookOf: jsonb("hook_of").$type<HookOrigin | null>(),
  /** The script's score out of 100 on the grader's points (Nexli's studio, videos to recreate; script-score-shared.ts). */
  scriptScore: jsonb("script_score").$type<ScriptScore | null>(),
  /** A request is checking Kling or saving a render for this video (the page and the cron take turns; stale after 150 s). */
  pollClaimedAt: timestamp("poll_claimed_at"),
  /** A chapter of a YouTube Studio video (youtube_videos.id) and its place in it (0-based); null on every other video. */
  youtubeVideoId: uuid("youtube_video_id"),
  youtubeIndex: integer("youtube_index"),
  /**
   * A video the user made outside the studio, dropped in only for the Remotion
   * edit (the Remotion tab): no presenter, frame, script or Kling clips — its
   * one final cut is the upload. False on every other video.
   */
  ownVideo: boolean("own_video").notNull().default(false),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

/** One planned video in a batch (what Claude proposed, as the user edited it). */
export interface BatchPlanItem {
  title: string;
  /** The brief for this one video, as the user would write it. */
  direction: string;
  /** One-line frame description for Manus (used when no pasted frame is assigned). */
  shot: string;
  /** Index into the frames the user pasted, or null = Manus makes one. */
  frame: number | null;
  /** A video to recreate (Nov 19 2026): its reference is uploaded to it, and Manus makes its look from that. */
  recreate?: boolean;
}

/** Several videos made together from one idea (up to 10 ads or 5 VSLs). */
export const creativeBatches = pgTable("creative_batches", {
  id: uuid("id").defaultRandom().primaryKey(),
  ownerId: uuid("owner_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  createdBy: uuid("created_by"),
  format: text("format").$type<CreativeFormat>().notNull(),
  count: integer("count").notNull(),
  /** The idea the user typed. */
  brief: text("brief").notNull(),
  plan: jsonb("plan").$type<BatchPlanItem[]>().notNull(),
  /** null = Nexli's own studio. */
  studioId: uuid("studio_id"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const creativeAssets = pgTable("creative_assets", {
  id: uuid("id").defaultRandom().primaryKey(),
  /** Null for workspace-wide assets (Daniela reference images). */
  projectId: uuid("project_id").references(() => creativeProjects.id, { onDelete: "cascade" }),
  /** Set on workspace-wide assets. */
  ownerId: uuid("owner_id"),
  /** Workspace-wide assets (reference, copy_job): their client studio; null = Nexli's own. */
  studioId: uuid("studio_id"),
  /** A reference photo of a saved presenter (null = the studio's default presenter). */
  presenterId: uuid("presenter_id"),
  /** frame | frame_option | manus_task | reference | clip | cut_part | rough_cut | final_cut | render | feed_render (a render's 4:5 feed version) | screen_video (your own video's screen recording) */
  kind: text("kind").notNull(),
  storagePath: text("storage_path"),
  mime: text("mime"),
  width: integer("width"),
  height: integer("height"),
  durationMs: integer("duration_ms"),
  /** upload | manus | kling | remotion */
  source: text("source").notNull().default("upload"),
  providerTaskId: text("provider_task_id"),
  status: text("status").notNull().default("ready"),
  error: text("error"),
  sort: integer("sort").notNull().default(0),
  metadata: jsonb("metadata").$type<Record<string, unknown>>(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const creativeClips = pgTable("creative_clips", {
  id: uuid("id").defaultRandom().primaryKey(),
  projectId: uuid("project_id")
    .notNull()
    .references(() => creativeProjects.id, { onDelete: "cascade" }),
  idx: integer("idx").notNull(),
  section: text("section").notNull(),
  speaker: text("speaker").$type<"LEFT" | "CENTER" | "RIGHT">(),
  line: text("line").notNull(),
  register: text("register").notNull().default(""),
  action: text("action").notNull().default(""),
  editNote: text("edit_note").notNull().default(""),
  cues: text("cues").notNull().default(""),
  listenerReactions: jsonb("listener_reactions").$type<ListenerReaction[]>().notNull().default([]),
  /** to_camera | in_scene | voiceover | silent (story videos). */
  kind: text("kind").$type<ClipKind>().notNull().default("to_camera"),
  /** A reaction video's watch clip: the part of the source she watches (null otherwise). */
  watch: jsonb("watch").$type<WatchWindow | null>(),
  /** An on-screen video's cue: the clip shown during this line (null otherwise). */
  show: jsonb("show").$type<ShowCue | null>(),
  durationS: integer("duration_s").notNull(),
  /** The complete Kling prompt, assembled in code from the §7 templates. */
  prompt: text("prompt").notNull(),
  frameAssetId: uuid("frame_asset_id"),
  /** The frame the current take was made from (a different frame_asset_id = the take is from an old frame). */
  takeFrameId: uuid("take_frame_id"),
  model: text("model"),
  klingTaskId: text("kling_task_id"),
  /** draft | queued | rendering | done | failed | blocked */
  status: text("status").notNull().default("draft"),
  videoAssetId: uuid("video_asset_id"),
  version: integer("version").notNull().default(1),
  previous: jsonb("previous").$type<Record<string, unknown>[]>().notNull().default([]),
  error: text("error"),
  /** Word timings from speech-to-text of the rendered clip (for the auto-cut). */
  transcript: jsonb("transcript").$type<ClipTranscript | null>(),
  /** The user's own video, added as a clip after the clips were made (null = a Kling clip). */
  upload: jsonb("upload").$type<ClipUpload | null>(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

/**
 * A video the user added to a video's clips (Nov 22 2026, Marcel: "add a
 * new clip … even once Kling has generated all the clips and everything has
 * auto-cut … add this video into it and have you recut it"). It's never made
 * on Kling: its take is a clean copy of the file (upload-clip.ts), and the
 * auto-cut treats it like any other take.
 */
export interface ClipUpload {
  filename: string;
  /** The file as uploaded; the take (videoAssetId) is the clean copy made from it. */
  originalPath: string;
  mime: string;
  addedAt: string;
  /** A request is making the clean copy now (stale after 320 s). */
  claimedAt?: string | null;
  /** Read off the file once it's ready. */
  hasAudio?: boolean;
  /** Recorded in HDR (an iPhone's default): its colors can look flat next to the other clips. */
  hdr?: boolean;
  /** Width ÷ height as it plays (upright). */
  aspect?: number | null;
}

export interface TranscriptWord {
  text: string;
  start: number;
  end: number;
}

export interface ClipTranscript {
  /** Which take (clip version) these timings belong to. */
  version: number;
  durationS: number;
  words: TranscriptWord[];
  text: string;
}

/** A per-range override from feedback ("tighter where she says…"). Word indexes are inclusive. */
export interface CutOverride {
  fromWord: number;
  toWord: number;
  action: "tighten" | "loosen" | "cut" | "restore";
  gapSeconds?: number;
}

/** A hand-set trim window for one clip, in source seconds. */
export interface ManualTrim {
  /** Exact keep window — the clip starts and ends precisely here (no auto lead/tail). */
  start: number;
  end: number;
  /** Keep every pause inside the window as-is (no auto-tightening for this clip). */
  keepPauses?: boolean;
}

/**
 * A stretch of a take cut out by hand, in source seconds — exact, not
 * snapped to words: the clip jumps straight from `start` to `end`.
 */
export interface TimeCut {
  start: number;
  end: number;
}

export interface CutClipPlan {
  clipId: string;
  version: number;
  /** Set by the trim editor; absent = the auto-cut's own window. */
  manual?: ManualTrim | null;
  /** Sections cut out by hand (trim editor); absent = none. */
  sections?: TimeCut[] | null;
  /** Kept segments in source seconds. */
  segments: { start: number; end: number }[];
  overrides: CutOverride[];
  sourceS: number;
  keptS: number;
  hash: string;
}

/** What Manus is doing right now (task.listMessages verbose=true), saved on the task asset. */
export interface ManusActivitySnapshot {
  status: "running" | "waiting" | "stopped" | "error" | "unknown";
  /** The "Manus is …" line (latest status_update brief/description). */
  now: string | null;
  plan: { title: string; status: "todo" | "doing" | "done" | "failed"; startedAt: number | null; endAt: number | null }[];
  feed: {
    id: string;
    kind: "tool" | "explanation" | "message" | "step";
    tool: string | null;
    title: string;
    detail: string | null;
    status: string | null;
    at: number;
  }[];
  startedAt: number | null;
  updatedAt: number;
}

export interface CutSettings {
  speed: number;
  /** Max pause at playback speed, seconds. */
  gap: number;
}

/** One auto-cut version: settings + per-clip plan + the joined rough cut. */
export const creativeCuts = pgTable("creative_cuts", {
  id: uuid("id").defaultRandom().primaryKey(),
  projectId: uuid("project_id")
    .notNull()
    .references(() => creativeProjects.id, { onDelete: "cascade" }),
  version: integer("version").notNull(),
  settings: jsonb("settings").$type<CutSettings>().notNull(),
  plan: jsonb("plan").$type<CutClipPlan[]>().notNull(),
  /** cutting | ready | approved | failed */
  status: text("status").notNull().default("cutting"),
  note: text("note"),
  assetId: uuid("asset_id"),
  error: text("error"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

/** A reaction video's corner video as an edit stores it: the Remotion track, with the source's id instead of a signed URL. */
export type StoredPip = Omit<PipTrack, "src"> & {
  sourceId: string;
  /** Claude's one-line read of the video (for the edit's context; not rendered). */
  summary?: string;
};

/** What one edit version renders (the Remotion props minus the signed video URL). */
export interface EditPropsStored {
  format: CreativeFormat;
  durationS: number;
  words: CaptionWord[];
  overlays: EditOverlays;
  /** "Your way": how the user described the edit, kept for later changes. */
  instruction?: string;
  /** A reaction video's corner video (absent on every other edit). */
  pip?: StoredPip;
  /** Clips on screen (absent on every other edit). */
  media?: StoredMedia;
  /** "contain" = the whole video, with bars where its shape differs from the frame (your own video). Absent = fill the frame. */
  fit?: "contain";
  /** Your own video's auto-cut (kept parts + speed, remotion/cut.ts). Absent = the whole upload as it is. */
  cut?: import("@/remotion/cut").PlateCut;
  /** The new way (cinematic / keynote): Claude's beat-by-beat plan (remotion/creator/plan.ts). Absent on every old-way edit. */
  creator?: import("@/remotion/creator/plan").CreatorPlan;
  /** Your own video's screen recording beside you (remotion/screen.ts). Absent on every other edit. */
  screen?: StoredScreen;
  /** Brand logos in the new way's captions (remotion/logos.ts; small data URIs, nothing to sign). Absent = none. */
  logos?: import("@/remotion/logos").BrandLogo[];
}

/** Your screen recording in an edit: the Remotion track, with the recording's asset id (kind screen_video) instead of a signed URL. */
export type StoredScreen = Omit<import("@/remotion/screen").ScreenTrack, "src"> & {
  screenId: string;
  /** How the spans were picked: the whole recording, or only while you write (screen-sync.ts). */
  when: "all" | "writing";
};

/** Clips on screen in an edit: the clips (by asset) and their cues, as MediaTrack minus the signed URLs. */
export interface StoredMedia {
  /**
   * `avatar` = an AI avatar's video popping up where Daniela mentions AI
   * avatars (avatar-broll.ts): mediaId is that video's final cut, not a clip
   * of this project. Absent = an uploaded clip or stock B-roll, as before.
   */
  clips: { mediaId: string; aspect: number; avatar?: string }[];
  cues: import("@/remotion/types").MediaCue[];
}

/** Specs read off the delivered mp4 (rulebook § 7 gate 5). */
export interface RenderSpecs {
  width: number | null;
  height: number | null;
  fps: number | null;
  durationS: number | null;
  expectedS: number;
  hasAudio: boolean;
  ok: boolean;
}

/** One Remotion edit version: style + captions + overlays, and its Lambda render. */
export const creativeEdits = pgTable("creative_edits", {
  id: uuid("id").defaultRandom().primaryKey(),
  projectId: uuid("project_id")
    .notNull()
    .references(() => creativeProjects.id, { onDelete: "cascade" }),
  version: integer("version").notNull(),
  style: text("style").$type<EditStyle>().notNull(),
  /** The final_cut asset this edit sits on. */
  finalCutAssetId: uuid("final_cut_asset_id").notNull(),
  props: jsonb("props").$type<EditPropsStored>().notNull(),
  /** Claude's notes for this version (judgment calls, what changed). */
  notes: text("notes"),
  /** The user's change request that produced this version (null for a fresh style). */
  note: text("note"),
  /**
   * draft | rendering | done | failed. "rendering" with no render id yet =
   * in line for a free Lambda slot (render-queue.ts).
   */
  status: text("status").notNull().default("draft"),
  renderId: text("render_id"),
  /** Times AWS refused to start this render (each retry uses fewer Lambda copies). */
  renderAttempts: integer("render_attempts").notNull().default(0),
  /** Times a Lambda copy crashed mid-render (the retry uses lighter settings, same copies). */
  renderCrashes: integer("render_crashes").notNull().default(0),
  renderBucket: text("render_bucket"),
  progress: integer("progress").notNull().default(0),
  outputAssetId: uuid("output_asset_id"),
  /** S3 key of the render when it was too big to copy into storage. */
  outputKey: text("output_key"),
  specs: jsonb("specs").$type<RenderSpecs | null>(),
  error: text("error"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

/**
 * Photo ads (Nov 2026): one prompt → up to 20 concepts Claude plans and the
 * user reviews; Manus then makes each concept as a finished static ad with
 * Daniela, in a Story (1080×1920) and a Feed (1080×1350) version.
 * studio_id null = Nexli's studio, like everything else.
 */
export const creativePhotoBatches = pgTable("creative_photo_batches", {
  id: uuid("id").defaultRandom().primaryKey(),
  ownerId: uuid("owner_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  studioId: uuid("studio_id"),
  createdBy: uuid("created_by"),
  prompt: text("prompt").notNull(),
  /** Claude's note on how it split the prompt. */
  notes: text("notes"),
  /** planned (in review) | started */
  status: text("status").notNull().default("planned"),
  /** Reference ads the user wants these to look like (storage paths; Claude and Manus both see them). */
  styleRefs: jsonb("style_refs").$type<string[] | null>(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export interface PhotoAdWaiting {
  kind: "question" | "confirm";
  prompt: string;
  options: string[];
  eventId: string | null;
  eventType: string | null;
  key: string;
}

export const creativePhotoAds = pgTable("creative_photo_ads", {
  id: uuid("id").defaultRandom().primaryKey(),
  batchId: uuid("batch_id")
    .notNull()
    .references(() => creativePhotoBatches.id, { onDelete: "cascade" }),
  ownerId: uuid("owner_id").notNull(),
  idx: integer("idx").notNull(),
  title: text("title").notNull(),
  /** The angle / old belief it plays on (for the review). */
  angle: text("angle").notNull().default(""),
  /** The words on the image, exactly. */
  headline: text("headline").notNull(),
  /** Optional small line under the headline (often the call to action). */
  subline: text("subline").notNull().default(""),
  /** Daniela's photo: setting, pose, expression, framing. */
  scene: text("scene").notNull(),
  /** Type and color treatment. */
  look: text("look").notNull().default(""),
  /** A redo note from the user for the next Manus run. */
  note: text("note"),
  /** planned | queued | starting | running | waiting | saving | done | failed */
  status: text("status").notNull().default("planned"),
  manusTaskId: text("manus_task_id"),
  taskUrl: text("task_url"),
  activity: jsonb("activity").$type<ManusActivitySnapshot | null>(),
  waiting: jsonb("waiting").$type<PhotoAdWaiting | null>(),
  answeredKey: text("answered_key"),
  autoReplies: integer("auto_replies").notNull().default(0),
  storyPath: text("story_path"),
  feedPath: text("feed_path"),
  error: text("error"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

/**
 * The 4:5 feed version of a vertical edit's render (Dec 3 2026): the same
 * edit rendered at 1080×1350 for Meta's feed (src/remotion/stage.tsx), one
 * per edit, made right after its 9:16 render (or on request for older ones).
 * The render fields work as creative_edits' do (feed-render.ts).
 */
export const creativeFeedRenders = pgTable("creative_feed_renders", {
  id: uuid("id").defaultRandom().primaryKey(),
  editId: uuid("edit_id")
    .notNull()
    .references(() => creativeEdits.id, { onDelete: "cascade" }),
  projectId: uuid("project_id")
    .notNull()
    .references(() => creativeProjects.id, { onDelete: "cascade" }),
  /** rendering | done | failed. "rendering" with no render id yet = in line for a free Lambda slot. */
  status: text("status").$type<"rendering" | "done" | "failed">().notNull().default("rendering"),
  renderId: text("render_id"),
  renderBucket: text("render_bucket"),
  renderAttempts: integer("render_attempts").notNull().default(0),
  renderCrashes: integer("render_crashes").notNull().default(0),
  progress: integer("progress").notNull().default(0),
  /** The saved mp4 (creative_assets kind "feed_render"). */
  outputAssetId: uuid("output_asset_id"),
  /** S3 key when it was too big to copy into storage. */
  outputKey: text("output_key"),
  specs: jsonb("specs").$type<RenderSpecs | null>(),
  error: text("error"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

/**
 * The brand logos found so far (Dec 7 2026, brand-logos.ts): one per brand
 * per workspace, so a brand is fetched once and an uploaded logo is used from
 * then on. The image is a small data URI (128 px WebP).
 */
export const creativeBrandLogos = pgTable("creative_brand_logos", {
  id: uuid("id").defaultRandom().primaryKey(),
  ownerId: uuid("owner_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  /** The brand's name as matching sees it (logoToken of the whole name). */
  key: text("key").notNull(),
  name: text("name").notNull(),
  domain: text("domain"),
  /** Where the logo came from: the brand's site icon, the Simple Icons set, or an upload. */
  source: text("source").$type<"site" | "simple-icons" | "upload">().notNull(),
  dataUri: text("data_uri").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

/** Held in creative_edits.render_id while the Lambda launch call is in flight. */
export const RENDER_STARTING = "starting";

/** A final render in line for a free AWS Lambda slot (not on Lambda yet) — render-queue.ts. */
export const isWaiting = (e: { status: string; renderId: string | null }) =>
  e.status === "rendering" && (!e.renderId || e.renderId === RENDER_STARTING);

/**
 * Hook Tester (Nov 2026): one video in (made here, or dropped in), the three
 * hooks most worth testing out. studio_id null = Nexli's studio.
 */
export const creativeHookTests = pgTable("creative_hook_tests", {
  id: uuid("id").defaultRandom().primaryKey(),
  ownerId: uuid("owner_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  studioId: uuid("studio_id"),
  createdBy: uuid("created_by"),
  /** project = a video made here (its clips can be reused); upload = a video dropped in. */
  source: text("source").$type<"project" | "upload">().notNull(),
  projectId: uuid("project_id"),
  title: text("title").notNull(),
  /** A dropped-in video: where the file is. */
  upload: jsonb("upload").$type<{ path: string; mime: string; filename: string; sizeBytes: number | null } | null>(),
  /** A dropped-in video as Claude watched it: stills with times, every word with its time. */
  media: jsonb("media").$type<import("@/lib/ads/grader-shared").ReadMedia | null>(),
  /** new | reading | ready | failed */
  status: text("status").$type<"new" | "reading" | "ready" | "failed">().notNull().default("new"),
  read: jsonb("read").$type<HookRead | null>(),
  hooks: jsonb("hooks").$type<HookIdea[]>().notNull().default([]),
  basis: jsonb("basis").$type<HookBasis | null>(),
  /** What the user asked for on the last rewrite ("more aggressive", "lead with the number"). */
  note: text("note"),
  /** Rewrite only this hook (null = all that have no clip yet). */
  noteHookId: text("note_hook_id"),
  /** When a request took the reading (older than 320 s = that request died). */
  claimedAt: timestamp("claimed_at"),
  error: text("error"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

/** One hook's clip on Kling (a video made here only): the newest take per hook is the one shown. */
export const creativeHookTakes = pgTable("creative_hook_takes", {
  id: uuid("id").defaultRandom().primaryKey(),
  testId: uuid("test_id")
    .notNull()
    .references(() => creativeHookTests.id, { onDelete: "cascade" }),
  hookId: text("hook_id").notNull(),
  fields: jsonb("fields").$type<ClipFields>().notNull(),
  durationS: integer("duration_s").notNull(),
  prompt: text("prompt").notNull(),
  model: text("model"),
  frameAssetId: uuid("frame_asset_id"),
  klingTaskId: text("kling_task_id"),
  /** draft | rendering | done | failed | blocked */
  status: text("status").$type<"draft" | "rendering" | "done" | "failed" | "blocked">().notNull().default("draft"),
  /** creative_assets (kind hook_take, on the original video so it's cleaned up with it). */
  videoAssetId: uuid("video_asset_id"),
  error: text("error"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

/**
 * The workspace's Kling connection: the portal is its own MCP client of
 * Kling's MCP server (OAuth 2.1 + PKCE, dynamic client registration), so
 * renders spend the same kling.ai credits Marcel uses in Claude. Tokens are
 * AES-256-GCM encrypted at rest (see kling-mcp.ts).
 */
export const creativeKlingConnections = pgTable("creative_kling_connections", {
  ownerId: uuid("owner_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  clientId: text("client_id").notNull(),
  redirectUri: text("redirect_uri").notNull(),
  accessTokenEnc: text("access_token_enc"),
  refreshTokenEnc: text("refresh_token_enc"),
  expiresAt: timestamp("expires_at"),
  klingUserId: text("kling_user_id"),
  connectedAt: timestamp("connected_at"),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

let ensured: Promise<void> | null = null;

export function ensureCreativeStudioTables(): Promise<void> {
  if (!ensured) {
    ensured = (async () => {
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS "creative_projects" (
          "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          "owner_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
          "created_by" uuid,
          "title" text NOT NULL,
          "format" text NOT NULL,
          "rig" text NOT NULL,
          "brief" jsonb NOT NULL,
          "frame_spec" jsonb,
          "status" text NOT NULL DEFAULT 'draft',
          "script_notes" text,
          "script_version" integer NOT NULL DEFAULT 0,
          "script_history" jsonb NOT NULL DEFAULT '[]'::jsonb,
          "approved_at" timestamp,
          "created_at" timestamp NOT NULL DEFAULT now(),
          "updated_at" timestamp NOT NULL DEFAULT now()
        )
      `);
      await db.execute(
        sql`CREATE INDEX IF NOT EXISTS "creative_projects_owner_idx" ON "creative_projects" ("owner_id", "updated_at")`
      );
      // Nov 2026 batch create.
      await db.execute(sql`ALTER TABLE "creative_projects" ADD COLUMN IF NOT EXISTS "batch_id" uuid`);
      await db.execute(sql`ALTER TABLE "creative_projects" ADD COLUMN IF NOT EXISTS "batch_index" integer`);
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS "creative_batches" (
          "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          "owner_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
          "created_by" uuid,
          "format" text NOT NULL,
          "count" integer NOT NULL,
          "brief" text NOT NULL,
          "plan" jsonb NOT NULL,
          "created_at" timestamp NOT NULL DEFAULT now(),
          "updated_at" timestamp NOT NULL DEFAULT now()
        )
      `);
      await db.execute(
        sql`CREATE INDEX IF NOT EXISTS "creative_batches_owner_idx" ON "creative_batches" ("owner_id", "created_at")`
      );
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS "creative_assets" (
          "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          "project_id" uuid NOT NULL REFERENCES "creative_projects"("id") ON DELETE CASCADE,
          "kind" text NOT NULL,
          "storage_path" text,
          "mime" text,
          "width" integer,
          "height" integer,
          "duration_ms" integer,
          "source" text NOT NULL DEFAULT 'upload',
          "provider_task_id" text,
          "status" text NOT NULL DEFAULT 'ready',
          "error" text,
          "sort" integer NOT NULL DEFAULT 0,
          "metadata" jsonb,
          "created_at" timestamp NOT NULL DEFAULT now()
        )
      `);
      await db.execute(
        sql`CREATE INDEX IF NOT EXISTS "creative_assets_project_idx" ON "creative_assets" ("project_id", "kind", "sort")`
      );
      // Nov 2026 simple flow: workspace-wide reference images have no project.
      await db.execute(sql`ALTER TABLE "creative_assets" ALTER COLUMN "project_id" DROP NOT NULL`);
      await db.execute(sql`ALTER TABLE "creative_assets" ADD COLUMN IF NOT EXISTS "owner_id" uuid`);
      await db.execute(
        sql`CREATE INDEX IF NOT EXISTS "creative_assets_owner_idx" ON "creative_assets" ("owner_id", "kind")`
      );
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS "creative_clips" (
          "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          "project_id" uuid NOT NULL REFERENCES "creative_projects"("id") ON DELETE CASCADE,
          "idx" integer NOT NULL,
          "section" text NOT NULL,
          "speaker" text,
          "line" text NOT NULL,
          "register" text NOT NULL DEFAULT '',
          "action" text NOT NULL DEFAULT '',
          "edit_note" text NOT NULL DEFAULT '',
          "cues" text NOT NULL DEFAULT '',
          "listener_reactions" jsonb NOT NULL DEFAULT '[]'::jsonb,
          "duration_s" integer NOT NULL,
          "prompt" text NOT NULL,
          "frame_asset_id" uuid,
          "model" text,
          "kling_task_id" text,
          "status" text NOT NULL DEFAULT 'draft',
          "video_asset_id" uuid,
          "version" integer NOT NULL DEFAULT 1,
          "previous" jsonb NOT NULL DEFAULT '[]'::jsonb,
          "error" text,
          "created_at" timestamp NOT NULL DEFAULT now(),
          "updated_at" timestamp NOT NULL DEFAULT now()
        )
      `);
      await db.execute(
        sql`CREATE INDEX IF NOT EXISTS "creative_clips_project_idx" ON "creative_clips" ("project_id", "idx")`
      );
      await db.execute(sql`ALTER TABLE "creative_clips" ADD COLUMN IF NOT EXISTS "transcript" jsonb`);
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS "creative_cuts" (
          "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          "project_id" uuid NOT NULL REFERENCES "creative_projects"("id") ON DELETE CASCADE,
          "version" integer NOT NULL,
          "settings" jsonb NOT NULL,
          "plan" jsonb NOT NULL,
          "status" text NOT NULL DEFAULT 'cutting',
          "note" text,
          "asset_id" uuid,
          "error" text,
          "created_at" timestamp NOT NULL DEFAULT now()
        )
      `);
      await db.execute(
        sql`CREATE INDEX IF NOT EXISTS "creative_cuts_project_idx" ON "creative_cuts" ("project_id", "version")`
      );
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS "creative_edits" (
          "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          "project_id" uuid NOT NULL REFERENCES "creative_projects"("id") ON DELETE CASCADE,
          "version" integer NOT NULL,
          "style" text NOT NULL,
          "final_cut_asset_id" uuid NOT NULL,
          "props" jsonb NOT NULL,
          "notes" text,
          "note" text,
          "status" text NOT NULL DEFAULT 'draft',
          "render_id" text,
          "render_bucket" text,
          "progress" integer NOT NULL DEFAULT 0,
          "output_asset_id" uuid,
          "output_key" text,
          "specs" jsonb,
          "error" text,
          "created_at" timestamp NOT NULL DEFAULT now(),
          "updated_at" timestamp NOT NULL DEFAULT now()
        )
      `);
      await db.execute(
        sql`CREATE INDEX IF NOT EXISTS "creative_edits_project_idx" ON "creative_edits" ("project_id", "version")`
      );
      // Nov 2026: a studio per client firm (null studio_id = Nexli's own studio).
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS "creative_studios" (
          "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          "owner_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
          "name" text NOT NULL,
          "about" text,
          "website" text,
          "client_user_id" uuid REFERENCES "users"("id") ON DELETE SET NULL,
          "created_by" uuid,
          "archived_at" timestamp,
          "created_at" timestamp NOT NULL DEFAULT now(),
          "updated_at" timestamp NOT NULL DEFAULT now()
        )
      `);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS "creative_studios_owner_idx" ON "creative_studios" ("owner_id")`);
      await db.execute(sql`ALTER TABLE "creative_projects" ADD COLUMN IF NOT EXISTS "studio_id" uuid`);
      await db.execute(sql`ALTER TABLE "creative_batches" ADD COLUMN IF NOT EXISTS "studio_id" uuid`);
      await db.execute(sql`ALTER TABLE "creative_assets" ADD COLUMN IF NOT EXISTS "studio_id" uuid`);
      // Nov 2026: photo ads (prompt → concepts → Manus statics in Story + Feed).
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS "creative_photo_batches" (
          "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          "owner_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
          "studio_id" uuid,
          "created_by" uuid,
          "prompt" text NOT NULL,
          "notes" text,
          "status" text NOT NULL DEFAULT 'planned',
          "created_at" timestamp NOT NULL DEFAULT now(),
          "updated_at" timestamp NOT NULL DEFAULT now()
        )
      `);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS "creative_photo_batches_owner_idx" ON "creative_photo_batches" ("owner_id", "created_at")`);
      // Nov 2026: a reference ad to mimic.
      await db.execute(sql`ALTER TABLE "creative_photo_batches" ADD COLUMN IF NOT EXISTS "style_refs" jsonb`);
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS "creative_photo_ads" (
          "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          "batch_id" uuid NOT NULL REFERENCES "creative_photo_batches"("id") ON DELETE CASCADE,
          "owner_id" uuid NOT NULL,
          "idx" integer NOT NULL,
          "title" text NOT NULL,
          "angle" text NOT NULL DEFAULT '',
          "headline" text NOT NULL,
          "subline" text NOT NULL DEFAULT '',
          "scene" text NOT NULL,
          "look" text NOT NULL DEFAULT '',
          "note" text,
          "status" text NOT NULL DEFAULT 'planned',
          "manus_task_id" text,
          "task_url" text,
          "activity" jsonb,
          "waiting" jsonb,
          "answered_key" text,
          "auto_replies" integer NOT NULL DEFAULT 0,
          "story_path" text,
          "feed_path" text,
          "error" text,
          "created_at" timestamp NOT NULL DEFAULT now(),
          "updated_at" timestamp NOT NULL DEFAULT now()
        )
      `);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS "creative_photo_ads_batch_idx" ON "creative_photo_ads" ("batch_id", "idx")`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS "creative_photo_ads_owner_status_idx" ON "creative_photo_ads" ("owner_id", "status")`);
      // Nov 2026: renders queue for the AWS Lambda concurrency limit.
      await db.execute(sql`ALTER TABLE "creative_edits" ADD COLUMN IF NOT EXISTS "render_attempts" integer NOT NULL DEFAULT 0`);
      // Nov 2026: a copy that crashes (out of memory) gets one retry with lighter settings.
      await db.execute(sql`ALTER TABLE "creative_edits" ADD COLUMN IF NOT EXISTS "render_crashes" integer NOT NULL DEFAULT 0`);
      // Nov 2026: story videos (several scenes, any kind of shot) and presenters other than Daniela.
      await db.execute(sql`ALTER TABLE "creative_projects" ADD COLUMN IF NOT EXISTS "scenes" jsonb`);
      await db.execute(sql`ALTER TABLE "creative_projects" ADD COLUMN IF NOT EXISTS "presenter" jsonb`);
      await db.execute(sql`ALTER TABLE "creative_clips" ADD COLUMN IF NOT EXISTS "kind" text NOT NULL DEFAULT 'to_camera'`);
      // Nov 2026: reaction videos (the presenter reacts to a video shown in the corner).
      await db.execute(sql`ALTER TABLE "creative_projects" ADD COLUMN IF NOT EXISTS "reaction" jsonb`);
      await db.execute(sql`ALTER TABLE "creative_clips" ADD COLUMN IF NOT EXISTS "watch" jsonb`);
      // Nov 2026: uploaded videos shown on screen, or recreated.
      await db.execute(sql`ALTER TABLE "creative_projects" ADD COLUMN IF NOT EXISTS "media" jsonb`);
      await db.execute(sql`ALTER TABLE "creative_clips" ADD COLUMN IF NOT EXISTS "show" jsonb`);
      // Nov 2026: which frame a take was made from (re-make clips after a frame change).
      await db.execute(sql`ALTER TABLE "creative_clips" ADD COLUMN IF NOT EXISTS "take_frame_id" uuid`);
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS "creative_presenters" (
          "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          "owner_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
          "studio_id" uuid,
          "name" text NOT NULL,
          "pronoun" text NOT NULL DEFAULT 'she',
          "voice" text NOT NULL DEFAULT '',
          "look" text NOT NULL DEFAULT '',
          "created_by" uuid,
          "archived_at" timestamp,
          "created_at" timestamp NOT NULL DEFAULT now(),
          "updated_at" timestamp NOT NULL DEFAULT now()
        )
      `);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS "creative_presenters_owner_idx" ON "creative_presenters" ("owner_id", "studio_id")`);
      await db.execute(sql`ALTER TABLE "creative_assets" ADD COLUMN IF NOT EXISTS "presenter_id" uuid`);
      // Nov 2026: AI avatars (own voice + Kling Element), assigned to one client firm.
      await db.execute(sql`
        ALTER TABLE "creative_presenters"
          ADD COLUMN IF NOT EXISTS "avatar" boolean NOT NULL DEFAULT false,
          ADD COLUMN IF NOT EXISTS "note" text,
          ADD COLUMN IF NOT EXISTS "best_for" text,
          ADD COLUMN IF NOT EXISTS "avatar_read" jsonb,
          ADD COLUMN IF NOT EXISTS "voice_options" jsonb,
          ADD COLUMN IF NOT EXISTS "voice_id" text,
          ADD COLUMN IF NOT EXISTS "voice_path" text,
          ADD COLUMN IF NOT EXISTS "voice_sample" text,
          ADD COLUMN IF NOT EXISTS "main_photo_id" uuid,
          ADD COLUMN IF NOT EXISTS "kling_photo_ids" jsonb,
          ADD COLUMN IF NOT EXISTS "locked_at" timestamp,
          ADD COLUMN IF NOT EXISTS "kling_element_id" text,
          ADD COLUMN IF NOT EXISTS "kling_element_hash" text,
          ADD COLUMN IF NOT EXISTS "kling_element_error" text,
          ADD COLUMN IF NOT EXISTS "kling_element_at" timestamp,
          ADD COLUMN IF NOT EXISTS "assigned_at" timestamp,
          ADD COLUMN IF NOT EXISTS "assigned_by" uuid,
          ADD COLUMN IF NOT EXISTS "test_clip" jsonb,
          ADD COLUMN IF NOT EXISTS "photo_task" jsonb,
          ADD COLUMN IF NOT EXISTS "trial_project_id" uuid
      `);
      await db.execute(sql`ALTER TABLE "creative_studios" ADD COLUMN IF NOT EXISTS "default_presenter_id" uuid`);
      // Nov 2026 Hook Tester.
      await db.execute(sql`ALTER TABLE "creative_projects" ADD COLUMN IF NOT EXISTS "hook_of" jsonb`);
      // Nov 19 2026 script score (recreated videos).
      await db.execute(sql`ALTER TABLE "creative_projects" ADD COLUMN IF NOT EXISTS "script_score" jsonb`);
      // Nov 22 2026: your own video added as a clip.
      await db.execute(sql`ALTER TABLE "creative_clips" ADD COLUMN IF NOT EXISTS "upload" jsonb`);
      // Nov 29 2026: the page and the background cron take turns checking Kling / saving renders.
      await db.execute(sql`ALTER TABLE "creative_projects" ADD COLUMN IF NOT EXISTS "poll_claimed_at" timestamp`);
      // Nov 29 2026: YouTube Studio's chapters are Creative Studio videos.
      await db.execute(sql`ALTER TABLE "creative_projects" ADD COLUMN IF NOT EXISTS "youtube_video_id" uuid`);
      await db.execute(sql`ALTER TABLE "creative_projects" ADD COLUMN IF NOT EXISTS "youtube_index" integer`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS "creative_projects_youtube_idx" ON "creative_projects" ("youtube_video_id", "youtube_index")`);
      // Dec 1 2026: the Remotion tab (your own video, edited with captions and a title).
      await db.execute(sql`ALTER TABLE "creative_projects" ADD COLUMN IF NOT EXISTS "own_video" boolean NOT NULL DEFAULT false`);
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS "creative_hook_tests" (
          "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          "owner_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
          "studio_id" uuid,
          "created_by" uuid,
          "source" text NOT NULL,
          "project_id" uuid,
          "title" text NOT NULL,
          "upload" jsonb,
          "media" jsonb,
          "status" text NOT NULL DEFAULT 'new',
          "read" jsonb,
          "hooks" jsonb NOT NULL DEFAULT '[]'::jsonb,
          "basis" jsonb,
          "note" text,
          "note_hook_id" text,
          "claimed_at" timestamp,
          "error" text,
          "created_at" timestamp NOT NULL DEFAULT now(),
          "updated_at" timestamp NOT NULL DEFAULT now()
        )
      `);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS "creative_hook_tests_owner_idx" ON "creative_hook_tests" ("owner_id", "created_at")`);
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS "creative_hook_takes" (
          "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          "test_id" uuid NOT NULL REFERENCES "creative_hook_tests"("id") ON DELETE CASCADE,
          "hook_id" text NOT NULL,
          "fields" jsonb NOT NULL,
          "duration_s" integer NOT NULL,
          "prompt" text NOT NULL,
          "model" text,
          "frame_asset_id" uuid,
          "kling_task_id" text,
          "status" text NOT NULL DEFAULT 'draft',
          "video_asset_id" uuid,
          "error" text,
          "created_at" timestamp NOT NULL DEFAULT now(),
          "updated_at" timestamp NOT NULL DEFAULT now()
        )
      `);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS "creative_hook_takes_test_idx" ON "creative_hook_takes" ("test_id")`);
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS "creative_kling_connections" (
          "owner_id" uuid PRIMARY KEY REFERENCES "users"("id") ON DELETE CASCADE,
          "client_id" text NOT NULL,
          "redirect_uri" text NOT NULL,
          "access_token_enc" text,
          "refresh_token_enc" text,
          "expires_at" timestamp,
          "kling_user_id" text,
          "connected_at" timestamp,
          "updated_at" timestamp NOT NULL DEFAULT now()
        )
      `);
      // Dec 3 2026: each vertical render's 4:5 feed version (feed-render.ts).
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS "creative_feed_renders" (
          "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          "edit_id" uuid NOT NULL UNIQUE REFERENCES "creative_edits"("id") ON DELETE CASCADE,
          "project_id" uuid NOT NULL REFERENCES "creative_projects"("id") ON DELETE CASCADE,
          "status" text NOT NULL DEFAULT 'rendering',
          "render_id" text,
          "render_bucket" text,
          "render_attempts" integer NOT NULL DEFAULT 0,
          "render_crashes" integer NOT NULL DEFAULT 0,
          "progress" integer NOT NULL DEFAULT 0,
          "output_asset_id" uuid,
          "output_key" text,
          "specs" jsonb,
          "error" text,
          "created_at" timestamp NOT NULL DEFAULT now(),
          "updated_at" timestamp NOT NULL DEFAULT now()
        )
      `);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS "creative_feed_renders_project_idx" ON "creative_feed_renders" ("project_id")`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS "creative_feed_renders_status_idx" ON "creative_feed_renders" ("status", "updated_at")`);
      // Dec 7 2026: one render start at a time across the account (render-queue.ts withStartGate).
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS "creative_render_gate" (
          "id" integer PRIMARY KEY,
          "holder" text,
          "at" timestamptz
        )
      `);
      // Dec 8 2026: auto-cuts run on the server (cut-runner.ts): one row per clip being cut (key = clip id) or cut being joined (key = cut id).
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS "creative_cut_work" (
          "key" uuid PRIMARY KEY,
          "project_id" uuid NOT NULL,
          "cut_id" uuid NOT NULL,
          "kind" text NOT NULL,
          "holder" text,
          "at" timestamptz,
          "tries" integer NOT NULL DEFAULT 0,
          "error" text
        )
      `);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS "creative_cut_work_cut_idx" ON "creative_cut_work" ("cut_id")`);
      // Dec 7 2026: brand logos in the captions (brand-logos.ts), one per brand per workspace.
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS "creative_brand_logos" (
          "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          "owner_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
          "key" text NOT NULL,
          "name" text NOT NULL,
          "domain" text,
          "source" text NOT NULL,
          "data_uri" text NOT NULL,
          "created_at" timestamp NOT NULL DEFAULT now(),
          "updated_at" timestamp NOT NULL DEFAULT now(),
          UNIQUE ("owner_id", "key")
        )
      `);
    })().catch((err) => {
      ensured = null; // retry on the next request
      throw err;
    });
  }
  return ensured;
}
