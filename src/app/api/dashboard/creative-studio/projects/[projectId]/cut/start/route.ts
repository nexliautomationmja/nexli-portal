import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { creativeCuts } from "@/lib/creative-studio/tables";
import { loadProject, notFound, requireStudioAdmin } from "@/lib/creative-studio/access";
import { clipsOf, projectDetail } from "@/lib/creative-studio/service";
import { DEFAULT_CUT } from "@/lib/creative-studio/autocut";
import { entryFor, latestCut } from "@/lib/creative-studio/autocut-service";
import { isNexliVsl, VSL_CUT } from "@/lib/creative-studio/vsl-shared";

type Ctx = { params: Promise<{ projectId: string }> };

/**
 * Start a new auto-cut version once every clip is rendered. Settings and
 * per-clip fixes carry over from the previous version (a re-rendered take
 * starts clean). The page then renders each clip's piece and joins them.
 */
export async function POST(req: NextRequest, { params }: Ctx) {
  const access = await requireStudioAdmin();
  if (!access.ok) return access.response;
  const project = await loadProject(access.ownerId, (await params).projectId);
  if (!project) return notFound();
  const body = (await req.json().catch(() => null)) as { note?: string } | null;

  const clips = await clipsOf(project.id);
  if (clips.length === 0 || clips.some((c) => c.status !== "done" || !c.videoAssetId)) {
    return NextResponse.json({ error: "The auto-cut starts once every clip is rendered." }, { status: 400 });
  }
  const base = await latestCut(project.id);
  if (base?.status === "cutting") {
    return NextResponse.json({ ...(await projectDetail(project)), cutId: base.id });
  }
  // A video made from a hook test: its first cut starts from the original's trims on the clips it reuses.
  const seed = base ? null : project.hookOf?.cut ?? null;
  const [cut] = await db
    .insert(creativeCuts)
    .values({
      projectId: project.id,
      version: (base?.version ?? 0) + 1,
      // A Nexli VSL starts at 1× (the VSL framework: "never speed up the voice"), with its 0.45 s beat.
      settings: base?.settings ?? seed?.settings ?? (isNexliVsl(project) ? VSL_CUT : DEFAULT_CUT),
      plan: clips.map((c) => {
        const carried = seed?.entries[c.id];
        const prev = carried && carried.version === c.version ? carried : entryFor(base, c);
        return {
          clipId: c.id,
          version: c.version,
          overrides: prev.overrides,
          manual: prev.manual,
          sections: prev.sections,
          segments: [],
          sourceS: 0,
          keptS: 0,
          hash: "",
        };
      }),
      status: "cutting",
      note: typeof body?.note === "string" ? body.note.slice(0, 500) : base ? "New takes" : null,
    })
    .returning({ id: creativeCuts.id });
  return NextResponse.json({ ...(await projectDetail(project)), cutId: cut.id });
}
