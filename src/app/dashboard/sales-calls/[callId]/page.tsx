import type { Metadata } from "next";
import { CallNotes } from "./call-notes";

export const metadata: Metadata = { title: "Call notes | Nexli Portal" };

export default async function CallNotesPage({ params }: { params: Promise<{ callId: string }> }) {
  const { callId } = await params;
  return <CallNotes callId={callId} />;
}
