import { spawn } from "child_process";
import { promises as fs } from "fs";
import os from "os";
import path from "path";
import { and, desc, eq, isNotNull, isNull } from "drizzle-orm";
import { db } from "@/db";
import { askClaude } from "@/lib/creative-studio/script";
import { AUDIENCE } from "@/lib/creative-studio/offer-facts";
import { ffmpegPath } from "@/lib/creative-studio/autocut";
import { CREATIVE_BUCKET, ensureCreativeBucket, signPaths } from "@/lib/creative-studio/storage";
import { creativeAssets, creativeClips, creativeProjects } from "@/lib/creative-studio/tables";
import { getSupabase } from "@/lib/supabase";
import { STATUS_LABEL } from "@/lib/sales-calls/methodology";
import { OFFER_PHONE, SYSTEM_PIECES } from "@/lib/sales-calls/offer";
import { analysisKey, VOICE_DEFAULT_SPEED, type Analysis, type VoiceCue, type VoiceNote } from "@/lib/sales-calls/types";
import { hasFunnelSection } from "@/lib/sales-calls/funnels";
import { LAUNCH_LATEST_DAYS, LAUNCH_TARGET_DAYS } from "@/lib/drs-pricing";

/**
 * Daniela's voice note on a Bottleneck Analysis (Dec 8 2026, Marcel: "for
 * everything written, we can have Daniela analyze it … They can get the
 * text-based version [or] the simple down version with Daniela's voice notes
 * breaking down all of the intricacies … one full voice note of her breaking
 * it down"). Claude writes what she says from the analysis Marcel approved,
 * ElevenLabs speaks it in Daniela's voice (with the timing of every
 * character, for the read-along), and the mp3 is kept in the creative-studio
 * bucket. Daniela had no ElevenLabs voice (Kling speaks her from a written
 * description), so her voice-note voice is cloned from her previous Creative
 * Studio videos the first time a voice note is made (Marcel: "just pull her
 * voice from the previous videos"), or Marcel pastes a voice ID.
 */

const API = "https://api.elevenlabs.io/v1";
/**
 * Her voice notes are spoken by Eleven v4 (Dec 8 2026, Marcel: "I need her to
 * not sound robotic … talking at an actual, real talking pace"): ElevenLabs'
 * most expressive model, built to keep a cloned voice steady across long text.
 * Multilingual v2 (the first voice notes) is the fallback when the account
 * can't use v4. Stability a little under the middle (lower = more natural
 * range, higher = monotone), and a real talking pace (1.0 is slow for a voice
 * note; her edited videos even run at 1.2×; ElevenLabs allows up to 1.2).
 */
const TTS_MODELS = [
  { id: "eleven_v4", settings: { stability: 0.4, similarity_boost: 0.75, style: 0, use_speaker_boost: true, speed: 1.1 } },
  { id: "eleven_multilingual_v2", settings: { stability: 0.4, similarity_boost: 0.8, style: 0.2, use_speaker_boost: true, speed: 1.1 } },
] as const;
/** eleven_multilingual_v2 (the fallback) takes up to 10,000 characters a request; the voice note with the offer runs about 5,500. */
export const VOICE_SCRIPT_MAX = 8000;

export class VoiceNoteError extends Error {}

function key(): string {
  const k = process.env.ELEVENLABS_API_KEY;
  if (!k) throw new VoiceNoteError("ElevenLabs isn't set up (ELEVENLABS_API_KEY is missing in Vercel).");
  return k;
}

/** A plain-English reason for an ElevenLabs refusal. */
async function refusal(r: Response, what: string): Promise<VoiceNoteError> {
  return explain(r.status, await r.json().catch(() => null), what);
}

function detailText(body: unknown): string {
  const detail = (body as { detail?: unknown } | null)?.detail;
  const d = (Array.isArray(detail) ? detail[0] : detail) as { status?: string; message?: string; msg?: string } | string | undefined;
  return typeof d === "string" ? d : typeof d === "object" && d ? `${d.status ?? ""} ${d.message ?? d.msg ?? ""}` : "";
}

function explain(statusCode: number, body: unknown, what: string): VoiceNoteError {
  const r = { status: statusCode };
  const detail = (body as { detail?: unknown } | null)?.detail;
  const d = (Array.isArray(detail) ? detail[0] : detail) as { status?: string; message?: string; msg?: string } | string | undefined;
  const status = typeof d === "object" && d ? (d.status ?? "") : "";
  const message = typeof d === "string" ? d : typeof d === "object" && d ? (d.message ?? d.msg ?? "") : "";
  const all = `${status} ${message}`;
  console.warn(`[sales-calls] ElevenLabs refused (${what}): ${r.status} ${all.slice(0, 300)}`);
  if (r.status === 401 && /permission/i.test(all)) {
    return new VoiceNoteError(`The ElevenLabs API key isn't allowed to ${what}. In ElevenLabs → Developers → API Keys, edit the key and turn on Text to Speech and Voices (write).`);
  }
  if (r.status === 401) return new VoiceNoteError("ElevenLabs refused the API key. Check ELEVENLABS_API_KEY in Vercel.");
  if (/quota|credit/i.test(all) || r.status === 402) return new VoiceNoteError("ElevenLabs is out of credits for this month. Top up the plan, then try again.");
  if (/voice_not_found|not.found/i.test(all) || r.status === 404) return new VoiceNoteError("ElevenLabs doesn't have that voice anymore. Set up Daniela's voice again.");
  if (/voice_limit|voices? limit|maximum (number|amount)/i.test(all)) {
    return new VoiceNoteError(
      `Your ElevenLabs plan has no free voice slots left${message ? ` (ElevenLabs: "${message.slice(0, 160)}")` : ""}. Delete a voice you don't use in ElevenLabs → Voices → My Voices, then tap Make again.`
    );
  }
  if (/can_not_use_instant_voice_cloning|instant voice cloning|subscription/i.test(all)) {
    return new VoiceNoteError("Your ElevenLabs plan doesn't include voice cloning (Starter or above does). Upgrade it, or paste the ID of a voice you already have.");
  }
  return new VoiceNoteError(`ElevenLabs couldn't ${what} (${r.status}${message ? `: ${message.slice(0, 160)}` : ""}).`);
}

// ── What she says ─────────────────────────────────────────────────────

const DIGIT_WORDS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"];
/** Marcel's number the way Daniela says it: "three two one, four five six, six two eight seven". */
export const SPOKEN_PHONE = (() => {
  const d = OFFER_PHONE.tel.replace(/\D/g, "").slice(-10).split("").map((x) => DIGIT_WORDS[Number(x)]);
  return `${d.slice(0, 3).join(" ")}, ${d.slice(3, 6).join(" ")}, ${d.slice(6).join(" ")}`;
})();
const wordsOnly = (s: string) => s.toLowerCase().replace(/[^a-z]+/g, " ").trim();
/** The number written in digits ("321-456-6287", "(321) 456 6287"), which she'd read as amounts. */
const PHONE_DIGITS = (() => {
  const d = OFFER_PHONE.tel.replace(/\D/g, "").slice(-10);
  return new RegExp(`(?:\\+?1[\\s.-]*)?\\(?${d.slice(0, 3)}\\)?[\\s.-]*${d.slice(3, 6)}[\\s.-]*${d.slice(6)}`, "g");
})();

/**
 * Marcel's number is in what she says, spoken digit by digit: digits become
 * words, and a script without it gets one closing line that says it (Dec 10
 * 2026, Marcel: "Have her literally say the phone number").
 */
export function withSpokenPhone(script: string, offer: boolean): string {
  const s = script.replace(PHONE_DIGITS, SPOKEN_PHONE);
  if (wordsOnly(s).includes(wordsOnly(SPOKEN_PHONE))) return s;
  const close = offer
    ? `And here's Marcel's personal number, not some business line: ${SPOKEN_PHONE}. Again, that's ${SPOKEN_PHONE}. Give him a call, and he'll go over the engagement with you so you can get where you want to be.`
    : `And here's Marcel's personal number, not some business line: ${SPOKEN_PHONE}. Again, that's ${SPOKEN_PHONE}. Give him a call, and he'll go over any of it with you.`;
  return `${s.trimEnd()}\n\n${close}`;
}

/**
 * The voice note walks them through their analysis (Dec 8 2026), and since
 * Dec 10 2026 it then takes them to the offer under it like a salesperson
 * who isn't salesy (Marcel: "go through the bottlenecks and just say, all of
 * these issues that you have, we actually help solve them with everything
 * below … Don't have her say exactly all of this stuff but implement all of
 * these talking points … tie it all together with our process for the
 * bottleneck analysis"), and gives them Marcel's personal number out loud.
 * Without the offer (Marcel unticked it), the old close: no selling.
 */
const SYSTEM = `You write a voice note for Daniela, Nexli's AI avatar. Nexli builds client-acquisition systems for CPA firms (${AUDIENCE.written}). Marcel, Nexli's founder, ran a discovery call with a firm owner and wrote them a Bottleneck Analysis. Daniela records the simple version of it: one voice note that walks the owner through ALL of it, so they get every point without reading the document.{offerIntro} ElevenLabs reads your words out loud exactly as written.

What she covers, in this order:
1. Who she is, in the first two sentences: "Hi {first name}, it's Daniela, Nexli's AI avatar." Then that Marcel asked her to walk them through the Bottleneck Analysis from their call, and how long it takes, written exactly as "about {minutes}" (the real listening time is filled in there; never write a number of minutes or seconds yourself).
2. The real numbers: what the analysis leads with (their growth in their own numbers).
3. The score: how many of the areas they covered are in place, which need work and which are missing, named plainly.
4. Their number one bottleneck and why it's the one holding them back, then anything else holding them back.
5. Each area that was discussed, one short paragraph each: what was heard, what it's costing them, what good looks like for them. Skip areas that weren't discussed.
6. The plan of action, step by step ("first", "then", "after that").
{close}

How she sounds (the way people actually talk in a voice note, never like she's reading a report):
- A sharp, warm advisor leaving a voice note for someone she respects. Conversational, direct, specific to them. "You" and "your firm".
- Contractions everywhere (you're, it's, that's, don't). A natural mix of short and medium sentences; now and then a very short one for weight ("That's the gap.").
- Spoken connectors where a person would use them: "So,", "Now,", "Here's the thing,", "Honestly,", "And look,", "The good news is". Vary them; never the same one twice in a row.
- The odd rhetorical question ("So what does that mean for you?"). A comma or an ellipsis (…) where she'd naturally pause for a beat, used sparingly.
- Never stiff or written-sounding: no "Firstly", "Additionally", "In conclusion", "It is important to note", no reading out headings or labels, no lists read aloud. Never ALL CAPS (it gets shouted), except CPA.
- Written for the ear: every number, amount and percentage in words ("one point four million dollars", "twenty clients", "ten percent"), no symbols ($, %, &, /, #), no abbreviations other than CPA (write "CPA"). No lists, headings, markdown, emojis, stage directions or audio tags.
- One paragraph per topic.
- Marcel's phone number is always said digit by digit in words, exactly: "${SPOKEN_PHONE}". Never write it in digits.
- {length}

Rules:
- Only what's in the analysis{offerFacts}. Never invent numbers, results, clients or facts, and never round a figure into a new one.
{salesRules}
- Never name real people other than the owner and Marcel, and never name other firms or TV shows.
- First impression observations are about their website and how the firm comes across online; keep them fair and professional.`;

/** Without the offer: their analysis, nothing sold. */
const PLAIN = {
  offerIntro: "",
  close: `{funnelStep}7. Close: the full written version is on the same page if they'd rather read it, and Marcel will gladly go over any of it with them. Give Marcel's personal number (not a business line) and say it twice: "${SPOKEN_PHONE}".`,
  length: "450 to 650 words in all.",
  offerFacts: "",
  salesRules: "- Never promise results, never sell, never mention prices, fees or what Nexli charges, and never pressure them. It's their analysis, not a pitch.",
};

/** With the offer under her voice note: the breakdown, then how working with Nexli solves it. */
const WITH_OFFER = {
  offerIntro:
    " Then, like a good salesperson who never sounds salesy, she ties every problem she just walked through to how working with Nexli solves it (everything that's included is laid out on the page right below her voice note), and hands them to Marcel.",
  close: `7. The bridge, in one or two sentences: every one of these issues is something Nexli actually solves, and all of it is laid out right below this voice note.{funnelStep}
8. What solves it, tied to THEIR bottlenecks by name (use "What's included below" in the brief: say which of their problems each piece fixes, in their terms; skip a piece that doesn't fit them). Work in all of Marcel's talking points below, in Daniela's own words.
9. Referrals: if they're ready to actually scale, stop relying only on referrals. They keep their referrals while running ads, and the clients who come in from ads bring referrals of their own, so the two compound. Treat growth like a machine, not something that comes and goes: they need a system, and this is that system.
10. The numbers: the monthly investment and the ad spend are laid out below (never read prices or amounts out). Then she points them to the post right under the pricing, the one from Nexli's library: pick the monthly ad budget they'd run and swipe through what it could turn into, the best case, the average and the below-average scenario, plus the slide on the first ninety days of testing. Never read its figures out either; send them to look. Most importantly, Nexli helps dial in their sales process with them so they don't end up in that below-average scenario.
11. Close, warm and direct: Daniela gives them Marcel's personal number, not some business number, and says it twice, digit by digit: "${SPOKEN_PHONE}". They should give him a call so Marcel can go over the engagement with them, together, so they can truly get where they want to be (their goal from the analysis, in a few words). One short last line: the full written analysis is on the same page, and there's a button below to book the follow-up call if they'd rather pick a time.

Marcel's talking points (the ideas, never his words verbatim; fit each to this firm):
- "All of these issues that you have, we actually help solve them with everything below."
- The AI avatar, like Daniela herself: it's the face of their ads and their training, so the firm can scale without the owner being in everything, on camera and in every conversation. Unless they want to learn to build AI themselves, which takes a lot of time: learning AI infrastructure is a whole job of its own.
- Nexli makes them look like the reputable business and the experts they truly are: the website is included, their own branded client portal is included, and they get their own AI avatar that matches their brand.
- Their video ads are polarizing, like Nexli's own: they speak straight to the pain six- and seven-figure taxpayers are dealing with, so those are the people who come in.
- Nexli builds them a funnel, and an education library like the one Nexli has (the one they went through before the call), which educates their prospects leading up to the call.
- "Everything is below. Take a look at it again."`,
  length: "700 to 900 words in all: about two thirds walking through the analysis, one third on how working with Nexli solves it, the referrals, the numbers and Marcel's number.",
  offerFacts: " and in \"What's included below\"",
  salesRules: `- Sell like a trusted advisor, not a pitchman: confident, warm, specific to them, never pushy. No hype ("game-changer", "revolutionary", "unlock", "skyrocket"), no scarcity, deadlines or limited spots, no pressure.
- Never promise or guarantee results, never claim what the system will make them, never quote outcomes, testimonials or other clients' results. Say what each piece does and how it's built to work.
- Never read out prices, fees or dollar amounts of the offer: point them to the numbers below.
- Only the pieces listed in "What's included below"; never invent features, services or terms.`,
};

/** What's included under the voice note (offer.ts), each with the areas it fixes that need work for THIS firm. */
export function includedText(a: Analysis): string {
  const weak = new Map((a.areas ?? []).filter((x) => x.status === "needs-work" || x.status === "missing").map((x) => [x.id, x]));
  const lines = SYSTEM_PIECES.map((p) => {
    const fixes = p.fixes.map((id) => weak.get(id)).filter((x): x is NonNullable<typeof x> => Boolean(x));
    return `- ${p.title}. ${p.body}${fixes.length ? ` Fixes their: ${fixes.map((x) => `${x.name} (${STATUS_LABEL[x.status]})`).join(", ")}.` : ""}`;
  });
  return `What's included below (the Digital Rainmaker System, laid out on the page under the voice note, with the monthly investment, the separate ad budget, then the Nexli library's ad-spend scenarios post right under the pricing (pick a monthly ad budget, swipe through best case, average, below average and the first ninety days of testing), then the button to book a follow-up call with Marcel):\n${lines.join("\n")}`;
}

/**
 * The funnel we recommend sits right under her voice note on the page (Dec 11
 * 2026, Marcel: "below is the type of funnel that we recommend below this
 * voice note, and with the funnel that we recommend, we already have systems
 * dialed in that we can get you up and running within 7 working days … 7 to
 * 14 days, depending on how well you respond"). She points to it without
 * naming or explaining it; with the offer on she says how fast it launches.
 */
const SPOKEN_DAYS: Record<number, string> = { 5: "five", 7: "seven", 10: "ten", 14: "fourteen", 21: "twenty-one" };
/** The launch days as she says them ("seven", "fourteen"). */
const LAUNCH_WORDS = { target: SPOKEN_DAYS[LAUNCH_TARGET_DAYS] ?? String(LAUNCH_TARGET_DAYS), latest: SPOKEN_DAYS[LAUNCH_LATEST_DAYS] ?? String(LAUNCH_LATEST_DAYS) };

const FUNNEL_STEP = {
  offer: ` Then the funnel, in two or three sentences: right below this voice note is the funnel Nexli recommends for their team (don't name it or explain it; the page does). For that funnel Nexli already has the systems dialed in, so it can get them up and running within ${LAUNCH_WORDS.target} days, ${LAUNCH_WORDS.latest} at the latest, depending on how quickly they get Nexli everything it needs from them (their access and their ad account). Once they're live, their ads can be up and running.`,
  plain: "7. One sentence: right below this voice note is the funnel recommended for their team (don't name it or explain it; the page does).\n",
};

export function systemPrompt(offer: boolean, funnel = false): string {
  const parts: Record<string, string> = offer ? WITH_OFFER : PLAIN;
  const prompt = SYSTEM.replace(/\{(offerIntro|close|length|offerFacts|salesRules)\}/g, (_, k: string) => parts[k]);
  if (offer) return prompt.replace("{funnelStep}", funnel ? FUNNEL_STEP.offer : "");
  // Without the offer, the funnel line comes before the close, which moves down one.
  return funnel ? prompt.replace("{funnelStep}7. Close:", `${FUNNEL_STEP.plain}8. Close:`) : prompt.replace("{funnelStep}", "");
}

/** The analysis as Claude reads it (what the prospect sees, nothing of Marcel's private notes beyond it). */
function analysisText(a: Analysis, name: string, firm: string | null): string {
  const first = name.trim().split(/\s+/)[0] || name;
  const areas = a.areas ?? [];
  const scored = areas.filter((x) => x.status !== "not-discussed");
  const count = (s: string) => areas.filter((x) => x.status === s).length;
  const [top, ...more] = a.bottlenecks.filter((b) => b.title.trim());
  const out: string[] = [];
  out.push(`Owner: ${name} (first name ${first})${firm ? `, firm: ${firm}` : ""}.`);
  if (a.intro.trim()) out.push(`Marcel's note at the top: ${a.intro.trim()}`);
  if (a.lead?.title.trim()) out.push(`The real numbers: ${a.lead.title.trim()}. ${a.lead.body.trim()}`);
  if (a.goal.trim()) out.push(`Where they want to be: ${a.goal.trim()}`);
  if (areas.length) {
    out.push(
      `The score: ${count("in-place")} of the ${scored.length} areas discussed are in place, ${count("needs-work")} need work, ${count("missing")} are missing${count("not-discussed") ? `, ${count("not-discussed")} weren't discussed` : ""}.`
    );
    out.push(`Areas: ${areas.map((x) => `${x.name} (${STATUS_LABEL[x.status]})`).join("; ")}.`);
  }
  if (top) out.push(`Their number one bottleneck: ${top.title.trim()}. ${top.why.trim()}`);
  for (const b of more) out.push(`Also holding them back: ${b.title.trim()}. ${b.why.trim()}`);
  for (const x of scored) {
    out.push(`Area "${x.name}" (${STATUS_LABEL[x.status]}). What was heard: ${x.heard.trim()} What it's costing them: ${x.impact.trim()} What good looks like: ${x.fix.trim()}`);
  }
  const plan = a.plan.filter((s) => s.step.trim());
  if (plan.length) out.push(`The plan of action:\n${plan.map((s, i) => `${i + 1}. ${s.step.trim()}: ${s.detail.trim()}`).join("\n")}`);
  if (a.closing.trim()) out.push(`Marcel's closing: ${a.closing.trim()}`);
  return out.join("\n\n");
}

/**
 * How fast she talks in her recordings, in words a minute at 1× (Eleven v4
 * at speed 1.1). The real pace comes from her previous voice notes
 * (service.ts voicePace); this is the fallback before there are any.
 */
export const VOICE_WPM = 170;

const NUMBER_WORDS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];

/**
 * How long a script takes to listen to at the player's 1.25× (Dec 10 2026,
 * Marcel: "don't have her say the time based on 1x speed, have her say it
 * based on 1.25x"), in words she can say, to the nearest half minute:
 * "four minutes", "three and a half minutes", "a minute".
 */
export function spokenListenTime(script: string, wpm: number = VOICE_WPM): string {
  const words = script.split(/\s+/).filter(Boolean).length;
  const minutes = words / Math.max(60, wpm) / VOICE_DEFAULT_SPEED;
  const half = Math.max(1, Math.round(minutes * 2) / 2);
  const whole = Math.floor(half);
  const n = NUMBER_WORDS[whole] ?? String(whole);
  if (half === 1) return "a minute";
  if (half === 1.5) return "a minute and a half";
  return half > whole ? `${n} and a half minutes` : `${n} minutes`;
}

/** A length Claude wrote itself in her opening: "about five minutes", "roughly four and a half minutes", "six-minute". */
const WRITTEN_LENGTH = /\b(?:about |around |roughly |just under |just over |under |over )?(?:a|an|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|\d+)(?: and a half)?[ -]minutes?\b/i;

/**
 * Her opening says the listening time at 1.25×: the {minutes} Claude left is
 * filled in from the script's length, or a length Claude wrote itself in the
 * first paragraph is replaced with it.
 */
export function withListenTime(script: string, wpm: number = VOICE_WPM): string {
  const body = script.replace(/\{minutes\}/g, "");
  const time = spokenListenTime(body, wpm);
  if (script.includes("{minutes}")) return script.replace(/(?:about |around |roughly )?\{minutes\}/g, `about ${time}`);
  const [first, ...rest] = script.split("\n\n");
  if (!WRITTEN_LENGTH.test(first)) return script;
  return [first.replace(WRITTEN_LENGTH, `about ${time}`), ...rest].join("\n\n");
}

/** Claude writes what Daniela says, from the analysis as it stands. */
export async function writeVoiceScript(a: Analysis, name: string, firm: string | null, wpm: number = VOICE_WPM): Promise<string> {
  const offer = a.offer !== false;
  const raw = (await askClaude({
    system: systemPrompt(offer, hasFunnelSection(a.funnels)),
    content: [{ type: "text", text: `${analysisText(a, name, firm)}${offer ? `\n\n${includedText(a)}` : ""}\n\nWrite Daniela's voice note.` }],
    schema: {
      type: "object",
      additionalProperties: false,
      required: ["paragraphs"],
      properties: { paragraphs: { type: "array", items: { type: "string" } } },
    },
    maxTokens: 6000,
    effort: "medium",
    refusal: "Claude couldn't write Daniela's voice note. Try again.",
    tooLong: "Daniela's voice note came back cut off. Try again.",
    unreadable: "Claude's answer couldn't be read. Try again.",
  })) as { paragraphs?: unknown };
  const paras = (Array.isArray(raw.paragraphs) ? raw.paragraphs : []).filter((p): p is string => typeof p === "string" && Boolean(p.trim())).map((p) => p.trim());
  const script = paras.join("\n\n");
  if (!script) throw new VoiceNoteError("Claude didn't write anything for Daniela. Try again.");
  return cleanScript(withListenTime(withSpokenPhone(script, offer), wpm));
}

/** A script as Marcel edited it: plain text, sane length, nothing ElevenLabs would read out oddly. */
export function cleanScript(s: string): string {
  return s
    .replace(/\r\n?/g, "\n")
    .replace(/[*_#`]+/g, "")
    .replace(/&/g, " and ")
    .replace(/[ \t]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, VOICE_SCRIPT_MAX);
}

// ── Her voice ─────────────────────────────────────────────────────────

interface Alignment {
  characters: string[];
  character_start_times_seconds: number[];
  character_end_times_seconds: number[];
}

/** ElevenLabs speaks the script in her voice, with each character's timing (Eleven v4, else Multilingual v2). */
async function speak(voiceId: string, text: string): Promise<{ audio: Buffer; alignment: Alignment | null; model: string }> {
  for (const [i, m] of TTS_MODELS.entries()) {
    const r = await fetch(`${API}/text-to-speech/${encodeURIComponent(voiceId)}/with-timestamps?output_format=mp3_44100_128`, {
      method: "POST",
      headers: { "xi-api-key": key(), "Content-Type": "application/json" },
      body: JSON.stringify({ text, model_id: m.id, voice_settings: m.settings }),
      signal: AbortSignal.timeout(300_000),
    });
    if (!r.ok) {
      const err = await r.json().catch(() => null);
      // The account can't use this model (or the model refuses a setting): try the next one.
      if (i < TTS_MODELS.length - 1 && [400, 403, 404, 422].includes(r.status) && /model|speed|setting/i.test(detailText(err) || JSON.stringify(err ?? ""))) {
        console.warn(`[sales-calls] ${m.id} refused (${r.status}): ${(detailText(err) || JSON.stringify(err ?? "")).slice(0, 200)}; trying ${TTS_MODELS[i + 1].id}`);
        continue;
      }
      throw explain(r.status, err, "record the voice note");
    }
    const body = (await r.json().catch(() => null)) as { audio_base64?: unknown; alignment?: Alignment | null } | null;
    if (typeof body?.audio_base64 !== "string" || !body.audio_base64) throw new VoiceNoteError("ElevenLabs didn't send the recording back. Try again.");
    const al = body.alignment;
    const ok = al && Array.isArray(al.characters) && Array.isArray(al.character_start_times_seconds) && al.characters.length === al.character_start_times_seconds.length;
    return { audio: Buffer.from(body.audio_base64, "base64"), alignment: ok ? al : null, model: m.id };
  }
  throw new VoiceNoteError("ElevenLabs couldn't record the voice note. Try again.");
}

/**
 * The read-along: the script in sentences, each with where it starts in the
 * audio. ElevenLabs times every character of the text it was given; when its
 * characters don't line up with the script, the time is shared out by length.
 */
export function cuesFrom(script: string, alignment: Alignment | null, seconds: number): VoiceCue[] {
  const exact = alignment && alignment.characters.join("") === script;
  const at = (i: number) => {
    if (exact) return alignment.character_start_times_seconds[Math.min(i, alignment.character_start_times_seconds.length - 1)] ?? 0;
    return script.length ? (i / script.length) * seconds : 0;
  };
  const cues: VoiceCue[] = [];
  const paraRe = /[^\n]+/g;
  let pm: RegExpExecArray | null;
  while ((pm = paraRe.exec(script))) {
    const para = pm[0];
    const sentRe = /[^.!?]+(?:[.!?]+["'”’)\]]*|$)\s*/g;
    let sm: RegExpExecArray | null;
    let firstInPara = true;
    while ((sm = sentRe.exec(para))) {
      if (!sm[0]) break;
      const text = sm[0].trim();
      if (!text) continue;
      const lead = sm[0].length - sm[0].trimStart().length;
      const start = pm.index + sm.index + lead;
      cues.push({ t: Math.round(at(start) * 100) / 100, text, ...(firstInPara ? { p: true as const } : {}) });
      firstInPara = false;
    }
  }
  return cues;
}

/** Record the script in her voice and keep it (the old recording, if any, is the caller's to remove). */
export async function recordVoiceNote(callId: string, script: string, voiceId: string, a: Analysis): Promise<VoiceNote> {
  const text = cleanScript(script);
  if (text.length < 40) throw new VoiceNoteError("The script is too short to record.");
  const { audio, alignment, model } = await speak(voiceId, text);
  const ends = alignment?.character_end_times_seconds ?? [];
  // 128 kbps mp3: bytes × 8 / 128,000 when ElevenLabs didn't time it.
  const seconds = Math.round((ends.length ? Math.max(...ends) : (audio.length * 8) / 128_000) * 10) / 10;
  await ensureCreativeBucket();
  const storagePath = `sales-calls/${callId}/daniela-${Date.now()}.mp3`;
  const { error } = await getSupabase().storage.from(CREATIVE_BUCKET).upload(storagePath, audio, { contentType: "audio/mpeg", upsert: true });
  if (error) throw new VoiceNoteError(`Saving the recording failed: ${error.message}`);
  return {
    script: text,
    path: storagePath,
    seconds,
    cues: cuesFrom(text, alignment, seconds),
    voiceId,
    model,
    madeAt: new Date().toISOString(),
    analysisKey: analysisKey(a),
  };
}

/** A fresh link to play a voice note (private bucket). */
export async function voiceNoteUrl(note: VoiceNote, seconds = 6 * 3600): Promise<string | null> {
  const signed = await signPaths([note.path], seconds);
  return signed.get(note.path) ?? null;
}

// ── Setting up Daniela's voice ────────────────────────────────────────

/** A voice ID Marcel pasted: is it in his ElevenLabs? Returns its name. */
export async function checkVoice(voiceId: string): Promise<string> {
  if (!/^[A-Za-z0-9]{10,40}$/.test(voiceId)) throw new VoiceNoteError("That doesn't look like an ElevenLabs voice ID (ElevenLabs → Voices → ⋯ → Copy voice ID).");
  const r = await fetch(`${API}/voices/${encodeURIComponent(voiceId)}`, { headers: { "xi-api-key": key() }, signal: AbortSignal.timeout(20_000) });
  if (!r.ok) throw await refusal(r, "find that voice");
  const body = (await r.json().catch(() => null)) as { name?: unknown } | null;
  return typeof body?.name === "string" && body.name ? body.name : "Daniela";
}

const CLONE_TARGET_S = 150;
const CLONE_MAX_CLIPS = 20;

/** Her recent finished clips in Nexli's own studio: only her speaking to camera (no other presenter, no uploads, no reactions). */
async function danielaClips(ownerId: string): Promise<{ path: string; seconds: number }[]> {
  const rows = await db
    .select({ projectId: creativeClips.projectId, path: creativeAssets.storagePath, durationS: creativeClips.durationS })
    .from(creativeClips)
    .innerJoin(creativeProjects, eq(creativeProjects.id, creativeClips.projectId))
    .innerJoin(creativeAssets, eq(creativeAssets.id, creativeClips.videoAssetId))
    .where(
      and(
        eq(creativeProjects.ownerId, ownerId),
        isNull(creativeProjects.studioId),
        isNull(creativeProjects.presenter),
        eq(creativeClips.status, "done"),
        eq(creativeClips.kind, "to_camera"),
        isNull(creativeClips.speaker),
        isNull(creativeClips.upload),
        isNull(creativeClips.watch),
        isNotNull(creativeAssets.storagePath)
      )
    )
    .orderBy(desc(creativeClips.updatedAt))
    .limit(120);
  // A few from each video, for her voice across many takes.
  const perProject = new Map<string, number>();
  const picked: { path: string; seconds: number }[] = [];
  let total = 0;
  for (const r of rows) {
    if (!r.path || total >= CLONE_TARGET_S || picked.length >= CLONE_MAX_CLIPS) continue;
    const n = perProject.get(r.projectId) ?? 0;
    if (n >= 3) continue;
    perProject.set(r.projectId, n + 1);
    picked.push({ path: r.path, seconds: r.durationS });
    total += r.durationS;
  }
  return picked;
}

/** Trims the silence before and after a line (ffmpeg: trim the start, reverse, trim again, reverse back). */
const TRIM =
  "silenceremove=start_periods=1:start_duration=0:start_threshold=-50dB,areverse,silenceremove=start_periods=1:start_duration=0:start_threshold=-50dB,areverse";

function run(bin: string, args: string[], timeoutMs: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const p = spawn(bin, args, { stdio: ["ignore", "ignore", "pipe"] });
    let err = "";
    p.stderr.on("data", (d) => (err = (err + String(d)).slice(-2000)));
    const timer = setTimeout(() => p.kill("SIGKILL"), timeoutMs);
    p.on("error", (e) => {
      clearTimeout(timer);
      reject(e);
    });
    p.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) resolve();
      else reject(new Error(err.split("\n").filter(Boolean).slice(-2).join(" ") || `ffmpeg exited ${code}`));
    });
  });
}

/**
 * Which way her voice is learned. 1 = the first clones (Dec 8 2026): each clip
 * a separate short sample, which ElevenLabs says causes pacing problems.
 * 2 = one continuous sample (its advice: "use longer, continuous samples to
 * avoid pacing issues"): the clips' speech, silences trimmed, joined with
 * short natural gaps and evened out in loudness. A clone older than this is
 * learned again on the next voice note.
 */
export { CLONE_VERSION } from "@/lib/sales-calls/types";

/**
 * Clone Daniela's voice-note voice from her own clips (Instant Voice Cloning):
 * the speech of up to 20 recent clips (about two and a half minutes) as one
 * continuous sample.
 */
export async function cloneDanielaVoice(ownerId: string): Promise<{ id: string; name: string; clips: number }> {
  const apiKey = key();
  const clips = await danielaClips(ownerId);
  if (clips.length < 4) throw new VoiceNoteError("There aren't enough finished Daniela clips in Creative Studio to learn her voice from. Paste a voice ID instead.");
  const signed = await signPaths(clips.map((c) => c.path), 1800);
  const bin = await ffmpegPath();
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "daniela-voice-"));
  try {
    // Each clip's speech as a .wav in dir.
    const pieces: string[] = [];
    let next = 0;
    // Four at a time; a clip that fails is skipped.
    await Promise.all(
      Array.from({ length: 4 }, async () => {
        while (next < clips.length) {
          const i = next++;
          const url = signed.get(clips[i].path);
          if (!url) continue;
          const out = path.join(dir, `piece-${String(i + 1).padStart(2, "0")}.wav`);
          try {
            // Her speech only: the silence before and after each line trimmed.
            await run(bin, ["-hide_banner", "-loglevel", "error", "-y", "-i", url, "-vn", "-af", TRIM, "-ac", "1", "-ar", "44100", "-c:a", "pcm_s16le", out], 90_000);
            // Half a second of speech at least.
            if ((await fs.stat(out)).size > 44_100) pieces.push(out);
          } catch (err) {
            console.warn("[sales-calls] clip audio skipped:", err instanceof Error ? err.message : err);
          }
        }
      })
    );
    if (pieces.length < 4) throw new VoiceNoteError("Couldn't get enough of Daniela's audio from her clips. Try again, or paste a voice ID.");
    // One continuous sample: the pieces in order with a short breath between, evened out in loudness.
    pieces.sort();
    const gap = path.join(dir, "gap.wav");
    await run(bin, ["-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "anullsrc=r=44100:cl=mono", "-t", "0.35", "-c:a", "pcm_s16le", gap], 30_000);
    const list = path.join(dir, "list.txt");
    await fs.writeFile(list, pieces.map((f) => `file '${f}'\nfile '${gap}'`).join("\n"));
    const sample = path.join(dir, "daniela-sample.mp3");
    await run(bin, ["-hide_banner", "-loglevel", "error", "-y", "-f", "concat", "-safe", "0", "-i", list, "-af", "loudnorm=I=-18:TP=-2:LRA=11", "-ac", "1", "-ar", "44100", "-b:a", "192k", sample], 120_000);
    const bytes = await fs.readFile(sample);
    const form = new FormData();
    const name = "Daniela (Nexli voice notes)";
    form.append("name", name);
    form.append("description", "Daniela, Nexli's AI avatar, learned from her Creative Studio clips (one continuous sample). Used for prospect voice notes on Bottleneck Analyses.");
    form.append("remove_background_noise", "false");
    form.append("labels", JSON.stringify({ source: "nexli-sales-calls" }));
    form.append("files", new Blob([new Uint8Array(bytes)], { type: "audio/mpeg" }), "daniela-sample.mp3");
    const r = await fetch(`${API}/voices/add`, { method: "POST", headers: { "xi-api-key": apiKey }, body: form, signal: AbortSignal.timeout(120_000) });
    if (!r.ok) throw await refusal(r, "make Daniela's voice");
    const body = (await r.json().catch(() => null)) as { voice_id?: unknown } | null;
    if (typeof body?.voice_id !== "string" || !body.voice_id) throw new VoiceNoteError("ElevenLabs didn't return Daniela's voice.");
    return { id: body.voice_id, name, clips: pieces.length };
  } finally {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

// ── Voice slots ───────────────────────────────────────────────────────

/** One voice that takes a slot in the ElevenLabs account (everything but its built-in voices). */
export interface SlotVoice {
  id: string;
  name: string;
  /** cloned | generated | professional | famous | high_quality … as ElevenLabs reports it. */
  category: string;
  createdAt: string | null;
  /** Made by the portal (its labels, or an AI avatar / voice-note name). */
  madeByPortal: boolean;
}

/** Only voices made in the account (cloned or Voice Design) take one of the plan's slots; Voice Library and built-in voices don't. */
export const takesSlot = (v: Pick<SlotVoice, "category">) => v.category === "cloned" || v.category === "generated";

/**
 * What fills the ElevenLabs voice slots (Dec 8 2026, Marcel: "I deleted a
 * couple of voices but it still says I have 30 out of 30"): the account the
 * portal's API key belongs to, its count and limit, and every voice that
 * isn't one of ElevenLabs' built-in ones.
 */
export async function voiceSlots(): Promise<{ used: number | null; limit: number | null; voices: SlotVoice[] }> {
  const headers = { "xi-api-key": key() };
  const [sub, list] = await Promise.all([
    fetch(`${API}/user/subscription`, { headers, signal: AbortSignal.timeout(20_000) })
      .then((r) => (r.ok ? (r.json() as Promise<{ voice_slots_used?: unknown; voice_limit?: unknown }>) : null))
      .catch(() => null),
    fetch(`${API}/voices`, { headers, signal: AbortSignal.timeout(20_000) }),
  ]);
  if (!list.ok) throw await refusal(list, "list your voices");
  const body = (await list.json().catch(() => null)) as { voices?: { voice_id?: unknown; name?: unknown; category?: unknown; created_at_unix?: unknown; labels?: Record<string, unknown> | null }[] } | null;
  const voices: SlotVoice[] = (body?.voices ?? [])
    .filter((v) => typeof v.voice_id === "string" && v.category !== "premade")
    .map((v) => ({
      id: v.voice_id as string,
      name: typeof v.name === "string" && v.name ? v.name : "Untitled voice",
      category: typeof v.category === "string" ? v.category : "",
      createdAt: typeof v.created_at_unix === "number" ? new Date(v.created_at_unix * 1000).toISOString() : null,
      madeByPortal:
        (typeof v.labels?.source === "string" && v.labels.source.startsWith("nexli-")) ||
        (typeof v.name === "string" && /\((Nexli avatar|Nexli voice notes)\)\s*$/i.test(v.name)),
    }))
    .sort((a, b) => (a.createdAt ?? "").localeCompare(b.createdAt ?? ""));
  const num = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? x : null);
  return { used: num(sub?.voice_slots_used) ?? voices.length, limit: num(sub?.voice_limit), voices };
}

/** Delete one voice from the ElevenLabs account (on Marcel's tap only). */
export async function deleteVoice(voiceId: string): Promise<void> {
  if (!/^[A-Za-z0-9]{10,40}$/.test(voiceId)) throw new VoiceNoteError("That isn't a voice ID.");
  const r = await fetch(`${API}/voices/${encodeURIComponent(voiceId)}`, { method: "DELETE", headers: { "xi-api-key": key() }, signal: AbortSignal.timeout(20_000) });
  if (!r.ok) throw await refusal(r, "delete that voice");
}
