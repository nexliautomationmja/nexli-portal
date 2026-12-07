import { db } from "@/db";
import { sql } from "drizzle-orm";
import { boolean, integer, jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { users } from "@/db/schema";
import { ensureCreativeStudioTables, type FrameSpec, type PresenterInfo } from "@/lib/creative-studio/tables";
import type { TrainingEditStyle, YoutubeOutline } from "@/lib/youtube-studio/shared";

/** A pasted frame for the whole video (copied into every chapter when the chapters are made). */
export interface YoutubeFrame {
  path: string;
  mime: string;
  width: number | null;
  height: number | null;
}

/**
 * One YouTube video (Nov 29 2026): the brief, the length, the outline, and
 * later the join and the package. Its chapters are creative_projects rows
 * with youtube_video_id = this id (the whole Creative Studio pipeline runs
 * on each). Nexli's channel only, so there's no studio column.
 */
export const youtubeVideos = pgTable("youtube_videos", {
  id: uuid("id").defaultRandom().primaryKey(),
  ownerId: uuid("owner_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  createdBy: uuid("created_by"),
  title: text("title").notNull().default("Untitled YouTube video"),
  /**
   * "youtube" = a YouTube video (the default); "training" = a Nexli free-training
   * VSL (Dec 7 2026, Marcel: "more of a VSL that is going to be like a free
   * training … 20, 25 to 30 minutes"): the same chapters, written and edited
   * as a training for the landing page, with no YouTube package.
   */
  kind: text("kind").$type<"youtube" | "training">().notNull().default("youtube"),
  /** A training's audience (one of the VSL's four, vsl-shared.ts). Null on YouTube videos. */
  vslAudience: text("vsl_audience").$type<import("@/lib/creative-studio/vsl-shared").VslAudience | null>(),
  /**
   * A training's edit for every part (Dec 7 2026, Marcel: "cinematic edits,
   * keynote, or mix no different from the ads just in horizontal format"):
   * the new way's styles, or "custom" = the training's rulebook edit. Null =
   * not picked yet (no part is edited until it is). YouTube videos: unused.
   */
  editStyle: text("edit_style").$type<TrainingEditStyle | null>(),
  topic: text("topic").notNull().default(""),
  targetMinutes: integer("target_minutes").notNull(),
  /** Who presents: a saved presenter, or null = Daniela. */
  presenter: jsonb("presenter").$type<PresenterInfo | null>(),
  /** Stock B-roll cut in over her voice (Pexels), or Daniela to camera only. */
  broll: boolean("broll").notNull().default(false),
  frame: jsonb("frame").$type<YoutubeFrame | null>(),
  /** Chapter 1's description of the frame for Kling, reused by every chapter so the prompts never drift. */
  frameSpec: jsonb("frame_spec").$type<FrameSpec | null>(),
  outline: jsonb("outline").$type<YoutubeOutline | null>(),
  /** A request is writing the outline (stale after 320 s). */
  claimedAt: timestamp("claimed_at"),
  kling: jsonb("kling").$type<Record<string, unknown> | null>(),
  stitch: jsonb("stitch").$type<Record<string, unknown> | null>(),
  package: jsonb("package").$type<Record<string, unknown> | null>(),
  thumbs: jsonb("thumbs").$type<Record<string, unknown> | null>(),
  error: text("error"),
  archivedAt: timestamp("archived_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

let ensured: Promise<void> | null = null;

/** The Creative Studio tables (its chapters live there), then YouTube Studio's own. Memoized per instance. */
export function ensureYoutubeTables(): Promise<void> {
  if (!ensured) {
    ensured = (async () => {
      await ensureCreativeStudioTables();
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS "youtube_videos" (
          "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          "owner_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
          "created_by" uuid,
          "title" text NOT NULL DEFAULT 'Untitled YouTube video',
          "topic" text NOT NULL DEFAULT '',
          "target_minutes" integer NOT NULL,
          "presenter" jsonb,
          "broll" boolean NOT NULL DEFAULT false,
          "frame" jsonb,
          "frame_spec" jsonb,
          "outline" jsonb,
          "claimed_at" timestamp,
          "kling" jsonb,
          "stitch" jsonb,
          "package" jsonb,
          "thumbs" jsonb,
          "error" text,
          "archived_at" timestamp,
          "created_at" timestamp NOT NULL DEFAULT now(),
          "updated_at" timestamp NOT NULL DEFAULT now()
        )
      `);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS "youtube_videos_owner_idx" ON "youtube_videos" ("owner_id", "created_at")`);
      // Dec 7 2026: free trainings (a VSL made the YouTube way) live here too.
      await db.execute(sql`ALTER TABLE "youtube_videos" ADD COLUMN IF NOT EXISTS "kind" text NOT NULL DEFAULT 'youtube'`);
      await db.execute(sql`ALTER TABLE "youtube_videos" ADD COLUMN IF NOT EXISTS "vsl_audience" text`);
      await db.execute(sql`ALTER TABLE "youtube_videos" ADD COLUMN IF NOT EXISTS "edit_style" text`);
    })().catch((err) => {
      ensured = null; // retry on the next request
      throw err;
    });
  }
  return ensured;
}
