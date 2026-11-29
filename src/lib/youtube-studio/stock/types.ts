/** One stock video a provider found (Pexels today; Storyblocks can plug in behind the same shape). */
export interface StockClip {
  provider: string;
  id: string;
  /** The clip's page on the provider's site (for credit and checking). */
  pageUrl: string;
  author: string;
  authorUrl: string | null;
  durationS: number;
  width: number;
  height: number;
  /** A still to look at (Claude picks between candidates by these). */
  previewUrl: string;
  /** The file to download: the 1080p rendition when there is one. */
  fileUrl: string;
  fileWidth: number;
  fileHeight: number;
}

export interface StockProvider {
  id: string;
  /** Videos for a plain visual query, landscape, at least `minDurationS` long. */
  search(query: string, opts: { minDurationS: number; perPage?: number }): Promise<StockClip[]>;
  /** The credit line for a clip ("Video by X on Pexels"). */
  credit(clip: Pick<StockClip, "author" | "provider">): string;
}

/** A plain message for the page (missing key, rate limit). */
export class StockError extends Error {}
