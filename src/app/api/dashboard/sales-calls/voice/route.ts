import { NextRequest, NextResponse } from "next/server";
import { danielaVoice, requireSalesAdmin, setDanielaVoice } from "@/lib/sales-calls/service";
import { checkVoice, cloneDanielaVoice, VoiceNoteError } from "@/lib/sales-calls/voice-note";

export const maxDuration = 300;

/** Which ElevenLabs voice is Daniela's for voice notes (null until it's set up). */
export async function GET() {
  const access = await requireSalesAdmin();
  if (!access.ok) return access.response;
  return NextResponse.json({ voice: await danielaVoice(access.ownerId) });
}

/**
 * Set up Daniela's voice: { clone: true } learns it from her own Creative
 * Studio clips (ElevenLabs Instant Voice Cloning), { voiceId } uses a voice
 * already in ElevenLabs, { clear: true } forgets it.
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
      const made = await cloneDanielaVoice(access.ownerId);
      const voice = { id: made.id, name: made.name };
      await setDanielaVoice(access.ownerId, voice);
      return NextResponse.json({ voice, clips: made.clips });
    }
    if (typeof body?.voiceId === "string") {
      const id = body.voiceId.trim();
      const voice = { id, name: await checkVoice(id) };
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
