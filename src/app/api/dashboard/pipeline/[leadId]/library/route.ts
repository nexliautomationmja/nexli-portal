import { NextResponse } from "next/server";
import { and, eq, isNull } from "drizzle-orm";
import { auth } from "@/auth";
import { db } from "@/db";
import { pipelineLeads } from "@/db/schema";
import { ensurePipelineTable } from "@/lib/pipeline-table";
import { libraryDetailFor } from "@/lib/library/read";

/** One Pipeline lead's educational-library activity (Nexli's own pipeline only). */
export async function GET(_req: Request, { params }: { params: Promise<{ leadId: string }> }) {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (session.user.role !== "admin") return NextResponse.json({ error: "Not available" }, { status: 403 });
  const { leadId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(leadId)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  await ensurePipelineTable();
  const [lead] = await db
    .select({ id: pipelineLeads.id, email: pipelineLeads.email, ghlContactId: pipelineLeads.ghlContactId })
    .from(pipelineLeads)
    .where(and(eq(pipelineLeads.id, leadId), eq(pipelineLeads.ownerId, session.user.id), isNull(pipelineLeads.deletedAt)))
    .limit(1);
  if (!lead) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json(await libraryDetailFor(lead));
}
