import type { EditStyle } from "@/remotion/types";
import type { CreativeFormat, CreativeRig } from "@/lib/creative-studio/tables";

/** The four edit styles from the editing rulebook (client-safe). */
export const EDIT_STYLES: { id: EditStyle; label: string; blurb: string; slots: string }[] = [
  { id: "solo", label: "Solo", blurb: "Captions plus one title banner. Nothing else.", slots: "Captions · title" },
  { id: "pov", label: "Organic / POV", blurb: "Instagram's white text stickers. No captions, no brand colors.", slots: "Stickers" },
  { id: "vsl", label: "VSL", blurb: "One left-column card at a time, sequenced. No top banner.", slots: "Captions · cards" },
  { id: "ladder", label: "Ladder", blurb: "Title, a price pill and client tag per person, red qualifier, CTA.", slots: "Captions · title · rungs · qualifier · CTA" },
];

export const STYLE_LABEL: Record<EditStyle, string> = {
  solo: "Solo",
  pov: "Organic / POV",
  vsl: "VSL",
  ladder: "Ladder",
  custom: "Your way",
  cinematic: "Cinematic",
  keynote: "Keynote",
  mix: "Mix",
};

/**
 * The new way (Dec 4 2026, remotion/creator/plan.ts): creator-style edits
 * Claude plans beat by beat. Vertical ads, and 16:9 VSLs since Dec 6.
 */
export const NEW_STYLES: { id: "cinematic" | "keynote" | "mix"; label: string; blurb: string; slots: string }[] = [
  {
    id: "cinematic",
    label: "Cinematic",
    blurb: "Two-tone captions over her chest, a wide and a close camera with motion-blur whips, frosted-glass cards, a calendar that turns into the CTA.",
    slots: "Kinetic captions · glass cards · whips · sound",
  },
  {
    id: "keynote",
    label: "Keynote",
    blurb: "Kinetic captions and punch-ins on her, then bright full-screen slides tilted in 3D: huge numbers, charts that build as she says them.",
    slots: "Kinetic captions · punch-ins · slides · sound",
  },
  {
    id: "mix",
    label: "Mix",
    blurb: "Cinematic over her — kinetic captions, camera whips, glass cards, the calendar CTA — with Keynote's full-screen slides for the numbers.",
    slots: "Kinetic captions · glass cards · slides · whips · sound",
  },
];

/** The new way's styles (Claude plans them beat by beat; see creator-edit.ts). */
export const isCreatorStyle = (s: unknown): s is "cinematic" | "keynote" | "mix" => s === "cinematic" || s === "keynote" || s === "mix";

/** The style that fits the video: rig for ads, VSL for 16:9. */
export function suggestedStyle(format: CreativeFormat, rig: CreativeRig): EditStyle {
  if (format === "vsl_16x9") return "vsl";
  if (rig === "duo" || rig === "trio") return "ladder";
  if (rig === "solo_selfie") return "pov";
  return "solo";
}

export const isEditStyle = (v: unknown): v is EditStyle =>
  v === "solo" || v === "pov" || v === "vsl" || v === "ladder" || v === "custom" || isCreatorStyle(v);
