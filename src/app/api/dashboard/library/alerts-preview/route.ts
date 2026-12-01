import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { previewLibraryAlerts } from "@/lib/library/alerts";

export const dynamic = "force-dynamic";

/** Pipeline → "Library texts": the settings and what would be texted right now. Read-only: nothing is claimed or sent. */
export async function GET() {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (session.user.role !== "admin") return NextResponse.json({ error: "Not available" }, { status: 403 });
  try {
    return NextResponse.json(await previewLibraryAlerts());
  } catch (err) {
    console.error("[library-alerts] preview failed:", err);
    return NextResponse.json({ error: "Couldn't build the preview." }, { status: 500 });
  }
}
