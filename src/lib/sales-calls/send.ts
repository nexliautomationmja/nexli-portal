import { EMAIL_COLORS as C, emailButton, emailWrapper, escapeHtml, sendEmail } from "@/lib/email";
import { sendSmsToContact } from "@/lib/ghl-client";
import type { Analysis } from "@/lib/sales-calls/types";

/**
 * Sending a prospect their call notes (Dec 8 2026): an email in the portal's
 * one email look with a button to their document (and, when Marcel had Claude
 * write one, their Bottleneck Analysis in the email), or a text through GHL
 * with the link. Only ever on Marcel's tap (Send).
 */

const firstName = (name: string) => name.trim().split(/\s+/)[0] || "there";
const p = (html: string, extra = "") => `<p style="margin:0 0 12px;color:${C.body};font-size:14px;line-height:1.65;${extra}">${html}</p>`;
const label = (text: string) => `<p style="margin:0 0 10px;color:${C.label};font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:1px;">${text}</p>`;
const box = (inner: string) => `<div style="margin:18px 0;padding:16px;background-color:${C.box};border:1px solid ${C.border};border-radius:12px;">${inner}</div>`;
const lines = (s: string) => escapeHtml(s).replace(/\n+/g, "<br/>");

/** Just the notes: a short email and the button to their document. */
export function notesEmail(name: string, firm: string | null, url: string): { subject: string; html: string } {
  const html = emailWrapper(
    `
    <h1 style="margin:0 0 10px;color:${C.ink};font-size:22px;font-weight:800;">Your notes from our call</h1>
    ${p(`Hi ${escapeHtml(firstName(name))},`)}
    ${p("Thank you for the time today. Here are the notes from our Bottleneck Analysis call, as I wrote them. They&rsquo;re yours to keep.")}
    <div style="text-align:center;margin:26px 0;">${emailButton(url, "Open your call notes")}</div>
    ${p(`Marcel<br/><span style="color:${C.fine};font-size:12px;">Nexli</span>`, "margin-top:18px;")}
  `,
    undefined,
    { signIn: false }
  );
  return { subject: `Your call notes${firm ? ` · ${firm}` : ""}`, html };
}

export function analysisEmail(a: Analysis, name: string, url: string): { subject: string; html: string } {
  const bottlenecks = a.bottlenecks.length
    ? box(
        label("Your biggest bottlenecks") +
          a.bottlenecks
            .map((b, i) => `<p style="margin:0 0 10px;color:${C.body};font-size:13px;line-height:1.6;"><strong style="color:${C.ink};">${i + 1}. ${escapeHtml(b.title)}</strong>${b.why ? `<br/>${lines(b.why)}` : ""}</p>`)
            .join("")
      )
    : "";
  const plan = a.plan.length
    ? box(
        label("Your plan of action") +
          a.plan
            .map((s, i) => `<p style="margin:0 0 10px;color:${C.body};font-size:13px;line-height:1.6;"><strong style="color:${C.ink};">Step ${i + 1} &middot; ${escapeHtml(s.step)}</strong>${s.detail ? `<br/>${lines(s.detail)}` : ""}</p>`)
            .join("")
      )
    : "";
  const goal = a.goal.trim() ? box(label("Where you want to be") + p(lines(a.goal), "margin:0;")) : "";
  const html = emailWrapper(`
    <h1 style="margin:0 0 10px;color:${C.ink};font-size:22px;font-weight:800;">${escapeHtml(a.headline)}</h1>
    ${p(`Hi ${escapeHtml(firstName(name))},`)}
    ${a.intro.trim() ? p(lines(a.intro)) : ""}
    ${goal}
    ${bottlenecks}
    ${plan}
    <div style="text-align:center;margin:26px 0;">${emailButton(url, "Open your notes and plan of action")}</div>
    ${a.closing.trim() ? p(lines(a.closing)) : ""}
    ${p(`Marcel<br/><span style="color:${C.fine};font-size:12px;">Nexli</span>`, "margin-top:18px;")}
  `,
    undefined,
    { signIn: false }
  );
  return { subject: a.headline.trim() || "Your Bottleneck Analysis", html };
}

export function analysisText(name: string, url: string, withPlan: boolean): string {
  return `Hi ${firstName(name)}, it's Marcel from Nexli. Thanks for the call today. Here are your notes${withPlan ? " and your plan of action" : ""} from our Bottleneck Analysis: ${url}`;
}

/** The notes email, or the analysis email when Marcel had Claude write one. */
export async function sendAnalysisEmail(to: string, a: Analysis | null, name: string, firm: string | null, url: string) {
  const { subject, html } = a ? analysisEmail(a, name, url) : notesEmail(name, firm, url);
  await sendEmail({ to, subject, html, fromName: "Marcel at Nexli", replyTo: "mail@nexli.net" });
}

/** A text to the prospect's GHL contact (on Marcel's tap only). */
export async function sendAnalysisText(contactId: string, message: string) {
  await sendSmsToContact(contactId, message);
}
