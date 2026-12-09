import { NextRequest, NextResponse } from "next/server";
import { danielaPresenter, danielaVoice, requireSalesAdmin, setDanielaVoice } from "@/lib/sales-calls/service";
import { checkVoice, cloneDanielaVoice, cloneFromSample, VoiceNoteError } from "@/lib/sales-calls/voice-note";

export const maxDuration = 300;

/**
 * Which ElevenLabs voice is Daniela's for voice notes: her Creative Studio
 * presenter's when it has one (used automatically), else one set up here.
 * presenter = her presenter when it only has a voice sample (one tap makes it
 * a voice).
 */
export async function GET() {
  const access = await requireSalesAdmin();
  if (!access.ok) return access.response;
  const [voice, p] = await Promise.all([danielaVoice(access.ownerId), danielaPresenter(access.ownerId)]);
  return NextResponse.json({ voice, presenter: p && !p.voiceId && p.voicePath ? { name: p.name } : null });
}

/**
 * Set up Daniela's voice when her presenter has no ElevenLabs voice:
 * { fromPresenter: true } makes one from her presenter's voice sample,
 * { clone: true } learns it from her own Creative Studio clips (ElevenLabs
 * Instant Voice Cloning), { voiceId } uses a voice already in ElevenLabs,
 * { clear: true } forgets it.
 */
export async function POST(req: NextRequest) {
  const access = await requireSalesAdmin();
  if (!access.ok) return access.response;
  const body = (await req.json().catch(() => null)) as { clone?: unknown; voiceId?: unknown; clear?: unknown; fromPresenter?: unknown } | null;
  try {
    if (body?.clear === true) {
      await setDanielaVoice(access.ownerId, null);
      return NextResponse.json({ voice: null });
    }
    if (body?.fromPresenter === true) {
      const p = await danielaPresenter(access.ownerId);
      if (!p?.voicePath) return NextResponse.json({ error: "Daniela's presenter in Creative Studio has no saved voice." }, { status: 400 });
      const voice = await cloneFromSample(p.voicePath, p.name);
      await setDanielaVoice(access.ownerId, voice);
      return NextResponse.json({ voice: { ...voice, source: "setting" } });
    }
    if (body?.clone === true) {
      const made = await cloneDanielaVoice(access.ownerId);
      const voice = { id: made.id, name: made.name };
      await setDanielaVoice(access.ownerId, voice);
      return NextResponse.json({ voice: { ...voice, source: "setting" }, clips: made.clips });
    }
    if (typeof body?.voiceId === "string") {
      const id = body.voiceId.trim();
      const voice = { id, name: await checkVoice(id) };
      await setDanielaVoice(access.ownerId, voice);
      return NextResponse.json({ voice: { ...voice, source: "setting" } });
    }
    return NextResponse.json({ error: "Nothing to do" }, { status: 400 });
  } catch (err) {
    console.error("[sales-calls] Daniela's voice setup failed:", err instanceof Error ? err.message : err);
    const message = err instanceof VoiceNoteError ? err.message : "Setting up Daniela's voice failed. Try again.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
