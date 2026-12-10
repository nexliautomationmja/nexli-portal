import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { claudeError } from "@/lib/creative-studio/script";
import { removePaths } from "@/lib/creative-studio/storage";
import { callView, danielaVoice, loadCall, requireSalesAdmin, salesCalls, setDanielaVoice, voicePace } from "@/lib/sales-calls/service";
import { CLONE_VERSION, cloneDanielaVoice, deleteVoice, recordVoiceNote, VoiceNoteError, voiceNoteUrl, writeVoiceScript } from "@/lib/sales-calls/voice-note";

export const maxDuration = 800;

type Ctx = { params: Promise<{ callId: string }> };

const notFound = () => NextResponse.json({ error: "Call notes not found" }, { status: 404 });

/** Plays the voice note in the portal (a fresh signed link). */
export async function GET(_req: NextRequest, { params }: Ctx) {
  const access = await requireSalesAdmin();
  if (!access.ok) return access.response;
  const row = await loadCall(access.ownerId, (await params).callId);
  if (!row?.voiceNote) return notFound();
  const url = await voiceNoteUrl(row.voiceNote, 3600);
  if (!url) return notFound();
  return NextResponse.redirect(url, { status: 302, headers: { "Cache-Control": "no-store" } });
}

/**
 * Daniela's voice note: { action: "make" } has Claude write it from the
 * analysis and records it; { action: "record", script } records Marcel's
 * edited script. Either replaces the one before. The first one learns her
 * voice from her previous Creative Studio videos.
 */
export async function POST(req: NextRequest, { params }: Ctx) {
  const access = await requireSalesAdmin();
  if (!access.ok) return access.response;
  const row = await loadCall(access.ownerId, (await params).callId);
  if (!row) return notFound();
  if (!row.analysis) return NextResponse.json({ error: "Write the analysis first." }, { status: 400 });
  const body = (await req.json().catch(() => null)) as { action?: unknown; script?: unknown } | null;
  try {
    // The first voice note learns her voice from her previous videos (kept for every one after).
    // A clone made the older way is learned again once (its slot freed first: it's the portal's own).
    let voice = await danielaVoice(access.ownerId);
    if (!voice || (voice.kind === "clone" && voice.version < CLONE_VERSION)) {
      if (voice) {
        await deleteVoice(voice.id).catch((err) => console.warn("[sales-calls] old Daniela voice not deleted:", err instanceof Error ? err.message : err));
        await setDanielaVoice(access.ownerId, null);
      }
      const made = await cloneDanielaVoice(access.ownerId);
      voice = { id: made.id, name: made.name, kind: "clone", version: CLONE_VERSION };
      await setDanielaVoice(access.ownerId, voice);
    }
    let script: string;
    // Her real talking pace, so the listening time she says (at the player's 1.25×) is right.
    if (body?.action === "make") script = await writeVoiceScript(row.analysis, row.name, row.firm, (await voicePace(access.ownerId).catch(() => null)) ?? undefined);
    else if (body?.action === "record" && typeof body.script === "string") script = body.script;
    else return NextResponse.json({ error: "Nothing to do" }, { status: 400 });
    const note = await recordVoiceNote(row.id, script, voice.id, row.analysis);
    const [updated] = await db.update(salesCalls).set({ voiceNote: note, updatedAt: new Date() }).where(eq(salesCalls.id, row.id)).returning();
    if (row.voiceNote?.path && row.voiceNote.path !== note.path) await removePaths([row.voiceNote.path]).catch(() => {});
    return NextResponse.json({ call: callView(updated), voice });
  } catch (err) {
    console.error("[sales-calls] voice note failed:", err instanceof Error ? err.message : err);
    const message = err instanceof VoiceNoteError ? err.message : claudeError(err, "Making Daniela's voice note failed. Try again.");
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

/** Take the voice note off (their page goes back to the written analysis only). */
export async function DELETE(_req: NextRequest, { params }: Ctx) {
  const access = await requireSalesAdmin();
  if (!access.ok) return access.response;
  const row = await loadCall(access.ownerId, (await params).callId);
  if (!row) return notFound();
  const [updated] = await db.update(salesCalls).set({ voiceNote: null, updatedAt: new Date() }).where(eq(salesCalls.id, row.id)).returning();
  if (row.voiceNote?.path) await removePaths([row.voiceNote.path]).catch(() => {});
  return NextResponse.json({ call: callView(updated) });
}
