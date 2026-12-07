import sharp from "sharp";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { creativeBrandLogos } from "@/lib/creative-studio/tables";
import { askClaude } from "@/lib/creative-studio/script";
import { logoToken, type BrandLogo } from "@/remotion/logos";
import type { CaptionWord } from "@/remotion/types";

/**
 * Brand logos in the captions (Dec 7 2026, Marcel: "when a business or brand
 * is mentioned (for example, Meta), their logo pulls up in the captions").
 *
 * Claude lists the brands the video names (and the words it uses for each);
 * each brand's logo comes from this workspace's library, else the brand's own
 * site icon (Google's favicon service, at its largest), else the Simple Icons
 * set (CC0), else it waits for an upload. Logos are kept as 128 px WebP data
 * URIs: small enough to live in the edit, so renders never wait on a link.
 *
 * Meta's own brands are marked: Meta's ad rules need its approval to use
 * their logos (transparency.meta.com, "Brand usage"), so in a vertical ad
 * they start off; on a 16:9 VSL (a landing page) they start on.
 */

const META_BRANDS = new Set(["meta", "facebook", "instagram", "whatsapp", "messenger", "threads"]);
const MAX_BRANDS = 30;
const SIZE = 128;

interface FoundBrand {
  name: string;
  domain: string | null;
  mentions: string[];
  meta: boolean;
}

const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["brands"],
  properties: {
    brands: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["name", "domain", "mentions", "meta"],
        properties: {
          name: { type: "string" },
          domain: { type: "string" },
          mentions: { type: "array", items: { type: "string" } },
          meta: { type: "boolean" },
        },
      },
    },
  },
} as const;

const SYSTEM = `You find the brands a video names out loud, so their logos can pop up in its captions.

A brand is a real company, product, app, platform or chain said by its name: Meta, Facebook, Instagram, Google, YouTube, TikTok, QuickBooks, Panda Express, Starbucks, ChatGPT, Nexli. Not generic words (ads, a CRM, a website, social media, AI), not government agencies (the IRS), not people, not places.

For each brand:
- name: its usual name ("Panda Express").
- domain: its main website's domain, no https and no path ("pandaexpress.com"; Meta → "meta.com", ChatGPT → "chatgpt.com"); "" if you don't know it.
- mentions: every distinct way the transcript writes it, word for word as it appears there, without the punctuation around it ("Panda Express", "Instagram", "IG"). Only words that are in the transcript.
- meta: true when Meta Platforms owns it (Meta, Facebook, Instagram, WhatsApp, Messenger, Threads), else false.

Each brand once. None named → an empty list.`;

/** The brands the words name (Claude), each with the words it's said with — checked against the words themselves. */
export async function findBrands(words: CaptionWord[]): Promise<FoundBrand[]> {
  const said = words.map((w) => w.display ?? w.word);
  const text = said.join(" ");
  if (!text.trim()) return [];
  const raw = (await askClaude({
    system: SYSTEM,
    content: [{ type: "text", text: `Transcript:\n${text}` }],
    schema: SCHEMA,
    maxTokens: 8000,
    effort: "low",
    refusal: "Claude declined to look for brands in this video.",
    tooLong: "The brand list came back cut off.",
    unreadable: "The brand list came back unreadable.",
    timeoutMs: 120_000,
  })) as { brands?: { name?: unknown; domain?: unknown; mentions?: unknown; meta?: unknown }[] };
  const tokens = said.map(logoToken);
  const inVideo = (phrase: string) => {
    const p = phrase.split(/\s+/).map(logoToken).filter(Boolean);
    return p.length > 0 && tokens.some((_, i) => p.every((t, k) => tokens[i + k] === t));
  };
  const out: FoundBrand[] = [];
  for (const b of raw.brands ?? []) {
    const name = typeof b.name === "string" ? b.name.replace(/\s+/g, " ").trim().slice(0, 60) : "";
    const key = logoToken(name.replace(/\s+/g, ""));
    if (!key || out.some((o) => logoToken(o.name.replace(/\s+/g, "")) === key)) continue;
    const mentions = [...new Set((Array.isArray(b.mentions) ? b.mentions : []).filter((m): m is string => typeof m === "string").map((m) => m.trim()).filter(inVideo))].slice(0, 6);
    if (!mentions.length) continue;
    const domain = typeof b.domain === "string" ? b.domain.toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "").replace(/^www\./, "").trim() : "";
    out.push({ name, domain: /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(domain) ? domain : null, mentions, meta: b.meta === true || META_BRANDS.has(key) });
    if (out.length >= MAX_BRANDS) break;
  }
  return out;
}

const keyOf = (name: string) => logoToken(name.replace(/\s+/g, ""));
const asDataUri = (b: Buffer) => `data:image/webp;base64,${b.toString("base64")}`;

/**
 * Any logo image → a 128 px square WebP with a clear background. A dark logo
 * on a clear background (a black wordmark) would vanish on the video, so it
 * goes on a white rounded tile.
 */
async function normalize(input: Buffer): Promise<string> {
  const fitted = await sharp(input)
    .ensureAlpha()
    .resize(SIZE, SIZE, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png()
    .toBuffer();
  const { data } = await sharp(fitted).raw().toBuffer({ resolveWithObject: true });
  let alpha = 0;
  let lum = 0;
  let solid = 0;
  for (let i = 0; i < data.length; i += 4) {
    const a = data[i + 3] / 255;
    alpha += a;
    if (a > 0.5) {
      lum += (0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]) / 255;
      solid++;
    }
  }
  const coverage = alpha / (data.length / 4);
  const dark = solid > 0 && lum / solid < 0.35;
  if (coverage < 0.55 && dark) {
    const inner = await sharp(fitted).resize(100, 100, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer();
    const tile = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}"><rect width="${SIZE}" height="${SIZE}" rx="28" fill="#ffffff"/></svg>`);
    return asDataUri(await sharp(tile).composite([{ input: inner, left: 14, top: 14 }]).webp({ quality: 90 }).toBuffer());
  }
  return asDataUri(await sharp(fitted).webp({ quality: 90 }).toBuffer());
}

/** The brand's own site icon, as Google keeps it (up to 256 px). Null when there's only a small one. */
async function fromSite(domain: string): Promise<string | null> {
  try {
    const res = await fetch(`https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=256`, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) return null;
    const bytes = Buffer.from(await res.arrayBuffer());
    if (bytes.length > 2_000_000) return null;
    const meta = await sharp(bytes).metadata();
    if (!meta.width || !meta.height || meta.width < 96 || meta.height < 96) return null;
    return await normalize(bytes);
  } catch {
    return null;
  }
}

/** The brand's mark from the Simple Icons set (CC0), white or black on its brand colour, as an app icon. */
async function fromSimpleIcons(name: string): Promise<string | null> {
  const key = keyOf(name);
  const icons = (await import("simple-icons")) as unknown as Record<string, { title?: string; slug?: string; hex?: string; path?: string }>;
  const icon = Object.values(icons).find((i) => i && typeof i === "object" && i.path && (keyOf(i.title ?? "") === key || i.slug === key));
  if (!icon?.path || !icon.hex) return null;
  const hex = icon.hex;
  const [r, g, b] = [0, 2, 4].map((k) => parseInt(hex.slice(k, k + 2), 16) / 255);
  const ink = 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.6 ? "#000000" : "#ffffff";
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}" viewBox="0 0 128 128"><rect width="128" height="128" rx="28" fill="#${hex}"/><g transform="translate(28 28) scale(3)"><path d="${icon.path}" fill="${ink}"/></g></svg>`;
  return asDataUri(await sharp(Buffer.from(svg)).webp({ quality: 92 }).toBuffer());
}

/** The brand's logo: this workspace's library, else found (and kept there). Null = none found. */
export async function logoFor(ownerId: string, brand: { name: string; domain: string | null }): Promise<string | null> {
  const key = keyOf(brand.name);
  const [have] = await db
    .select({ dataUri: creativeBrandLogos.dataUri })
    .from(creativeBrandLogos)
    .where(and(eq(creativeBrandLogos.ownerId, ownerId), eq(creativeBrandLogos.key, key)))
    .limit(1);
  if (have) return have.dataUri;
  let source: "site" | "simple-icons" = "site";
  let dataUri = brand.domain ? await fromSite(brand.domain) : null;
  if (!dataUri) {
    source = "simple-icons";
    dataUri = await fromSimpleIcons(brand.name).catch(() => null);
  }
  if (!dataUri) return null;
  await db
    .insert(creativeBrandLogos)
    .values({ ownerId, key, name: brand.name, domain: brand.domain, source, dataUri })
    .onConflictDoNothing();
  return dataUri;
}

/** An uploaded logo for a brand (a data URL from the page): kept in the library, used from then on. */
export async function uploadLogo(ownerId: string, name: string, dataUrl: string): Promise<string> {
  const m = /^data:image\/[a-z0-9.+-]+;base64,(.+)$/i.exec(dataUrl);
  if (!m) throw new Error("That isn't an image.");
  const bytes = Buffer.from(m[1], "base64");
  if (bytes.length > 3_000_000) throw new Error("That image is too big (3 MB at most).");
  const meta = await sharp(bytes).metadata().catch(() => null);
  if (!meta?.width || !meta.height) throw new Error("That image couldn't be read. Try a PNG, JPG, WebP or SVG.");
  const dataUri = await normalize(bytes);
  const key = keyOf(name);
  await db
    .insert(creativeBrandLogos)
    .values({ ownerId, key, name, source: "upload", dataUri })
    .onConflictDoUpdate({ target: [creativeBrandLogos.ownerId, creativeBrandLogos.key], set: { dataUri, source: "upload", updatedAt: new Date() } });
  return dataUri;
}

/**
 * The brand logos for an edit's words: the brands Claude finds, each with its
 * logo. A brand already in `prev` keeps its on/off choice; Meta's own brands
 * start off in a vertical ad.
 */
export async function logosForWords(ownerId: string, words: CaptionWord[], o: { vertical: boolean; prev?: BrandLogo[] }): Promise<BrandLogo[]> {
  const brands = await findBrands(words);
  return Promise.all(
    brands.map(async (b): Promise<BrandLogo> => {
      const before = o.prev?.find((p) => keyOf(p.name) === keyOf(b.name));
      const src = await logoFor(ownerId, b).catch((err) => {
        console.error("[creative-studio] logo lookup failed:", b.name, err instanceof Error ? err.message : err);
        return null;
      });
      const off = before ? Boolean(before.off) : b.meta && o.vertical;
      return { name: b.name, match: b.mentions, src, ...(b.meta ? { meta: true } : {}), ...(off ? { off: true } : {}) };
    })
  );
}

export { keyOf as logoKey, fromSite as siteLogo, fromSimpleIcons as simpleIconLogo };
