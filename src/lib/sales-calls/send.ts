import { EMAIL_COLORS as C, emailButton, emailWrapper, escapeHtml, sendEmail } from "@/lib/email";
import { sendSmsToContact } from "@/lib/ghl-client";
import { minutesLabel, type Analysis } from "@/lib/sales-calls/types";
import { STATUS_LABEL, type AreaStatus } from "@/lib/sales-calls/methodology";
import { FOLLOW_UP_CALL_URL, OFFER_PHONE } from "@/lib/sales-calls/offer";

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

const STATUS_COLOR: Record<AreaStatus, string> = { "in-place": "#34D399", "needs-work": "#F59E0B", missing: "#F43F5E", "not-discussed": "#94A3B8" };

/**
 * With their Bottleneck Analysis: the scorecard, THE bottleneck and the plan
 * in the email, the full document a tap away. With Daniela's voice note
 * (voiceSeconds), a box near the top offers her version too.
 */
export function analysisEmail(a: Analysis, name: string, url: string, voiceSeconds: number | null = null): { subject: string; html: string } {
  const areas = a.areas ?? [];
  const scorecard = areas.length
    ? box(
        label("Where your firm stands") +
          areas
            .map(
              (x) =>
                `<p style="margin:0 0 8px;color:${C.body};font-size:13px;line-height:1.5;"><strong style="color:${C.ink};">${escapeHtml(x.name)}</strong> &middot; <span style="color:${STATUS_COLOR[x.status]};font-weight:700;">${STATUS_LABEL[x.status]}</span></p>`
            )
            .join("")
      )
    : "";
  const [top] = a.bottlenecks;
  const bottleneck = top ? box(label("Your #1 bottleneck") + `<p style="margin:0;color:${C.body};font-size:13px;line-height:1.6;"><strong style="color:${C.ink};">${escapeHtml(top.title)}</strong>${top.why ? `<br/>${lines(top.why)}` : ""}</p>`) : "";
  const plan = a.plan.length
    ? box(
        label("Your plan of action") +
          a.plan
            .map((s, i) => `<p style="margin:0 0 10px;color:${C.body};font-size:13px;line-height:1.6;"><strong style="color:${C.ink};">Step ${i + 1} &middot; ${escapeHtml(s.step)}</strong>${s.detail ? `<br/>${lines(s.detail)}` : ""}</p>`)
            .join("")
      )
    : "";
  const goal = a.goal.trim() ? box(label("Where you want to be") + p(lines(a.goal), "margin:0;")) : "";
  // What it leads with: their real growth numbers (methodology.ts PRINCIPLES).
  const lead = a.lead?.title.trim()
    ? box(label("The real numbers") + `<p style="margin:0;color:${C.body};font-size:13px;line-height:1.6;"><strong style="color:${C.ink};font-size:15px;">${escapeHtml(a.lead.title)}</strong>${a.lead.body.trim() ? `<br/>${lines(a.lead.body)}` : ""}</p>`)
    : "";
  const listen = voiceSeconds
    ? box(
        label("Prefer to listen?") +
          p(`Daniela, Nexli&rsquo;s AI avatar, walks you through your whole analysis in a ${minutesLabel(voiceSeconds)} voice note: your score, your #1 bottleneck and the plan.`) +
          `<div style="margin-top:4px;">${emailButton(`${url}?view=listen`, "Listen to Daniela&rsquo;s breakdown", undefined, "sm")}</div>`
      )
    : "";
  const readUrl = voiceSeconds ? `${url}?view=read` : url;
  const html = emailWrapper(
    `
    <h1 style="margin:0 0 10px;color:${C.ink};font-size:22px;font-weight:800;">${escapeHtml(a.headline)}</h1>
    ${p(`Hi ${escapeHtml(firstName(name))},`)}
    ${a.intro.trim() ? p(lines(a.intro)) : ""}
    ${listen}
    ${lead}
    ${goal}
    ${scorecard}
    ${bottleneck}
    ${plan}
    <div style="text-align:center;margin:26px 0 12px;">${emailButton(readUrl, voiceSeconds ? "Read your Bottleneck Analysis" : "Open your Bottleneck Analysis")}</div>
    <p style="margin:0 0 22px;text-align:center;font-size:13px;"><a href="${url}/notes" class="nxl-link" style="color:${C.link};text-decoration:underline;">Your call notes, as I wrote them</a></p>
    ${a.closing.trim() ? p(lines(a.closing)) : ""}
    ${
      a.offer !== false
        ? p(
            `Want to go over what working together looks like? <a href="${FOLLOW_UP_CALL_URL}" class="nxl-link" style="color:${C.link};text-decoration:underline;">Book a follow-up call</a> or call me at <a href="tel:${OFFER_PHONE.tel}" class="nxl-link" style="color:${C.link};text-decoration:underline;">${OFFER_PHONE.display}</a>.`
          )
        : ""
    }
    ${p(`Marcel<br/><span style="color:${C.fine};font-size:12px;">Nexli</span>`, "margin-top:18px;")}
  `,
    undefined,
    { signIn: false }
  );
  return { subject: a.headline.trim() || "Your Bottleneck Analysis", html };
}

export function analysisText(name: string, url: string, withPlan: boolean, voiceSeconds: number | null = null): string {
  if (withPlan && voiceSeconds) {
    return `Hi ${firstName(name)}, it's Marcel from Nexli. Thanks for the call today. Here's your Bottleneck Analysis, with a ${minutesLabel(voiceSeconds)} voice note from Daniela, our AI avatar, walking you through it: ${url}`;
  }
  return `Hi ${firstName(name)}, it's Marcel from Nexli. Thanks for the call today. Here are your notes${withPlan ? " and your plan of action" : ""} from our Bottleneck Analysis: ${url}`;
}

/** The notes email, or the analysis email when Marcel had Claude write one. */
export async function sendAnalysisEmail(to: string, a: Analysis | null, name: string, firm: string | null, url: string, voiceSeconds: number | null = null) {
  const { subject, html } = a ? analysisEmail(a, name, url, voiceSeconds) : notesEmail(name, firm, url);
  await sendEmail({ to, subject, html, fromName: "Marcel at Nexli", replyTo: "mail@nexli.net" });
}

/** A text to the prospect's GHL contact (on Marcel's tap only). */
export async function sendAnalysisText(contactId: string, message: string) {
  await sendSmsToContact(contactId, message);
}
