import type Anthropic from "@anthropic-ai/sdk";
import { askClaude } from "@/lib/creative-studio/script";
import { AUDIENCE } from "@/lib/creative-studio/offer-facts";
import { inkPages } from "@/lib/sales-calls/ink-png";
import { SECTIONS } from "@/lib/sales-calls/template";
import type { Analysis, ApplicationInfo, SectionNotes } from "@/lib/sales-calls/types";

/**
 * The prospect's Bottleneck Analysis from Marcel's call notes (Dec 8 2026):
 * Claude reads his handwriting (and anything typed) section by section, with
 * what they put in their application, and writes the analysis to the
 * prospect: what we heard, the bottlenecks, where they want to be, and a plan
 * of action. Marcel edits it before anything is sent.
 */

const SYSTEM = `You write a Bottleneck Analysis for Nexli, an agency that builds client-acquisition systems for CPA firms (${AUDIENCE.written}): website, funnel, automations, education, ads.

Marcel (Nexli's founder) just ran a discovery call with a CPA firm owner and took notes on his iPad, mostly handwritten, under his question template. Read every note (the handwriting images and any typed text) and write the analysis TO THE PROSPECT ("you", "your firm"), so they leave the call with notes worth keeping and a clear plan, whether or not they ever work with Nexli.

Rules:
- Only what's in the notes and their application. Never invent numbers, results, clients, quotes or facts. If a figure isn't in the notes, don't state one.
- Handwriting is shorthand: read it generously but never guess beyond it. Put exactly what you read, section by section, in "read" (plain text; "[unclear]" for a word you can't make out). "read" is for Marcel only.
- No pricing, investment, offers, packages, guarantees or pressure. No "we" promises about results. It is their analysis, not a pitch.
- Warm, direct, specific, like a sharp advisor's written follow-up. Short paragraphs. Write CPA, never C-P-A.
- findings: one per area discussed (how they get business, revenue and growth, capacity, services and focus, as covered), each a short title and 2–4 sentences of what we heard.
- bottlenecks: the 2–4 biggest things holding the firm back, each with why it matters for them.
- goal: their 6-month to 1-year picture in their own terms (one or two sentences); "" if the notes don't say.
- plan: 3–6 concrete steps in order, each a short imperative step and one or two sentences of detail. Steps they can act on; where Nexli's kind of system is the fix, describe the fix, not Nexli.
- headline: "Bottleneck Analysis" plus the firm's name if known. intro: 2–3 sentences thanking them for the call and saying what this is. closing: 2–3 sentences on next steps, no pressure.`;

const STR = { type: "string" } as const;
const obj = (props: Record<string, unknown>) => ({ type: "object", additionalProperties: false, required: Object.keys(props), properties: props });
const SCHEMA = obj({
  headline: STR,
  intro: STR,
  findings: { type: "array", items: obj({ title: STR, summary: STR }) },
  bottlenecks: { type: "array", items: obj({ title: STR, why: STR }) },
  goal: STR,
  plan: { type: "array", items: obj({ step: STR, detail: STR }) },
  closing: STR,
  read: { type: "array", items: obj({ section: STR, text: STR }) },
});

const line = (label: string, v: string | null) => (v?.trim() ? `${label}: ${v.trim()}` : "");

export async function draftAnalysis(input: {
  name: string;
  firm: string | null;
  application: ApplicationInfo | null;
  notes: Record<string, SectionNotes>;
}): Promise<Analysis> {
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
      text: `## ${s.title}\nQuestions asked: ${s.questions.length ? s.questions.join(" / ") : (s.script ?? "")}${typed ? `\nTyped notes:\n${typed}` : ""}${pages.length ? `\nHandwritten notes (${pages.length} image${pages.length > 1 ? "s" : ""}) follow.` : ""}`,
    });
    for (const png of pages) content.push({ type: "image", source: { type: "base64", media_type: "image/png", data: png.toString("base64") } });
  }
  if (!any) throw new Error("There are no notes yet: write or type in at least one section first.");
  content.push({ type: "text", text: "Write the Bottleneck Analysis." });

  const raw = (await askClaude({
    system: SYSTEM,
    content,
    schema: SCHEMA,
    maxTokens: 12_000,
    effort: "medium",
    refusal: "Claude couldn't write this analysis. Try again, or adjust the notes.",
    tooLong: "The analysis came back cut off. Try again.",
    unreadable: "Claude's answer couldn't be read. Try again.",
  })) as Omit<Analysis, "draftedAt">;
  const clip = (s: unknown, n: number) => (typeof s === "string" ? s.trim().slice(0, n) : "");
  return {
    headline: clip(raw.headline, 120) || `Bottleneck Analysis${input.firm ? ` · ${input.firm}` : ""}`,
    intro: clip(raw.intro, 1200),
    findings: (raw.findings ?? []).slice(0, 8).map((f) => ({ title: clip(f.title, 80), summary: clip(f.summary, 1500) })).filter((f) => f.title || f.summary),
    bottlenecks: (raw.bottlenecks ?? []).slice(0, 6).map((b) => ({ title: clip(b.title, 100), why: clip(b.why, 1200) })).filter((b) => b.title),
    goal: clip(raw.goal, 800),
    plan: (raw.plan ?? []).slice(0, 8).map((p) => ({ step: clip(p.step, 120), detail: clip(p.detail, 1200) })).filter((p) => p.step),
    closing: clip(raw.closing, 1200),
    read: (raw.read ?? []).slice(0, 12).map((r) => ({ section: clip(r.section, 80), text: clip(r.text, 6000) })),
    draftedAt: new Date().toISOString(),
  };
}

/** An analysis edited on the page, checked (the "read" stays Claude's). */
export function cleanAnalysis(raw: unknown, before: Analysis): Analysis {
  const a = (raw ?? {}) as Partial<Analysis>;
  const clip = (s: unknown, n: number) => (typeof s === "string" ? s.slice(0, n) : "");
  return {
    headline: clip(a.headline, 160),
    intro: clip(a.intro, 3000),
    findings: (Array.isArray(a.findings) ? a.findings : []).slice(0, 12).map((f) => ({ title: clip(f?.title, 120), summary: clip(f?.summary, 3000) })),
    bottlenecks: (Array.isArray(a.bottlenecks) ? a.bottlenecks : []).slice(0, 10).map((b) => ({ title: clip(b?.title, 160), why: clip(b?.why, 3000) })),
    goal: clip(a.goal, 2000),
    plan: (Array.isArray(a.plan) ? a.plan : []).slice(0, 12).map((p) => ({ step: clip(p?.step, 160), detail: clip(p?.detail, 3000) })),
    closing: clip(a.closing, 3000),
    read: before.read,
    draftedAt: before.draftedAt,
  };
}
