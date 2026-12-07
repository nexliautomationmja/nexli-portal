import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { presenterForStudio } from "@/lib/creative-studio/presenters";
import { requireYoutubeAdmin } from "@/lib/youtube-studio/access";
import { youtubeVideos } from "@/lib/youtube-studio/tables";
import { LENGTHS, TRAINING_LENGTHS } from "@/lib/youtube-studio/shared";
import { isVslAudience } from "@/lib/creative-studio/vsl-shared";
import { videoCards } from "@/lib/youtube-studio/view";

export const maxDuration = 30;

/** The owner's YouTube videos, newest first (`?kind=training`: the free trainings instead, which Creative Studio lists). */
export async function GET(req: NextRequest) {
  const access = await requireYoutubeAdmin();
  if (!access.ok) return access.response;
  const kind = req.nextUrl.searchParams.get("kind") === "training" ? "training" : "youtube";
  return NextResponse.json({ videos: await videoCards(access.ownerId, kind) });
}

/**
 * A new YouTube video: { topic, targetMinutes (5–60), presenterId?, broll }.
 * A free training (Dec 7 2026, from Creative Studio's VSL picker): also
 * { kind: "training", vslAudience }, 20, 25 or 30 minutes. The page then
 * writes its outline.
 */
export async function POST(req: NextRequest) {
  const access = await requireYoutubeAdmin();
  if (!access.ok) return access.response;
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const training = body?.kind === "training";
  const minutes = Number(body?.targetMinutes);
  if (!((training ? TRAINING_LENGTHS : LENGTHS) as readonly number[]).includes(minutes)) return NextResponse.json({ error: "Pick a length." }, { status: 400 });
  const topic = typeof body?.topic === "string" ? body.topic.trim().slice(0, 6000) : "";
  // Nexli's studio (no studio row): a saved presenter of it, or null = Daniela.
  const presenter = await presenterForStudio(access.ownerId, null, body?.presenterId ?? null);
  if (presenter === undefined) return NextResponse.json({ error: "That presenter isn't in Nexli's studio." }, { status: 400 });
  const [row] = await db
    .insert(youtubeVideos)
    .values({
      ownerId: access.ownerId,
      createdBy: access.actorId,
      topic,
      targetMinutes: minutes,
      presenter,
      broll: body?.broll === true,
      ...(training ? { kind: "training" as const, title: "Untitled free training", vslAudience: isVslAudience(body?.vslAudience) ? body.vslAudience : "better_clients" } : {}),
    })
    .returning({ id: youtubeVideos.id });
  return NextResponse.json({ ok: true, id: row.id });
}
