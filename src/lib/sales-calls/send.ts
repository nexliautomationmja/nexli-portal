import { EMAIL_COLORS as C, emailButton, emailWrapper, escapeHtml, sendEmail } from "@/lib/email";
import { sendSmsToContact } from "@/lib/ghl-client";
import { minutesLabel, type Analysis } from "@/lib/sales-calls/types";

/**
 * Sending a prospect their call notes (Dec 8 2026): an email in the portal's
 * one email look with a button to their document (their Bottleneck Analysis
 * when Marcel had Claude write one), or a text through GHL with the link. Only
 * ever on Marcel's tap (Send).
 */

const firstName = (name: string) => name.trim().split(/\s+/)[0] || "there";
const p = (html: string, extra = "") => `<p style="margin:0 0 12px;color:${C.body};font-size:14px;line-height:1.65;${extra}">${html}</p>`;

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

/**
 * With their Bottleneck Analysis (Dec 10 2026, Marcel: "just be simple and
 * plain: Here is your bottleneck analysis breakdown. Click here to look at
 * it"), plus what's in it (Marcel: "exactly what you need to fix and what is
 * working currently, and then we give you the plan of action to implement
 * it"), and the button. Their page opens on Daniela's voice note when
 * there is one, with the written breakdown a tap away.
 */
export function analysisEmail(name: string, url: string): { subject: string; html: string } {
  const html = emailWrapper(
    `
    ${p(`Hi ${escapeHtml(firstName(name))},`)}
    ${p("Here is your Bottleneck Analysis breakdown.")}
    ${p("It&rsquo;s broken down into exactly what you need to fix and what&rsquo;s working right now, and then we give you the plan of action to implement it.")}
    <div style="text-align:center;margin:26px 0;">${emailButton(url, "Click here to look at it")}</div>
    ${p(`Marcel<br/><span style="color:${C.fine};font-size:12px;">Nexli</span>`, "margin-top:18px;")}
  `,
    undefined,
    { signIn: false }
  );
  return { subject: "Your Bottleneck Analysis breakdown", html };
}

export function analysisText(name: string, url: string, withPlan: boolean, voiceSeconds: number | null = null): string {
  if (withPlan && voiceSeconds) {
    return `Hi ${firstName(name)}, it's Marcel from Nexli. Thanks for the call today. Here's your Bottleneck Analysis, with a ${minutesLabel(voiceSeconds)} voice note from Daniela, our AI avatar, walking you through it: ${url}`;
  }
  return `Hi ${firstName(name)}, it's Marcel from Nexli. Thanks for the call today. Here are your notes${withPlan ? " and your plan of action" : ""} from our Bottleneck Analysis: ${url}`;
}

/** The notes email, or the analysis email when Marcel had Claude write one. */
export async function sendAnalysisEmail(to: string, a: Analysis | null, name: string, firm: string | null, url: string) {
  const { subject, html } = a ? analysisEmail(name, url) : notesEmail(name, firm, url);
  await sendEmail({ to, subject, html, fromName: "Marcel at Nexli", replyTo: "mail@nexli.net" });
}

/** A text to the prospect's GHL contact (on Marcel's tap only). */
export async function sendAnalysisText(contactId: string, message: string) {
  await sendSmsToContact(contactId, message);
}
