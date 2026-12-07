import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { creativeEdits } from "@/lib/creative-studio/tables";
import { loadProject, notFound, requireStudioAdmin } from "@/lib/creative-studio/access";
import { projectDetail } from "@/lib/creative-studio/service";
import { latestEdit } from "@/lib/creative-studio/edit-service";
import { isCreatorStyle } from "@/lib/creative-studio/edit-styles";
import { logoKey, logosForWords, uploadLogo } from "@/lib/creative-studio/brand-logos";
import type { BrandLogo } from "@/remotion/logos";

export const maxDuration = 300;

type Ctx = { params: Promise<{ projectId: string }> };

/**
 * Brand logos in a new-way edit's captions (brand-logos.ts). Each change is a
 * new version of the edit, like moving things.
 * POST { action: "find" }                   → Claude finds the brands, each with its logo.
 * POST { action: "toggle", name, on }        → show or leave out one brand's logo.
 * POST { action: "upload", name, dataUrl }   → your own logo for a brand (kept for every video).
 */
export async function POST(req: NextRequest, { params }: Ctx) {
  const access = await requireStudioAdmin();
  if (!access.ok) return access.response;
  const project = await loadProject(access.ownerId, (await params).projectId);
  if (!project) return notFound();
  const body = (await req.json().catch(() => null)) as { action?: unknown; name?: unknown; on?: unknown; dataUrl?: unknown } | null;
  const edit = await latestEdit(project.id);
  if (!edit) return NextResponse.json({ error: "Pick a style first" }, { status: 400 });
  if (!isCreatorStyle(edit.style)) return NextResponse.json({ error: "Brand logos are in the new way's captions (Cinematic, Keynote or Mix)." }, { status: 400 });
  if (edit.status === "rendering") return NextResponse.json({ error: "Wait for the render to finish." }, { status: 409 });
  const vertical = edit.props.format !== "vsl_16x9";
  const name = typeof body?.name === "string" ? body.name.trim().slice(0, 60) : "";
  let logos: BrandLogo[] = edit.props.logos ?? [];
  let notes: string;

  try {
    if (body?.action === "find") {
      logos = await logosForWords(access.ownerId, edit.props.words, { vertical, prev: edit.props.logos });
      const missing = logos.filter((l) => !l.src).map((l) => l.name);
      notes = logos.length
        ? `Brand logos: ${logos.map((l) => l.name).join(", ")}.${missing.length ? ` No logo found for ${missing.join(", ")}: upload one.` : ""}`
        : "No brands named in this video.";
    } else if (body?.action === "toggle" && name) {
      const key = logoKey(name);
      if (!logos.some((l) => logoKey(l.name) === key)) return NextResponse.json({ error: "That brand isn't in this edit." }, { status: 404 });
      const on = body.on === true;
      logos = logos.map((l) => (logoKey(l.name) === key ? { ...l, off: on ? undefined : true } : l)).map(({ off, ...l }) => (off ? { ...l, off } : l));
      notes = `${name}'s logo ${on ? "on" : "off"}.`;
    } else if (body?.action === "upload" && name && typeof body.dataUrl === "string") {
      const key = logoKey(name);
      if (!logos.some((l) => logoKey(l.name) === key)) return NextResponse.json({ error: "That brand isn't in this edit." }, { status: 404 });
      const src = await uploadLogo(access.ownerId, name, body.dataUrl);
      logos = logos.map((l) => (logoKey(l.name) === key ? { ...l, src } : l));
      notes = `Your logo for ${name} (used in every video from now on).`;
    } else {
      return NextResponse.json({ error: "Nothing to change" }, { status: 400 });
    }
  } catch (err) {
    console.error("[creative-studio] brand logos failed:", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: err instanceof Error ? err.message : "The brand logos failed" }, { status: 500 });
  }

  await db.insert(creativeEdits).values({
    projectId: project.id,
    version: edit.version + 1,
    style: edit.style,
    finalCutAssetId: edit.finalCutAssetId,
    props: { ...edit.props, logos },
    notes,
    note: null,
  });
  return NextResponse.json(await projectDetail(project));
}
