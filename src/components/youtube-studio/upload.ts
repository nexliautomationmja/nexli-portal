"use client";

import { prepareFrame, toPng, uploadToTarget } from "@/components/creative-studio/upload";
import type { YoutubeVideoView } from "@/lib/youtube-studio/view";
import { ytApi } from "@/components/youtube-studio/ui";

/**
 * The video's frame (16:9, used as-is; a WebP becomes a PNG, since Kling takes
 * PNG or JPG): sign → direct upload → register. Returns the fresh video.
 */
export async function uploadVideoFrame(videoId: string, file: File): Promise<YoutubeVideoView> {
  if (!/^image\//.test(file.type)) throw new Error("That file isn't an image.");
  const prepared = await prepareFrame(file, false);
  const img = prepared.mime === "image/png" || prepared.mime === "image/jpeg" ? prepared : { ...prepared, ...(await toPng(prepared.blob)) };
  const base = ytApi(`${videoId}/frame`);
  const sign = await fetch(base, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "sign", mime: img.mime }) });
  const target = await sign.json().catch(() => null);
  if (!sign.ok || !target?.token) throw new Error(target?.error || "Couldn't start the upload");
  await uploadToTarget(target, img.blob, img.mime);
  const reg = await fetch(base, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "register", path: target.path, mime: img.mime, width: prepared.width, height: prepared.height }),
  });
  const out = await reg.json().catch(() => null);
  if (!reg.ok || !out?.id) throw new Error(out?.error || "Couldn't save the frame");
  return out as YoutubeVideoView;
}
