import { execFile } from "child_process";
import { ffmpegPath } from "@/lib/creative-studio/autocut";
import { mp4Name, presignDownload, presignOutput, remotionS3 } from "@/lib/creative-studio/remotion";

/**
 * Can the joined MP4 actually be fetched? (Dec 7 2026: Marcel's preview
 * wouldn't play and Download opened a page instead of saving.) Asks S3 for the
 * file the way a browser does: HEAD on the object, then the preview link
 * (plain and with a Range, as a <video> asks) and the download link, reading
 * only the first bytes. Logs what AWS answered and returns a plain problem, or
 * null when the file comes back as an MP4.
 */

interface Probe {
  status: number | null;
  type?: string | null;
  length?: string | null;
  disposition?: string | null;
  range?: string | null;
  /** The MP4's first box ("ftyp" for a good file). */
  box?: string | null;
  /** S3's error code and message, when it refused. */
  code?: string | null;
  message?: string | null;
  error?: string;
}

async function probe(url: string, range: boolean): Promise<Probe> {
  try {
    const res = await fetch(url, { headers: range ? { Range: "bytes=0-63" } : {}, signal: AbortSignal.timeout(10_000) });
    const out: Probe = {
      status: res.status,
      type: res.headers.get("content-type"),
      length: res.headers.get("content-length"),
      disposition: res.headers.get("content-disposition"),
      range: res.headers.get("content-range"),
    };
    if (!res.ok) {
      const body = (await res.text().catch(() => "")).slice(0, 1000);
      out.code = /<Code>([^<]*)<\/Code>/.exec(body)?.[1] ?? null;
      out.message = /<Message>([^<]*)<\/Message>/.exec(body)?.[1] ?? (body.slice(0, 200) || null);
      return out;
    }
    const reader = res.body?.getReader();
    const first = reader ? await reader.read() : null;
    await reader?.cancel().catch(() => {});
    out.box = first?.value && first.value.length >= 8 ? Buffer.from(first.value.subarray(4, 8)).toString("latin1") : null;
    return out;
  } catch (err) {
    return { status: null, error: err instanceof Error ? `${err.name}: ${err.message}` : String(err) };
  }
}

/** What ffmpeg sees in the file's first seconds: its streams, and any decode errors. */
async function streamsOf(url: string): Promise<{ streams: string[]; decode: string }> {
  const bin = await ffmpegPath();
  const run = (args: string[]) =>
    new Promise<string>((resolve) => execFile(bin, args, { timeout: 60_000, maxBuffer: 4 * 1024 * 1024 }, (_e, _o, se) => resolve(String(se))));
  const info = await run(["-hide_banner", "-i", url]);
  const decode = await run(["-hide_banner", "-v", "error", "-t", "4", "-i", url, "-f", "null", "-"]);
  return {
    streams: info.split("\n").filter((l) => /Stream #|Duration:|major_brand|compatible_brands/.test(l)).map((l) => l.trim().slice(0, 300)),
    decode: decode.trim().slice(0, 600) || "clean",
  };
}

const recent = new Map<string, { at: number; problem: string | null }>();
const FRESH_MS = 2 * 60_000;

export async function checkJoinedFile(bucket: string, key: string, title: string, o: { log?: boolean; deep?: boolean } = {}): Promise<string | null> {
  const known = recent.get(key);
  if (!o.deep && known && Date.now() - known.at < FRESH_MS) return known.problem;

  const { client, sdk } = remotionS3();
  const head = await client
    .send(new sdk.HeadObjectCommand({ Bucket: bucket, Key: key }))
    .then((h) => ({ size: h.ContentLength ?? null, type: h.ContentType ?? null }))
    .catch((err: unknown) => ({ error: err instanceof Error ? `${err.name}: ${err.message}` : String(err) }));
  const [playUrl, downloadUrl] = await Promise.all([presignOutput(bucket, key, 600), presignDownload(bucket, key, mp4Name(title), 600)]);
  const [play, playRange, download] = await Promise.all([probe(playUrl, false), probe(playUrl, true), probe(downloadUrl, false)]);
  // TEMPORARY (Dec 7 2026, the joined training wouldn't play in Marcel's Chrome): what ffmpeg sees, and a
  // 15-minute link in the (private) logs so the exact file can be tried in a browser. Remove once found.
  const deep = o.deep ? { ...(await streamsOf(playUrl).catch((err) => ({ error: String(err) }))), debugUrl: await presignOutput(bucket, key, 900) } : undefined;
  const report = { key, head, play, playRange, download, deep };

  let problem: string | null = null;
  const refused = [play, playRange, download].find((p) => p.status === null || p.status >= 400);
  if ("error" in head) problem = `AWS can't find the joined file (${head.error.slice(0, 160)}). Press Join again.`;
  else if (!head.size) problem = "The joined file on AWS is empty. Press Join again.";
  else if (refused) problem = `AWS refused the file link: ${refused.code ?? refused.status ?? "no answer"}${refused.message ? ` (${refused.message.slice(0, 160)})` : refused.error ? ` (${refused.error.slice(0, 160)})` : ""}.`;
  else if (play.box !== "ftyp") problem = `The joined file doesn't start like an MP4 (first box "${play.box ?? "none"}"). Press Join again.`;

  if (o.log !== false && (o.deep || !known || known.problem !== problem)) {
    (problem ? console.error : console.info)("[youtube-studio] joined file check:", JSON.stringify(report).slice(0, 6000));
  }
  recent.set(key, { at: Date.now(), problem });
  return problem;
}
