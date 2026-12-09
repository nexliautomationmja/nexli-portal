import { NextRequest, NextResponse } from "next/server";
import { isNotNull } from "drizzle-orm";
import { db } from "@/db";
import { creativePresenters } from "@/lib/creative-studio/tables";
import { danielaVoice, requireSalesAdmin } from "@/lib/sales-calls/service";
import { deleteVoice, takesSlot, VoiceNoteError, voiceSlots, type SlotVoice } from "@/lib/sales-calls/voice-note";

/**
 * The voices in the ElevenLabs account (Dec 8 2026, Marcel: "Keep all of the
 * voices for all of the AI avatars but if there are any that are extra and
 * don't need to be in there, please get rid of them"), each sorted into:
 * daniela (her voice-note voice), avatar (an AI avatar's voice in Creative
 * Studio: always kept, never deletable here), portal (the marketing
 * voiceover default), leftover (made by the portal, used by nothing: the
 * extras), other (made in ElevenLabs outside the portal: only deleted one at
 * a time on Marcel's tap) and library (Voice Library / built-in: no slot).
 */

/** generate-tts's default voice (marketing voiceovers). */
const PORTAL_VOICES = new Set(["jqcCZkN6Knx8BJ5TBdYR"]);

type Kind = "daniela" | "avatar" | "portal" | "leftover" | "other" | "library";

async function sorted(ownerId: string) {
  const [slots, current, avatars] = await Promise.all([
    voiceSlots(),
    danielaVoice(ownerId),
    db.select({ voiceId: creativePresenters.voiceId, name: creativePresenters.name }).from(creativePresenters).where(isNotNull(creativePresenters.voiceId)),
  ]);
  const avatarOf = new Map(avatars.map((a) => [a.voiceId as string, a.name]));
  const kindOf = (v: SlotVoice): Kind =>
    v.id === current?.id
      ? "daniela"
      : avatarOf.has(v.id)
        ? "avatar"
        : PORTAL_VOICES.has(v.id)
          ? "portal"
          : !takesSlot(v)
            ? "library"
            : v.madeByPortal
              ? "leftover"
              : "other";
  return {
    used: slots.used,
    limit: slots.limit,
    voices: slots.voices.map((v) => ({ ...v, kind: kindOf(v), avatar: avatarOf.get(v.id) ?? null, slot: takesSlot(v) })),
  };
}

export async function GET() {
  const access = await requireSalesAdmin();
  if (!access.ok) return access.response;
  try {
    return NextResponse.json(await sorted(access.ownerId));
  } catch (err) {
    const message = err instanceof VoiceNoteError ? err.message : "Couldn't read your ElevenLabs voices. Try again.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

/** Delete voices to free slots: { voiceIds } (on Marcel's tap). Never an AI avatar's, Daniela's or one the portal uses. */
export async function DELETE(req: NextRequest) {
  const access = await requireSalesAdmin();
  if (!access.ok) return access.response;
  const body = (await req.json().catch(() => null)) as { voiceIds?: unknown } | null;
  const ids = Array.isArray(body?.voiceIds) ? body.voiceIds.filter((x): x is string => typeof x === "string").slice(0, 40) : [];
  if (!ids.length) return NextResponse.json({ error: "Pick a voice." }, { status: 400 });
  try {
    const before = await sorted(access.ownerId);
    const deletable = new Set(before.voices.filter((v) => v.kind === "leftover" || v.kind === "other").map((v) => v.id));
    const refused = ids.filter((id) => !deletable.has(id));
    if (refused.length) return NextResponse.json({ error: "AI avatar voices, Daniela's and the portal's own voices are kept." }, { status: 400 });
    for (const id of ids) await deleteVoice(id);
    return NextResponse.json(await sorted(access.ownerId));
  } catch (err) {
    const message = err instanceof VoiceNoteError ? err.message : "Couldn't delete that voice. Try again.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
