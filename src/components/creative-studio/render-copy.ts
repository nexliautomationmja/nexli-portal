"use client";

import { ALL_FORMATS, BlobSource, canEncodeVideo, Conversion, Input, Mp4OutputFormat, Output, Quality, StreamTarget, type StreamTargetChunk } from "mediabunny";

/**
 * Your own video's render copy (Dec 7 2026). Marcel's 1.6 GB VSL crashed
 * every Lambda copy: each one downloads the whole file and decodes it in
 * 3 GB of memory, and a 4K or very high-bitrate video doesn't fit. The
 * render is 1080p anyway, so before uploading, the browser (hardware
 * decode + encode, via Mediabunny / WebCodecs) makes a copy that fits the
 * frame: H.264 at ~8 Mbps (6 at 30 fps), at most 1920×1080 (1080×1920
 * standing), at most 60 fps, a key frame every second (cheap to seek through
 * the auto-cut's parts). Measured Dec 7: a 12 s 4K60 HEVC clip took 8.8 s in
 * Chrome on this Mac, audio copied, the length exact. The
 * timeline is unchanged, so captions, the auto-cut and a screen
 * recording's line-up all still fit.
 */

/** Width ÷ height and the numbers that decide whether a video needs a copy. */
export interface VideoFacts {
  width: number;
  height: number;
  fps: number;
  bitrate: number;
  codec: string | null;
}

/** Bigger than this (either way round) doesn't render reliably on Lambda. */
const LONG = 1920;
const SHORT = 1080;
/** Above this the files get huge for no visible gain at 1080p. */
const MAX_BITRATE = 30e6;

/** What the browser can read of the file (null = it can't: upload it as it is). */
export async function videoFacts(file: File): Promise<VideoFacts | null> {
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track) return null;
    const stats = await track.computePacketStats(300);
    return { width: track.displayWidth, height: track.displayHeight, fps: stats.averagePacketRate, bitrate: stats.averageBitrate, codec: track.codec };
  } catch {
    return null;
  } finally {
    input.dispose();
  }
}

/** The copy's size: the video scaled down to fit the frame (even numbers), or null when it already fits. */
function copySize(f: VideoFacts): { width: number; height: number } | null {
  const landscape = f.width >= f.height;
  const maxW = landscape ? LONG : SHORT;
  const maxH = landscape ? SHORT : LONG;
  const scale = Math.min(1, maxW / f.width, maxH / f.height);
  if (scale >= 0.98) return null;
  const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);
  return { width: even(f.width * scale), height: even(f.height * scale) };
}

/** The copy's frame rate: 60 for anything fast (59.94, 120), 30 for ordinary video, else its own. */
const copyRate = (fps: number) => (fps > 45 ? 60 : fps > 26 ? 30 : Math.max(1, Math.round(fps)));

/** Whether the file should be uploaded as a render copy (too big a frame, too fast, or too heavy a bitrate). */
export function needsCopy(f: VideoFacts): boolean {
  return Boolean(copySize(f)) || f.fps > 61 || f.bitrate > MAX_BITRATE;
}

/** "3840×2160 · 60 fps · 120 Mbps" */
export const factsLabel = (f: VideoFacts) => `${f.width}×${f.height} · ${Math.round(f.fps)} fps · ${Math.round(f.bitrate / 1e6)} Mbps`;

/**
 * The render copy, written to the browser's private storage as it's made
 * (a 20-minute video never sits in memory), returned as a File to upload.
 * Throws when the browser can't make one (then upload the original).
 */
export async function makeRenderCopy(file: File, facts: VideoFacts, onProgress: (done: number) => void): Promise<File> {
  if (!(await canEncodeVideo("avc"))) throw new Error("This browser can't make an H.264 copy");
  const size = copySize(facts);
  const root = await navigator.storage.getDirectory();
  const name = `render-copy-${Date.now()}.mp4`;
  const handle = await root.getFileHandle(name, { create: true });
  const writable = await handle.createWritable();
  let closed = false;
  const target = new StreamTarget(
    new WritableStream<StreamTargetChunk>({
      async write(chunk) {
        await writable.write({ type: "write", position: chunk.position, data: chunk.data });
      },
      async close() {
        closed = true;
        await writable.close();
      },
    }),
    { chunked: true }
  );
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  try {
    const output = new Output({ format: new Mp4OutputFormat({ fastStart: false }), target });
    const conversion = await Conversion.init({
      input,
      output,
      tracks: "primary",
      video: {
        ...(size ? { width: size.width, height: size.height, fit: "fill" as const } : {}),
        // Always given: without it the encoder assumes 30 fps and spends twice the bits on a 60 fps video.
        frameRate: copyRate(facts.fps),
        codec: "avc",
        // Plenty for a person talking at 1080p, and small: every render machine downloads the whole file.
        quality: new Quality({ bitrate: copyRate(facts.fps) > 31 ? 8e6 : 6e6, bitrateMode: "variable" }),
        keyFrameInterval: 1,
        forceTranscode: true,
      },
    });
    // The picture must come through (an audio-only copy is "valid" but useless).
    const dropped = conversion.discardedTracks.find((d) => d.track.type === "video");
    if (!conversion.isValid || !conversion.utilizedTracks.some((t) => t.type === "video")) {
      const why =
        dropped?.reason === "undecodable_source_codec"
          ? `this browser can't decode its ${dropped.track.codec ?? "video"} picture`
          : dropped?.reason === "no_encodable_target_codec"
            ? "this browser can't encode H.264 at that size"
            : `its picture can't be converted (${dropped?.reason ?? "unknown"})`;
      throw new Error(why);
    }
    conversion.onProgress = (p) => onProgress(Math.min(1, Math.max(0, p)));
    await conversion.execute();
    if (!closed) await writable.close();
    const made = await handle.getFile();
    const base = file.name.replace(/\.[a-z0-9]+$/i, "");
    return new File([made], `${base} (1080p).mp4`, { type: "video/mp4" });
  } catch (err) {
    if (!closed) await writable.abort().catch(() => {});
    await root.removeEntry(name).catch(() => {});
    throw err;
  } finally {
    input.dispose();
  }
}

/** Clear render copies left in the browser's private storage by earlier uploads. */
export async function clearRenderCopies(): Promise<void> {
  try {
    const root = await navigator.storage.getDirectory();
    for await (const key of (root as unknown as { keys(): AsyncIterable<string> }).keys()) {
      if (key.startsWith("render-copy-")) await root.removeEntry(key).catch(() => {});
    }
  } catch {
    /* no private storage: nothing to clear */
  }
}

/**
 * The file to upload: a render copy when the video is too big for the
 * renders (with progress), else the file as it is. `copied` says which, and
 * `facts` what the browser read (null = it couldn't read it).
 */
export async function forUpload(
  file: File,
  onStatus: (label: string) => void
): Promise<{ file: File; copied: boolean; facts: VideoFacts | null; note: string | null }> {
  onStatus("Reading your video…");
  const facts = await videoFacts(file);
  if (!facts || !needsCopy(facts)) return { file, copied: false, facts, note: null };
  await clearRenderCopies();
  try {
    const copy = await makeRenderCopy(file, facts, (done) =>
      onStatus(`Making a 1080p render copy (${factsLabel(facts)} is too heavy to render)… ${Math.floor(done * 100)}%`)
    );
    return { file: copy, copied: true, facts, note: null };
  } catch (err) {
    console.warn("[creative-studio] render copy failed; uploading the original:", err);
    return {
      file,
      copied: false,
      facts,
      note: `Your video is ${factsLabel(facts)} and this browser couldn't make a 1080p copy (${err instanceof Error ? err.message : "unknown error"}), so it went up as it is. If the render crashes, export it as 1080p H.264 and replace it.`,
    };
  }
}

/**
 * An uploaded video that's too heavy for the renders (bigger than the frame,
 * or over 30 Mbps), in words; null when it's fine or unknown.
 */
export function heavyNote(v: { width: number | null; height: number | null; sizeBytes: number | null; durationS: number | null }): string | null {
  const big = v.width && v.height ? Math.max(v.width, v.height) > LONG * 1.02 || Math.min(v.width, v.height) > SHORT * 1.02 : false;
  const mbps = v.sizeBytes && v.durationS && v.durationS > 1 ? (v.sizeBytes * 8) / v.durationS / 1e6 : 0;
  if (!big && mbps <= MAX_BITRATE / 1e6) return null;
  const what = [big ? `${v.width}×${v.height}` : "", mbps > MAX_BITRATE / 1e6 ? `${Math.round(mbps)} Mbps` : ""].filter(Boolean).join(", ");
  return `This file is ${what}: heavier than the renders can handle (the Lambda machines run out of memory). Tap Replace and pick the same file: a 1080p copy goes up instead, and nothing else changes.`;
}
