import { pexels } from "@/lib/youtube-studio/stock/pexels";
import type { StockProvider } from "@/lib/youtube-studio/stock/types";

export { StockError, type StockClip, type StockProvider } from "@/lib/youtube-studio/stock/types";

/** The stock library B-roll comes from (Pexels; a Storyblocks provider can be chosen here later). */
export function stockProvider(): StockProvider {
  return pexels;
}

export const stockConfigured = () => Boolean(process.env.PEXELS_API_KEY);
