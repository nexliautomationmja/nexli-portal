import { StockError, type StockClip, type StockProvider } from "@/lib/youtube-studio/stock/types";

/**
 * Pexels' free video API (https://www.pexels.com/api/). Free for commercial
 * use, no attribution required, though Pexels asks for credit where possible
 * (the YouTube description lists it). Default limits: 200 requests an hour,
 * 20,000 a month. Needs PEXELS_API_KEY.
 */

type PexelsFile = { quality?: string; file_type?: string; width?: number; height?: number; link?: string };
type PexelsVideo = {
  id: number;
  url: string;
  image: string;
  duration: number;
  width: number;
  height: number;
  user?: { name?: string; url?: string };
  video_files?: PexelsFile[];
};

/** The best file to cut from: 1920 wide (or the closest under 2600), never 4K. */
function pickFile(files: PexelsFile[]): PexelsFile | null {
  const mp4 = files.filter((f) => f.link && (f.file_type ?? "video/mp4") === "video/mp4" && f.width && f.height && f.width >= f.height);
  const usable = mp4.filter((f) => (f.width ?? 0) <= 2600);
  const pool = usable.length ? usable : mp4;
  return pool.sort((a, b) => Math.abs((a.width ?? 0) - 1920) - Math.abs((b.width ?? 0) - 1920))[0] ?? null;
}

export const pexels: StockProvider = {
  id: "pexels",
  async search(query, { minDurationS, perPage = 8 }) {
    const key = process.env.PEXELS_API_KEY;
    if (!key) throw new StockError("Stock B-roll needs a Pexels API key: add PEXELS_API_KEY in Vercel (free at pexels.com/api).");
    const url = `https://api.pexels.com/v1/videos/search?query=${encodeURIComponent(query)}&orientation=landscape&size=medium&per_page=${perPage}`;
    const res = await fetch(url, { headers: { Authorization: key } });
    if (res.status === 429) throw new StockError("Pexels' hourly limit is used up. B-roll carries on within the hour.");
    if (res.status === 401 || res.status === 403) throw new StockError("Pexels refused the API key. Check PEXELS_API_KEY in Vercel.");
    if (!res.ok) throw new StockError(`Pexels search failed (${res.status}).`);
    const body = (await res.json().catch(() => null)) as { videos?: PexelsVideo[] } | null;
    const out: StockClip[] = [];
    for (const v of body?.videos ?? []) {
      if (!v || typeof v.duration !== "number" || v.duration < minDurationS) continue;
      const file = pickFile(v.video_files ?? []);
      if (!file?.link) continue;
      out.push({
        provider: "pexels",
        id: String(v.id),
        pageUrl: v.url,
        author: v.user?.name || "Pexels",
        authorUrl: v.user?.url ?? null,
        durationS: v.duration,
        width: v.width,
        height: v.height,
        previewUrl: v.image,
        fileUrl: file.link,
        fileWidth: file.width ?? v.width,
        fileHeight: file.height ?? v.height,
      });
    }
    return out;
  },
  credit: (clip) => `Video by ${clip.author} on Pexels`,
};
