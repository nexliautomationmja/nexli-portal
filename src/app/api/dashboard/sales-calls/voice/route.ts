import { NextRequest, NextResponse } from "next/server";
import { danielaVoice, requireSalesAdmin, setDanielaVoice } from "@/lib/sales-calls/service";
import { checkVoice, CLONE_VERSION, cloneDanielaVoice, deleteVoice, VoiceNoteError } from "@/lib/sales-calls/voice-note";

export const maxDuration = 300;

/** Daniela's ElevenLabs voice for voice notes (null until the first voice note learns it from her videos). */
export async function GET() {
  const access = await requireSalesAdmin();
  if (!access.ok) return access.response;
  return NextResponse.json({ voice: await danielaVoice(access.ownerId) });
}

/**
 * Change Daniela's voice: { clone: true } learns it again from her previous
 * Creative Studio videos (ElevenLabs Instant Voice Cloning), { voiceId } uses
 * a voice already in ElevenLabs, { clear: true } forgets it.
 */
export async function POST(req: NextRequest) {
  const access = await requireSalesAdmin();
  if (!access.ok) return access.response;
  const body = (await req.json().catch(() => null)) as { clone?: unknown; voiceId?: unknown; clear?: unknown } | null;
  try {
    if (body?.clear === true) {
      await setDanielaVoice(access.ownerId, null);
      return NextResponse.json({ voice: null });
    }
    if (body?.clone === true) {
      // Learning it again replaces the portal's own clone (frees its slot first).
      const before = await danielaVoice(access.ownerId);
      if (before?.kind === "clone") {
        await deleteVoice(before.id).catch((err) => console.warn("[sales-calls] old Daniela voice not deleted:", err instanceof Error ? err.message : err));
        await setDanielaVoice(access.ownerId, null);
      }
      const made = await cloneDanielaVoice(access.ownerId);
      const voice = { id: made.id, name: made.name, kind: "clone" as const, version: CLONE_VERSION };
      await setDanielaVoice(access.ownerId, voice);
      return NextResponse.json({ voice, clips: made.clips });
    }
    if (typeof body?.voiceId === "string") {
      const id = body.voiceId.trim();
      const voice = { id, name: await checkVoice(id), kind: "pasted" as const, version: CLONE_VERSION };
      await setDanielaVoice(access.ownerId, voice);
      return NextResponse.json({ voice });
    }
    return NextResponse.json({ error: "Nothing to do" }, { status: 400 });
  } catch (err) {
    console.error("[sales-calls] Daniela's voice setup failed:", err instanceof Error ? err.message : err);
    const message = err instanceof VoiceNoteError ? err.message : "Setting up Daniela's voice failed. Try again.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
