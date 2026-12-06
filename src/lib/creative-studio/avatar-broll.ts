import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { creativeAssets, creativeProjects, type StoredMedia } from "@/lib/creative-studio/tables";
import type { CaptionWord } from "@/remotion/types";
import { AVATAR_BOX, AVATAR_BOX_WIDE, avatarCues, avatarSpans, BROLL_AVATARS, clock, type AvatarVideo } from "@/lib/creative-studio/avatar-broll-plan";

/**
 * AI-avatar B-roll in a new-way edit (avatar-broll-plan.ts): Daniela's own
 * videos only. Each avatar's video is its newest one with an approved cut
 * (a "· seated video" first) — the clean cut, with no captions, so it never
 * fights hers.
 */

type Project = typeof creativeProjects.$inferSelect;

/** Daniela on her own in a Nexli video — not an avatar's, a firm's, your own video or a reaction. */
export function danielaOnly(project: Project): boolean {
  if (project.studioId || project.ownVideo || project.reaction) return false;
  if (project.rig !== "solo_locked" && project.rig !== "solo_selfie") return false;
  const p = project.presenter;
  return !p || (!p.avatar && /^daniela\b/i.test(p.name.trim()));
}

/** Grace's, Aniyah's, Abby's and Rene's videos (those that have one), in that order. */
export async function avatarVideos(ownerId: string): Promise<AvatarVideo[]> {
  const names = BROLL_AVATARS.map((n) => n.toLowerCase());
  const projects = await db
    .select({ id: creativeProjects.id, title: creativeProjects.title, presenter: creativeProjects.presenter })
    .from(creativeProjects)
    .where(
      and(
        eq(creativeProjects.ownerId, ownerId),
        sql`lower(trim(coalesce(${creativeProjects.presenter}->>'name', ''))) in (${sql.join(
          names.map((n) => sql`${n}`),
          sql`, `
        )})`
      )
    )
    .orderBy(desc(creativeProjects.updatedAt));
  if (!projects.length) return [];
  const cuts = await db
    .select()
    .from(creativeAssets)
    .where(and(inArray(creativeAssets.projectId, projects.map((p) => p.id)), eq(creativeAssets.kind, "final_cut")))
    .orderBy(desc(creativeAssets.createdAt));
  const cutOf = new Map<string, (typeof cuts)[number]>();
  for (const c of cuts) if (c.projectId && c.storagePath && !cutOf.has(c.projectId)) cutOf.set(c.projectId, c);

  const out: AvatarVideo[] = [];
  for (const name of BROLL_AVATARS) {
    const theirs = projects.filter((p) => p.presenter?.name.trim().toLowerCase() === name.toLowerCase() && cutOf.has(p.id));
    // The seated video first (newest first within each).
    const pick = theirs.find((p) => /seated/i.test(p.title)) ?? theirs[0];
    const cut = pick ? cutOf.get(pick.id) : undefined;
    if (!cut) continue;
    const meta = (cut.metadata ?? {}) as { durationS?: number };
    const durationS = cut.durationMs ? cut.durationMs / 1000 : typeof meta.durationS === "number" ? meta.durationS : 6;
    const aspect = cut.width && cut.height ? Math.round((cut.width / cut.height) * 10_000) / 10_000 : 9 / 16;
    out.push({ name, assetId: cut.id, durationS, aspect });
  }
  return out;
}

const list = (names: readonly string[]) => (names.length > 1 ? `${names.slice(0, -1).join(", ")} or ${names[names.length - 1]}` : names[0] ?? "");

/**
 * The edit's clips on screen with the avatar pop-ups added where Daniela
 * mentions AI avatars. On the same cut, a pop-up that was changed by hand
 * (full screen, moved, resized) stays as it was. `note` is for the edit's notes.
 */
export async function withAvatarBroll(
  project: Project,
  words: CaptionWord[],
  durationS: number,
  media: StoredMedia | undefined,
  before: StoredMedia | undefined
): Promise<{ media: StoredMedia | undefined; noteFor: (final: StoredMedia | undefined) => string }> {
  const none = { media, noteFor: () => "" };
  if (!danielaOnly(project)) return none;
  const spans = avatarSpans(words, durationS, media?.cues ?? []);
  if (!spans.length) return none;
  const videos = await avatarVideos(project.ownerId);
  if (!videos.length) {
    return { media, noteFor: () => ` She mentions AI avatars, but none of ${BROLL_AVATARS.join(", ")} has a video with an approved cut yet, so no avatar pops up.` };
  }
  const base = media?.clips ?? [];
  // A 16:9 VSL: the open space to her right, bigger.
  const { cues, used } = avatarCues(spans, videos, project.id, base.length, project.format === "vsl_16x9" ? AVATAR_BOX_WIDE : AVATAR_BOX);
  const clips: StoredMedia["clips"] = [...base, ...used.map((v) => ({ mediaId: v.assetId, aspect: v.aspect, avatar: v.name }))];
  const kept = cues.map((c) => {
    const id = clips[c.clip]?.mediaId;
    const old = before?.cues.find((o) => Math.abs(o.start - c.start) < 0.05 && before.clips[o.clip]?.mediaId === id);
    return old ? { ...c, layout: old.layout, ...(old.box ? { box: old.box } : {}), ...(old.fit ? { fit: old.fit } : {}) } : c;
  });
  const missing = BROLL_AVATARS.filter((n) => !videos.some((v) => v.name === n));
  const left = missing.length
    ? ` (${list(missing)} ${missing.length > 1 ? "have" : "has"} no video with an approved cut yet, so ${missing.length > 1 ? "they're" : "it's"} not in the draw.)`
    : "";
  return {
    media: { clips, cues: [...(media?.cues ?? []), ...kept].sort((a, b) => a.start - b.start) },
    // Said of the edit as saved (a pop-up under the call to action comes off first).
    noteFor: (final) => {
      const shown = (final?.cues ?? []).filter((c) => final?.clips[c.clip]?.avatar);
      return shown.length
        ? ` AI avatars pop up while she mentions them: ${shown.map((c) => `${final!.clips[c.clip].avatar} at ${clock(c.start)}`).join(", ")}.${left}`
        : "";
    },
  };
}
