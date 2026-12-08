import { after, NextRequest, NextResponse } from "next/server";
import { loadProject, notFound, requireStudioAdmin } from "@/lib/creative-studio/access";
import { projectDetail } from "@/lib/creative-studio/service";
import { kickCutWorkers, startCut } from "@/lib/creative-studio/cut-runner";
import { latestCut } from "@/lib/creative-studio/autocut-service";

type Ctx = { params: Promise<{ projectId: string }> };

/**
 * Start a new auto-cut version once every clip is rendered (or return the one
 * running) and send the server's workers to cut it (cut-runner.ts): it keeps
 * going with the page closed. Settings and per-clip fixes carry over from the
 * previous version (a re-rendered take starts clean).
 */
export async function POST(req: NextRequest, { params }: Ctx) {
  const access = await requireStudioAdmin();
  if (!access.ok) return access.response;
  const project = await loadProject(access.ownerId, (await params).projectId);
  if (!project) return notFound();
  const body = (await req.json().catch(() => null)) as { note?: string; resume?: boolean } | null;
  // A page looking at a running cut: make sure workers are on it, never start a new version.
  if (body?.resume) {
    const latest = await latestCut(project.id);
    if (latest?.status === "cutting") after(() => kickCutWorkers().catch(() => {}));
    return NextResponse.json(await projectDetail(project));
  }
  const r = await startCut(project, typeof body?.note === "string" ? body.note : undefined);
  if ("error" in r) return NextResponse.json({ error: r.error }, { status: 400 });
  after(() => kickCutWorkers().catch((err) => console.warn("[creative-studio] sending cut workers failed:", err instanceof Error ? err.message : err)));
  return NextResponse.json({ ...(await projectDetail(project)), cutId: r.cutId });
}
