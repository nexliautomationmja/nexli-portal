import type Anthropic from "@anthropic-ai/sdk";
import { askClaude } from "@/lib/creative-studio/script";
import { AUDIENCE } from "@/lib/creative-studio/offer-facts";
import { inkPages } from "@/lib/sales-calls/ink-png";
import { SECTIONS } from "@/lib/sales-calls/template";
import type { Analysis, AnalysisArea, ApplicationInfo, SectionNotes } from "@/lib/sales-calls/types";
import { isStatus, METHOD, PRINCIPLES } from "@/lib/sales-calls/methodology";
import { cleanFunnels, FUNNEL_RULES, FUNNELS } from "@/lib/sales-calls/funnels";

/**
 * The prospect's Bottleneck Analysis from Marcel's call notes (Dec 8 2026):
 * Claude reads his handwriting (and anything typed) section by section, with
 * what they put in their application, and writes the analysis to the
 * prospect, scored against Nexli's method (methodology.ts): each area's status,
 * what we heard, what it's costing them and the fix; the biggest bottlenecks;
 * where they want to be; and a plan of action, led by their real growth
 * numbers (methodology.ts PRINCIPLES). Marcel's pre-call notes feed the First
 * impression area. Since Dec 11 2026 it also recommends the funnel to run their
 * ads into, for their team (funnels.ts), one of them starred. Marcel edits it
 * before anything is sent.
 */

const methodText = METHOD.map((m, i) => `${i + 1}. ${m.name} (id "${m.id}"; from the notes under: ${m.from.map((id) => SECTIONS.find((x) => x.id === id)?.title ?? id).join(", ")}). What good looks like: ${m.good}`).join("\n");
const principleText = PRINCIPLES.map((p) => `- ${p}`).join("\n");
const funnelText = `${FUNNELS.map((f, i) => `${i + 1}. ${f.name} (id "${f.id}"): ${f.flow.join(" → ")}. What it takes: ${f.needs}`).join("\n")}

How to pick:
${FUNNEL_RULES.map((r) => `- ${r}`).join("\n")}`;
const FUNNEL_RULE = `- funnels: the funnel to run their ads into, for THEIR team: all ${FUNNELS.length}, with these ids. fit: "best" for exactly one (it's starred on the page), "test" for any worth testing too, "skip" for any that's not for now. why: 1–2 sentences to them about their team: who would be on camera, who would take the calls, how full the team is (e.g. "Your calendars are already full, and this one needs someone calling every lead within minutes."). A "skip" the notes give no reason for gets why "". When the notes don't say who's on camera or how busy the team is, star the call funnel and say it's the one that doesn't need anyone chasing leads. Never invent people or facts.`;

const SYSTEM = `You write a Bottleneck Analysis for Nexli, an agency that builds client-acquisition systems for CPA firms (${AUDIENCE.written}): the website, the funnel, ads, education, automations and the sales process behind them.

Marcel (Nexli's founder) looked at the firm before the call (his "Before the call · First impression" notes: their website, how they come across, forms, document delivery, how findable they are) and then ran a discovery call with the owner, taking notes on his iPad, mostly handwritten, under his question template. Read every note (the handwriting images and any typed text), then analyze the firm the way Nexli does: area by area, against what good looks like, with the real question underneath: is this firm doing the things that actually bring in and close planning clients? Write it TO THE PROSPECT ("you", "your firm"). It's theirs to keep whether or not they ever work with Nexli: a clear-cut plan of action to move their business forward.

How Nexli thinks about a firm (write from these; don't list them back):
${principleText}

Nexli's method, the areas and the standard for each:
${methodText}

The funnels a firm can run its ads into:
${funnelText}

Rules:
- lead: what the analysis leads with, the truth about their growth in their own numbers. title: one short line (under 12 words), e.g. that they don't count net new clients, or that flat revenue means they're losing ground. body: 2–4 sentences: net new clients year over year and the value of those clients, and what flat or down really means once rising costs are counted. If the notes have no growth numbers at all, say plainly that without counting net new clients they can't know whether they're growing. Never invent a figure.
- areas: exactly these ${METHOD.length}, in this order, with these ids. status: "in-place" when the notes show they do it well, "needs-work" when they do part of it or do it badly, "missing" when they don't do it at all, "not-discussed" when the notes don't cover it (then heard, impact, fix and brief are ""). brief: the area in ONE line the owner gets at a glance (at most 16 words): what's off and what it costs them, plain words, no jargon (it's what the short version of the page shows; the rest opens on a tap). heard: what we heard (for First impression: what we saw), in 1–3 sentences, specific to them. impact: what it's costing them, in 1–2 sentences, in their terms (time, revenue, the clients they attract, the goal). fix: what good looks like for their firm, in 1–3 sentences, concrete.
- bottlenecks: the 1–3 biggest constraints across the areas, biggest first, each a short title and why it's the one holding them back. The first is THE bottleneck.
- goal: their 6-month to 1-year picture in their own terms (one or two sentences); "" if the notes don't say.
- plan: 3–6 concrete steps in order, each a short imperative step and one or two sentences of detail, starting with the biggest bottleneck. Describe the fix, not Nexli. When their existing clients haven't been offered planning, one step activates the book of business.
${FUNNEL_RULE}
- Only what's in the notes and their application. Never invent numbers, results, clients, quotes or facts. If a figure isn't in the notes, don't state one. Handwriting is shorthand: read it generously but never guess beyond it. Put exactly what you read, section by section, in "read" (plain text; "[unclear]" for a word you can't make out). "read" is for Marcel only.
- The pre-call notes are Marcel's private first impressions: turn them into fair, professional observations about the firm's website and online presence. Never quote them, never insult the firm, and never say "cookie-cutter".
- Never name real people, other firms or TV shows. No pricing for Nexli, investment, offers, packages, guarantees or pressure; no promises about results. It's their analysis, not a pitch.
- Warm, direct and specific, like a sharp advisor's written follow-up. Plain English a busy owner reads in one pass. Write CPA, never C-P-A.
- headline: "Bottleneck Analysis" plus the firm's name if known. intro: 2–3 sentences thanking them for the call and saying what this is. closing: 2–3 sentences on next steps, no pressure. Under the closing, the document shows (on its own, not written by you) what working with Nexli includes, its pricing and a link to book a follow-up call to go over the engagement; the closing may point to that in one plain sentence, but never sells, prices or describes it.`;

const STR = { type: "string" } as const;
const obj = (props: Record<string, unknown>) => ({ type: "object", additionalProperties: false, required: Object.keys(props), properties: props });
const FUNNELS_SCHEMA = {
  type: "array",
  items: obj({ id: { type: "string", enum: FUNNELS.map((f) => f.id) }, fit: { type: "string", enum: ["best", "test", "skip"] }, why: STR }),
};
const SCHEMA = obj({
  headline: STR,
  intro: STR,
  lead: obj({ title: STR, body: STR }),
  areas: {
    type: "array",
    items: obj({
      id: { type: "string", enum: METHOD.map((m) => m.id) },
      status: { type: "string", enum: ["in-place", "needs-work", "missing", "not-discussed"] },
      brief: STR,
      heard: STR,
      impact: STR,
      fix: STR,
    }),
  },
  bottlenecks: { type: "array", items: obj({ title: STR, why: STR }) },
  goal: STR,
  plan: { type: "array", items: obj({ step: STR, detail: STR }) },
  funnels: FUNNELS_SCHEMA,
  closing: STR,
  read: { type: "array", items: obj({ section: STR, text: STR }) },
});

const line = (label: string, v: string | null) => (v?.trim() ? `${label}: ${v.trim()}` : "");

interface CallInput {
  name: string;
  firm: string | null;
  application: ApplicationInfo | null;
  notes: Record<string, SectionNotes>;
}

/** Their application and every section's notes (typing and handwriting pages), for Claude. */
async function callContent(input: CallInput): Promise<Anthropic.ContentBlockParam[]> {
  const content: Anthropic.ContentBlockParam[] = [];
  const a = input.application;
  content.push({
    type: "text",
    text: [
      `Prospect: ${input.name}${input.firm ? `, ${input.firm}` : ""}`,
      a
        ? [
            "From their application:",
            line("Firm type", a.firmType),
            line("Website", a.website),
            line("Annual revenue", a.annualRevenue),
            line("Goal", a.goal),
            line("How long the problem has gone on", a.problemDuration),
            line("Budget range", a.budgetRange),
            line("Timeline", a.timeline),
            line("Tax savings", a.taxSavings),
          ]
            .filter(Boolean)
            .join("\n")
        : "No application on file.",
    ].join("\n\n"),
  });
  let any = false;
  for (const s of SECTIONS) {
    const n = input.notes[s.id];
    const pages = n ? await inkPages(n.ink) : [];
    const typed = n?.text.trim() ?? "";
    if (!pages.length && !typed) continue;
    any = true;
    content.push({
      type: "text",
      text: `## ${s.precall ? `${s.part}: ${s.title} (Marcel's own look at the firm before the call, not something they said)` : s.title}\n${s.precall ? "What he looked at" : "Questions asked"}: ${s.questions.length ? s.questions.join(" / ") : (s.script ?? "")}${typed ? `\nTyped notes:\n${typed}` : ""}${pages.length ? `\nHandwritten notes (${pages.length} image${pages.length > 1 ? "s" : ""}) follow.` : ""}`,
    });
    for (const png of pages) content.push({ type: "image", source: { type: "base64", media_type: "image/png", data: png.toString("base64") } });
  }
  if (!any) throw new Error("There are no notes yet: write or type in at least one section first.");
  return content;
}

export async function draftAnalysis(input: CallInput): Promise<Analysis> {
  const content = await callContent(input);
  content.push({ type: "text", text: "Write the Bottleneck Analysis." });

  const raw = (await askClaude({
    system: SYSTEM,
    content,
    schema: SCHEMA,
    maxTokens: 16_000,
    effort: "medium",
    refusal: "Claude couldn't write this analysis. Try again, or adjust the notes.",
    tooLong: "The analysis came back cut off. Try again.",
    unreadable: "Claude's answer couldn't be read. Try again.",
  })) as Omit<Analysis, "draftedAt" | "areas" | "funnels"> & { areas?: { id: string; status: string; brief?: string; heard: string; impact: string; fix: string }[]; funnels?: unknown };
  const clip = (s: unknown, n: number) => (typeof s === "string" ? s.trim().slice(0, n) : "");
  const areas: AnalysisArea[] = METHOD.map((m) => {
    const got = (raw.areas ?? []).find((x) => x.id === m.id);
    const status = got && isStatus(got.status) ? got.status : "not-discussed";
    const empty = status === "not-discussed";
    return { id: m.id, name: m.name, status, brief: empty ? "" : clip(got?.brief, 200), heard: empty ? "" : clip(got?.heard, 1200), impact: empty ? "" : clip(got?.impact, 1000), fix: empty ? "" : clip(got?.fix, 1200) };
  });
  return {
    headline: clip(raw.headline, 120) || `Bottleneck Analysis${input.firm ? ` · ${input.firm}` : ""}`,
    intro: clip(raw.intro, 1200),
    lead: { title: clip(raw.lead?.title, 140), body: clip(raw.lead?.body, 1400) },
    areas,
    bottlenecks: (raw.bottlenecks ?? []).slice(0, 3).map((b) => ({ title: clip(b.title, 100), why: clip(b.why, 1200) })).filter((b) => b.title),
    goal: clip(raw.goal, 800),
    plan: (raw.plan ?? []).slice(0, 8).map((p) => ({ step: clip(p.step, 120), detail: clip(p.detail, 1200) })).filter((p) => p.step),
    closing: clip(raw.closing, 1200),
    read: (raw.read ?? []).slice(0, 12).map((r) => ({ section: clip(r.section, 80), text: clip(r.text, 6000) })),
    draftedAt: new Date().toISOString(),
    funnels: cleanFunnels(raw.funnels) ?? cleanFunnels([{ id: "call", fit: "best", why: "" }]),
  };
}

/** An analysis edited on the page, checked (the "read" stays Claude's). */
export function cleanAnalysis(raw: unknown, before: Analysis): Analysis {
  const a = (raw ?? {}) as Partial<Analysis>;
  const clip = (s: unknown, n: number) => (typeof s === "string" ? s.slice(0, n) : "");
  return {
    headline: clip(a.headline, 160),
    intro: clip(a.intro, 3000),
    lead: a.lead && typeof a.lead === "object" ? { title: clip(a.lead.title, 200), body: clip(a.lead.body, 3000) } : before.lead,
    areas: METHOD.map((m) => {
      const got = (Array.isArray(a.areas) ? a.areas : []).find((x) => x?.id === m.id) ?? before.areas?.find((x) => x.id === m.id);
      return {
        id: m.id,
        name: m.name,
        status: got && isStatus(got.status) ? got.status : "not-discussed",
        heard: clip(got?.heard, 3000),
        impact: clip(got?.impact, 3000),
        fix: clip(got?.fix, 3000),
        ...(typeof got?.brief === "string" ? { brief: clip(got.brief, 300) } : {}),
      };
    }),
    bottlenecks: (Array.isArray(a.bottlenecks) ? a.bottlenecks : []).slice(0, 10).map((b) => ({ title: clip(b?.title, 160), why: clip(b?.why, 3000) })),
    goal: clip(a.goal, 2000),
    plan: (Array.isArray(a.plan) ? a.plan : []).slice(0, 12).map((p) => ({ step: clip(p?.step, 160), detail: clip(p?.detail, 3000) })),
    closing: clip(a.closing, 3000),
    read: before.read,
    draftedAt: before.draftedAt,
    offer: typeof a.offer === "boolean" ? a.offer : before.offer,
    // Taken off on the page = null; not sent at all = what it was.
    funnels: a.funnels === null ? null : a.funnels === undefined ? before.funnels : (cleanFunnels(a.funnels, 1500) ?? before.funnels),
  };
}

const FUNNEL_SYSTEM = `You pick the funnel a CPA firm (${AUDIENCE.written}) should run its ads into, for Nexli's Bottleneck Analysis of the firm. Marcel (Nexli's founder) ran a discovery call with the owner and took notes on his iPad, mostly handwritten; the analysis below was already written from them. Read the notes (the handwriting images and any typed text) for who's on camera, who would take the calls and how full the team is, and write TO THE PROSPECT ("you", "your team").

${funnelText}

Rules:
${FUNNEL_RULE}
- Only what's in the notes and their application. Never name real people, other firms or TV shows. No pricing, pitch or promises. Plain English, warm and direct. Write CPA, never C-P-A.`;

/**
 * Only the funnel recommendation, for an analysis written before it existed
 * (Dec 11 2026) or to pick again: the same notes, plus what the analysis says,
 * so the rest of Marcel's edits stay as they are.
 */
export async function draftFunnels(input: CallInput, analysis: Analysis): Promise<NonNullable<Analysis["funnels"]>> {
  const content = await callContent(input);
  const areas = (analysis.areas ?? []).filter((x) => x.status !== "not-discussed").map((x) => `${x.name} (${x.status}): ${x.heard}`);
  content.push({
    type: "text",
    text: [areas.length ? `The analysis, area by area:\n${areas.join("\n")}` : "", analysis.bottlenecks.length ? `Their bottlenecks: ${analysis.bottlenecks.map((b) => b.title).join("; ")}` : "", "Pick their funnel."]
      .filter(Boolean)
      .join("\n\n"),
  });
  const raw = (await askClaude({
    system: FUNNEL_SYSTEM,
    content,
    schema: obj({ funnels: FUNNELS_SCHEMA }),
    maxTokens: 4_000,
    effort: "medium",
    refusal: "Claude couldn't pick a funnel. Try again.",
    tooLong: "The funnel pick came back cut off. Try again.",
    unreadable: "Claude's answer couldn't be read. Try again.",
  })) as { funnels?: unknown };
  return cleanFunnels(raw.funnels) ?? cleanFunnels([{ id: "call", fit: "best", why: "" }])!;
}
