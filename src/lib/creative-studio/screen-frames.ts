import { spawn } from "child_process";
import { ffmpegPath } from "@/lib/creative-studio/autocut";
import { ACTIVITY_H, ACTIVITY_STEP, ACTIVITY_W } from "@/lib/creative-studio/screen-sync";

/**
 * Reading a screen recording for "when are you writing" (screen-service.ts):
 * ffmpeg samples it by its link, small and gray. Kept apart from the
 * database code so it can be tried on a local file.
 */

/** Samples of the video (ACTIVITY_W × ACTIVITY_H gray bytes each), every ACTIVITY_STEP seconds from `start`. */
export async function sampleFrames(url: string, start: number, length: number): Promise<Uint8Array[]> {
  const bin = await ffmpegPath();
  const size = ACTIVITY_W * ACTIVITY_H;
  const args = [
    "-hide_banner",
    "-loglevel",
    "error",
    "-nostdin",
    "-protocol_whitelist",
    "file,http,https,tcp,tls,crypto",
    // Frames nothing else is decoded from aren't needed for two samples a second.
    "-skip_frame",
    "noref",
    "-ss",
    start.toFixed(3),
    "-t",
    length.toFixed(3),
    "-i",
    url,
    "-an",
    "-sn",
    "-vf",
    `fps=${1 / ACTIVITY_STEP},scale=${ACTIVITY_W}:${ACTIVITY_H}:flags=area,format=gray`,
    "-f",
    "rawvideo",
    "-pix_fmt",
    "gray",
    "pipe:1",
  ];
  return new Promise((resolve, reject) => {
    const proc = spawn(bin, args, { stdio: ["ignore", "pipe", "pipe"] });
    const frames: Uint8Array[] = [];
    let pending: Buffer<ArrayBufferLike> = Buffer.alloc(0);
    let stderr = "";
    const timer = setTimeout(() => proc.kill("SIGKILL"), 270_000);
    proc.stdout.on("data", (chunk: Buffer) => {
      pending = pending.length ? Buffer.concat([pending, chunk]) : chunk;
      while (pending.length >= size) {
        frames.push(new Uint8Array(pending.subarray(0, size)));
        pending = pending.subarray(size);
      }
    });
    proc.stderr.on("data", (d: Buffer) => {
      stderr = (stderr + d.toString()).slice(-2000);
    });
    proc.on("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
    proc.on("close", (code, signal) => {
      clearTimeout(timer);
      if (signal === "SIGKILL") return reject(new Error("Reading the screen recording took too long"));
      // Nothing read is never "no writing": it's a failure to read it (the page tries again).
      if (frames.length === 0) return reject(new Error(`ffmpeg couldn't read the screen recording (exit ${code}): ${stderr.split("\n").filter(Boolean).slice(-3).join(" ").slice(0, 300)}`));
      resolve(frames);
    });
  });
}

