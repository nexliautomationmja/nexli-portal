import { spawn } from "child_process";
import { promises as fs } from "fs";
import path from "path";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { creativeEdits } from "@/lib/creative-studio/tables";
import { ffmpegPath, probeSpecs, tempDir } from "@/lib/creative-studio/autocut";
import { Readable } from "stream";
import { presignOutput, remotionS3 } from "@/lib/creative-studio/remotion";
import { ProgressiveMp4 } from "@/lib/youtube-studio/progressive-mp4";
import { youtubeVideos } from "@/lib/youtube-studio/tables";
import type { YoutubeVideo } from "@/lib/youtube-studio/access";
import { chaptersOf } from "@/lib/youtube-studio/view";

/**
 * One MP4 from the chapters (Nov 29 2026). Every chapter is rendered by the
 * same Remotion function with the same settings, so their video joins without
 * re-encoding: ffmpeg reads the chapter renders straight from S3 (signed
 * links), copies the video, re-encodes only the sound (no clicks at the
 * joins), and writes a fragmented MP4 to its output, which streams into an S3
 * multipart upload next to the renders. Nothing is held on the function's
 * disk, so length isn't limited by it; the time limit is the request's.
 *
 * Dec 7 2026: on its way to S3 the fragmented MP4 becomes an ordinary
 * fast-start one (progressive-mp4.ts): a fragmented file has no index up
 * front, so Safari read all 520 MB of Marcel's training and Chrome ~120 MB
 * before showing a frame. The upload holds back its first part until the
 * index (moov) is known, then writes it in front. Joins made before that are
 * converted the same way (convertJoined), reading the file back from S3.
 */

export interface StitchChapter {
  projectId: string;
  editId: string;
  index: number;
  start: number;
  durationS: number;
}

export interface StitchState {
  status: "joining" | "done" | "failed";
  at: string;
  bucket?: string;
  key?: string;
  bytes?: number;
  durationS?: number;
  chapters?: StitchChapter[];
  error?: string | null;
  seconds?: number;
  /** "progressive" = ordinary fast-start MP4; older joins (no format) are fragmented until converted. */
  format?: "progressive";
  /** A conversion to fast start is running (since then). */
  converting?: string | null;
}

const PART_BYTES = 32 * 1024 * 1024;

/** Each chapter's finished render, in order (throws a plain message naming the first one that isn't). */
export async function chapterRenders(video: YoutubeVideo) {
  const chapters = await chaptersOf(video.id);
  if (chapters.length === 0) throw new Error("Make the chapters first.");
  const edits = await db
    .select()
    .from(creativeEdits)
    .where(and(inArray(creativeEdits.projectId, chapters.map((c) => c.id)), eq(creativeEdits.status, "done")))
    .orderBy(desc(creativeEdits.version));
  return chapters.map((c) => {
    const edit = edits.find((e) => e.projectId === c.id);
    if (!edit?.outputKey || !edit.renderBucket) throw new Error(`Chapter ${(c.youtubeIndex ?? 0) + 1} isn't rendered yet.`);
    return { chapter: c, edit };
  });
}

/** Join the chapters into one MP4 in the Remotion bucket. Throws a plain message on a problem. */
export async function stitchVideo(video: YoutubeVideo, deadline: number): Promise<StitchState> {
  const started = Date.now();
  const renders = await chapterRenders(video);
  const urls = await Promise.all(renders.map((r) => presignOutput(r.edit.renderBucket!, r.edit.outputKey!, 3 * 3600)));

  // Same frame size, rate and sound everywhere, or a copy-join would break: name the odd one out.
  const specs = await Promise.all(urls.map((u) => probeSpecs(u)));
  const ref = specs[0];
  specs.forEach((s, i) => {
    if (!s.durationS || !s.width) throw new Error(`Couldn't read chapter ${i + 1}'s render. Render it again.`);
    if (s.width !== ref.width || s.height !== ref.height || s.fps !== ref.fps || !s.hasAudio) {
      throw new Error(`Chapter ${i + 1}'s render doesn't match the others (${s.width}×${s.height}, ${s.fps} fps). Render it again.`);
    }
  });
  let t = 0;
  const chapters: StitchChapter[] = renders.map((r, i) => {
    const c = { projectId: r.chapter.id, editId: r.edit.id, index: r.chapter.youtubeIndex ?? i, start: Math.round(t * 1000) / 1000, durationS: specs[i].durationS ?? 0 };
    t += c.durationS;
    return c;
  });

  const dir = await tempDir("yt-join");
  const list = path.join(dir, "list.txt");
  await fs.writeFile(list, `ffconcat version 1.0\n${urls.map((u, i) => `file '${u.replace(/'/g, "'\\''")}'\nduration ${specs[i].durationS}`).join("\n")}\n`);
  const bucket = renders[0].edit.renderBucket!;
  const slug = video.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "youtube-video";
  const key = `youtube/${video.id}/${Date.now()}-${slug}.mp4`;
  const ff = spawn(
    await ffmpegPath(),
    [
      "-hide_banner",
      "-loglevel",
      "error",
      "-f",
      "concat",
      "-safe",
      "0",
      "-protocol_whitelist",
      "file,http,https,tcp,tls,crypto",
      "-i",
      list,
      "-map",
      "0:v:0",
      "-map",
      "0:a:0",
      "-c:v",
      "copy",
      "-c:a",
      "aac",
      "-b:a",
      "192k",
      "-ar",
      "48000",
      "-movflags",
      "+frag_keyframe+empty_moov+default_base_moof",
      "-f",
      "mp4",
      "pipe:1",
    ],
    { stdio: ["ignore", "pipe", "pipe"] }
  );
  let stderr = "";
  ff.stderr.on("data", (d) => (stderr = (stderr + String(d)).slice(-2000)));
  const timer = setTimeout(() => ff.kill("SIGKILL"), Math.max(10_000, deadline - Date.now() - 20_000));

  let bytes = 0;
  try {
    bytes = await uploadProgressive(ff.stdout as AsyncIterable<Buffer>, bucket, key, async () => {
      const code: number = await new Promise((resolve) => (ff.exitCode !== null ? resolve(ff.exitCode) : ff.on("close", (c) => resolve(c ?? 1))));
      if (code !== 0) throw new Error(Date.now() > deadline - 25_000 ? "Joining took longer than one request allows. Use the editor timeline for now." : `ffmpeg stopped: ${stderr.split("\n").slice(-3).join(" ").slice(0, 300)}`);
    });
  } catch (err) {
    ff.kill("SIGKILL");
    throw err;
  } finally {
    clearTimeout(timer);
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
  return { status: "done", at: new Date().toISOString(), bucket, key, bytes, durationS: Math.round(t * 1000) / 1000, chapters, error: null, seconds: Math.round((Date.now() - started) / 1000), format: "progressive" };
}

/**
 * A fragmented MP4 streamed into S3 as an ordinary fast-start MP4. Its sample
 * bytes go up in 32 MB parts as they come; the first part waits until the end,
 * when the index is known and goes in front of it (S3 puts parts in number
 * order, whatever order they were sent). `finished` runs once the source is
 * read (the join checks ffmpeg's exit there). Returns the file's size.
 */
export async function uploadProgressive(source: AsyncIterable<Buffer | Uint8Array>, bucket: string, key: string, finished: () => Promise<void>): Promise<number> {
  const { client, sdk } = remotionS3();
  const upload = await client.send(new sdk.CreateMultipartUploadCommand({ Bucket: bucket, Key: key, ContentType: "video/mp4" }));
  const uploadId = upload.UploadId;
  if (!uploadId) throw new Error("S3 didn't start the upload.");
  const parts: { ETag: string; PartNumber: number }[] = [];
  let bytes = 0;
  const put = async (n: number, body: Buffer) => {
    const r = await client.send(new sdk.UploadPartCommand({ Bucket: bucket, Key: key, UploadId: uploadId, PartNumber: n, Body: body }));
    parts.push({ ETag: r.ETag ?? "", PartNumber: n });
    bytes += body.length;
  };
  let first: Buffer | null = null;
  let buf: Buffer[] = [];
  let size = 0;
  let next = 2;
  const remux = new ProgressiveMp4(async (chunk) => {
    buf.push(chunk);
    size += chunk.length;
    if (size < PART_BYTES) return;
    const body = Buffer.concat(buf, size);
    buf = [];
    size = 0;
    if (!first) first = body;
    else await put(next++, body);
  });
  try {
    for await (const chunk of source) await remux.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength));
    await finished();
    const { header } = remux.finish();
    const rest = Buffer.concat(buf, size);
    if (!first) await put(1, Buffer.concat([header, rest]));
    else {
      if (rest.length) await put(next++, rest);
      await put(1, Buffer.concat([header, first]));
    }
    parts.sort((a, b) => a.PartNumber - b.PartNumber);
    await client.send(new sdk.CompleteMultipartUploadCommand({ Bucket: bucket, Key: key, UploadId: uploadId, MultipartUpload: { Parts: parts } }));
    return bytes;
  } catch (err) {
    await client.send(new sdk.AbortMultipartUploadCommand({ Bucket: bucket, Key: key, UploadId: uploadId })).catch(() => {});
    throw err;
  }
}

/**
 * A join from before fast start (fragmented): read it back from S3 and write
 * the fast-start copy next to it, then point the video at it. Claimed (a claim
 * older than 15 minutes belongs to a request that died), so the page and the
 * cron never convert together; a join made meanwhile wins.
 */
export async function convertJoined(videoId: string): Promise<"converted" | "busy" | "nothing"> {
  const [claimed] = await db
    .update(youtubeVideos)
    .set({ stitch: sql`${youtubeVideos.stitch} || jsonb_build_object('converting', now()::text)` })
    .where(
      and(
        eq(youtubeVideos.id, videoId),
        sql`${youtubeVideos.stitch}->>'status' = 'done'`,
        sql`${youtubeVideos.stitch}->>'format' IS NULL`,
        sql`(${youtubeVideos.stitch}->>'converting' IS NULL OR (${youtubeVideos.stitch}->>'converting')::timestamptz < now() - interval '15 minutes')`
      )
    )
    .returning({ stitch: youtubeVideos.stitch });
  if (!claimed) {
    const [now] = await db.select({ stitch: youtubeVideos.stitch }).from(youtubeVideos).where(eq(youtubeVideos.id, videoId)).limit(1);
    const st = now?.stitch as StitchState | null;
    return st?.status === "done" && !st.format ? "busy" : "nothing";
  }
  const st = claimed.stitch as unknown as StitchState;
  if (!st.bucket || !st.key) return "nothing";
  try {
    const url = await presignOutput(st.bucket, st.key, 3600);
    const res = await fetch(url);
    if (!res.ok || !res.body) throw new Error(`Couldn't read the joined file (${res.status})`);
    const key = st.key.replace(/\.mp4$/, "") + "-faststart.mp4";
    const t0 = Date.now();
    const bytes = await uploadProgressive(Readable.fromWeb(res.body as import("stream/web").ReadableStream) as AsyncIterable<Buffer>, st.bucket, key, async () => {});
    const next: StitchState = { ...st, key, bytes, format: "progressive", converting: null };
    await db
      .update(youtubeVideos)
      .set({ stitch: next as unknown as Record<string, unknown> })
      .where(and(eq(youtubeVideos.id, videoId), sql`${youtubeVideos.stitch}->>'key' = ${st.key}`));
    console.info("[youtube-studio] fast-start copy made:", JSON.stringify({ videoId, key, bytes, seconds: Math.round((Date.now() - t0) / 1000) }));
    return "converted";
  } catch (err) {
    console.error("[youtube-studio] fast-start copy failed:", err instanceof Error ? err.message : err);
    await db
      .update(youtubeVideos)
      .set({ stitch: sql`${youtubeVideos.stitch} - 'converting'` })
      .where(and(eq(youtubeVideos.id, videoId), sql`${youtubeVideos.stitch}->>'key' = ${st.key}`));
    throw err;
  }
}
