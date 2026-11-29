import { NextRequest, NextResponse } from "next/server";
import { signPaths } from "@/lib/creative-studio/storage";
import { presignOutput } from "@/lib/creative-studio/remotion";
import { loadVideo, requireYoutubeAdmin, videoNotFound } from "@/lib/youtube-studio/access";
import { chapterMaterials, chapterStarts, mediaFiles, srtInput, timelineInput } from "@/lib/youtube-studio/package-data";
import { buildSrt } from "@/lib/youtube-studio/srt";
import { buildTimeline, toFcpxml, toXmeml } from "@/lib/youtube-studio/timeline";
import type { StitchState } from "@/lib/youtube-studio/stitch";
import type { YoutubePackage } from "@/lib/youtube-studio/package";

export const maxDuration = 60;

type Ctx = { params: Promise<{ videoId: string; file: string }> };

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "youtube-video";

/**
 * The files that go with the video:
 * captions.srt · timeline.fcpxml (Final Cut, Resolve) · timeline-premiere.xml (Premiere) ·
 * description.txt · files.json (every media file for the editor folder, with a 24 h link).
 * The timelines take ?base=/absolute/folder (where he saves the media) for their file links.
 */
export async function GET(req: NextRequest, { params }: Ctx) {
  const access = await requireYoutubeAdmin();
  if (!access.ok) return access.response;
  const { videoId, file } = await params;
  const video = await loadVideo(access.ownerId, videoId);
  if (!video) return videoNotFound();
  const mats = await chapterMaterials(video);
  if (mats.length === 0 || mats.some((m) => !m.plate)) return NextResponse.json({ error: "Approve every chapter's cut first." }, { status: 409 });
  const stitch = video.stitch as StitchState | null;
  const { starts } = chapterStarts(mats, stitch);
  const name = slug(video.title);
  const download = (body: string, filename: string, type: string) =>
    new NextResponse(body, { headers: { "Content-Type": `${type}; charset=utf-8`, "Content-Disposition": `attachment; filename="${filename}"`, "Cache-Control": "no-store" } });

  if (file === "captions.srt") return download(buildSrt(srtInput(mats, starts)), `${name}.srt`, "application/x-subrip");
  if (file === "description.txt") {
    const pkg = video.package as unknown as YoutubePackage | null;
    if (!pkg) return NextResponse.json({ error: "Write the YouTube details first." }, { status: 409 });
    return download(`${pkg.title}\n\n${pkg.description}\n\nTags: ${pkg.tags.join(", ")}\n`, `${name}-description.txt`, "text/plain");
  }
  if (file === "timeline.fcpxml" || file === "timeline-premiere.xml") {
    const base = req.nextUrl.searchParams.get("base")?.trim() || "/Users/you/Movies/YouTube";
    const tl = buildTimeline(video.title, timelineInput(mats));
    return file === "timeline.fcpxml" ? download(toFcpxml(tl, base), `${name}.fcpxml`, "application/xml") : download(toXmeml(tl, base), `${name}-premiere.xml`, "application/xml");
  }
  if (file === "files.json") {
    const files = mediaFiles(mats);
    const signed = await signPaths(files.map((f) => f.storagePath), 24 * 3600);
    const joined = stitch?.status === "done" && stitch.bucket && stitch.key ? await presignOutput(stitch.bucket, stitch.key, 24 * 3600).catch(() => null) : null;
    return NextResponse.json({
      files: [
        ...(joined ? [{ relPath: `${name}.mp4`, url: joined }] : []),
        ...files.map((f) => ({ relPath: f.relPath, url: signed.get(f.storagePath) ?? null })).filter((f) => f.url),
      ],
    });
  }
  return NextResponse.json({ error: "Unknown file" }, { status: 404 });
}
