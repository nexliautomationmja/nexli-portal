/**
 * Firm Foundation emails. These are sent BY NEXLI to the firm owner (not by
 * the firm to its clients), so they use the default Nexli wrapper with no
 * per-firm branding.
 */

import { emailWrapper, emailButton, emailEmoji, EMAIL_COLORS as C } from "@/lib/email";
import { SURVEY_QUESTIONS, SURVEY_QUESTION_COUNT, SURVEY_ESTIMATED_SECONDS } from "@/lib/survey-questions";
import { getPortalUrl } from "@/lib/foundation-config";

/** A quieter button (gray tile), for second actions. Neutral, so it needs no Gmail layers. */
const secondaryButtonStyle = `display:inline-block;background-color:${C.tile};color:${C.ink};text-decoration:none;padding:12px 28px;border:1px solid ${C.tileBorder};border-radius:12px;font-size:13px;font-weight:700;`;

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export const FOUNDATION_SENDER_NAME = "Nexli";

// ── Welcome email (set password + what happens next) ─────

export function buildWelcomeEmail(params: {
  firstName?: string | null;
  firmName: string;
  setupUrl: string;
  agreementUrl?: string | null;
  dashboardUrl: string;
  liveInDays: number;
  /** The latest it goes live (Dec 11 2026: 7 days, 14 at the latest). */
  liveLatestDays?: number;
  setupExpiresAt?: Date | null;
  /** Product name in the heading; defaults to "Firm Foundation". */
  productName?: string;
  /**
   * Nexli client portal (magic-link login) where the firm owner is Nexli's
   * client. Defaults to `${getPortalUrl()}/portal`.
   */
  portalUrl?: string;
}): { subject: string; html: string } {
  const {
    firstName,
    firmName,
    setupUrl,
    agreementUrl,
    dashboardUrl,
    liveInDays,
    liveLatestDays,
    setupExpiresAt,
    productName = "Firm Foundation",
    portalUrl = `${getPortalUrl()}/portal`,
  } = params;
  const product = escapeHtml(productName);

  const greeting = firstName ? `Hi ${escapeHtml(firstName)}` : "Hi there";
  const firm = escapeHtml(firmName);
  const expiryNote = setupExpiresAt
    ? `This link expires ${setupExpiresAt.toLocaleDateString("en-US", {
        month: "long",
        day: "numeric",
        year: "numeric",
      })}.`
    : "";

  const agreementBlock = agreementUrl
    ? `
    <div style="margin:20px 0;padding:16px;background-color:${C.box};border:1px solid ${C.border};border-radius:12px;">
      <p style="margin:0 0 8px;color:${C.label};font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:1px;">Service Agreement</p>
      <p style="margin:0 0 14px;color:${C.body};font-size:13px;line-height:1.6;">
        We&rsquo;ve also sent your Firm Foundation Service Agreement for e-signature. It takes about two minutes and we can&rsquo;t begin your build until it&rsquo;s signed.
      </p>
      <div style="text-align:center;">
        <a href="${agreementUrl}" style="${secondaryButtonStyle}">Review &amp; Sign Agreement</a>
      </div>
    </div>`
    : "";

  const html = emailWrapper(`
    <h1 style="margin:0 0 8px;color:${C.ink};font-size:22px;font-weight:800;">Welcome to ${product}</h1>
    <p style="margin:0 0 24px;color:${C.body};font-size:14px;">
      ${greeting}, your subscription for <strong style="color:${C.ink};">${firm}</strong> is active. Let&rsquo;s get your portal set up.
    </p>
    <div style="margin:20px 0;padding:16px;background-color:${C.box};border:1px solid ${C.border};border-radius:12px;">
      <p style="margin:0 0 12px;color:${C.label};font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:1px;">What happens next</p>
      <p style="margin:4px 0;color:${C.body};font-size:13px;">&#x2022; <strong style="color:${C.ink};">Set your password</strong> using the button below.</p>
      <p style="margin:4px 0;color:${C.body};font-size:13px;">&#x2022; <strong style="color:${C.ink};">Sign your service agreement</strong> (sent in a separate email).</p>
      <p style="margin:4px 0;color:${C.body};font-size:13px;">&#x2022; <strong style="color:${C.ink};">Upload your logo and content</strong> in the dashboard so we can start your build.</p>
      <p style="margin:4px 0;color:${C.body};font-size:13px;">&#x2022; <strong style="color:${C.ink};">Go live within ${liveInDays} days</strong> of us receiving your assets${liveLatestDays ? ` (${liveLatestDays} at the latest)` : ""}.</p>
    </div>
    <div style="text-align:center;margin:28px 0;">
      ${emailButton(setupUrl, "Set Your Password")}
    </div>
    ${agreementBlock}
    <div style="margin:24px 0 20px;">
      <p style="margin:0 0 6px;color:${C.ink};font-size:15px;font-weight:800;">Your two logins</p>
      <p style="margin:0 0 14px;color:${C.body};font-size:13px;line-height:1.6;">
        You&rsquo;ll use two separate sign-ins with Nexli. Keep this email handy.
      </p>
      <div style="margin:0 0 12px;padding:16px;background-color:${C.box};border:1px solid ${C.border};border-radius:12px;">
        <p style="margin:0 0 6px;color:${C.label};font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:1px;">1 &middot; Your firm dashboard</p>
        <p style="margin:0 0 10px;color:${C.body};font-size:13px;line-height:1.6;">
          Set your password with the button above, then sign in any time at
          <a href="${dashboardUrl}" class="nxl-link gb-mono" style="color:${C.link};text-decoration:underline;">${escapeHtml(dashboardUrl)}</a>.
          This is where you run <strong style="color:${C.ink};">${firm}</strong>:
        </p>
        <p style="margin:4px 0;color:${C.body};font-size:13px;">&#x2022; Your branded client portal</p>
        <p style="margin:4px 0;color:${C.body};font-size:13px;">&#x2022; Engagement letters and e-signatures</p>
        <p style="margin:4px 0;color:${C.body};font-size:13px;">&#x2022; Invoices and payments</p>
        <p style="margin:4px 0;color:${C.body};font-size:13px;">&#x2022; Document collection</p>
      </div>
      <div style="padding:16px;background-color:${C.box};border:1px solid ${C.border};border-radius:12px;">
        <p style="margin:0 0 6px;color:${C.label};font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:1px;">2 &middot; Your Nexli client portal</p>
        <p style="margin:0 0 10px;color:${C.body};font-size:13px;line-height:1.6;">
          Go to <a href="${portalUrl}" class="nxl-link gb-mono" style="color:${C.link};text-decoration:underline;">${escapeHtml(portalUrl)}</a>,
          enter this email address and we&rsquo;ll send you a one-click sign-in link. No password needed. This is where you are <em>our</em> client:
        </p>
        <p style="margin:4px 0;color:${C.body};font-size:13px;">&#x2022; Your ${product} project status and website preview</p>
        <p style="margin:4px 0;color:${C.body};font-size:13px;">&#x2022; Your service agreement</p>
        <p style="margin:4px 0;color:${C.body};font-size:13px;">&#x2022; Messages and files from the Nexli team</p>
      </div>
    </div>
    <div style="text-align:center;">
      <p style="margin:0;color:${C.fine};font-size:11px;">
        ${expiryNote} Once set, sign in any time at <a href="${dashboardUrl}" class="nxl-link gb-mono" style="color:${C.link};text-decoration:underline;">${escapeHtml(dashboardUrl)}</a>
      </p>
      <p style="margin:8px 0 0;color:${C.fine};font-size:10px;word-break:break-all;">
        ${setupUrl}
      </p>
    </div>
  `);

  return {
    subject: `Welcome to ${productName} — set up your ${firmName} portal`,
    html,
  };
}

// ── Agreement reminder (resend of the signing link) ─────

export function buildAgreementReminderEmail(params: {
  firstName?: string | null;
  firmName: string;
  engageUrl: string;
  expiresAt: Date;
}): { subject: string; html: string } {
  const { firstName, firmName, engageUrl, expiresAt } = params;
  const greeting = firstName ? `Hi ${escapeHtml(firstName)}` : "Hi there";
  const expDate = expiresAt.toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
  });

  const html = emailWrapper(`
    <h1 style="margin:0 0 8px;color:${C.ink};font-size:22px;font-weight:800;">Your Service Agreement Is Waiting</h1>
    <p style="margin:0 0 24px;color:${C.body};font-size:14px;">
      ${greeting}, the Firm Foundation Service Agreement for <strong style="color:${C.ink};">${escapeHtml(firmName)}</strong> still needs your signature. We can&rsquo;t begin your website and portal build until it&rsquo;s signed.
    </p>
    <div style="text-align:center;margin:28px 0;">
      ${emailButton(engageUrl, "Review &amp; Sign")}
    </div>
    <div style="text-align:center;">
      <p style="margin:0;color:${C.fine};font-size:11px;">
        This link expires ${expDate} &bull; No account required
      </p>
      <p style="margin:8px 0 0;color:${C.fine};font-size:10px;word-break:break-all;">
        ${engageUrl}
      </p>
    </div>
  `);

  return {
    subject: `Reminder: sign your Firm Foundation Service Agreement — ${firmName}`,
    html,
  };
}

// ── Weekly customer-success emails (DRS clients) ─────────

function formatWeekOf(weekStart: string): string {
  const d = new Date(`${weekStart}T00:00:00Z`);
  return d.toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "UTC" });
}

/**
 * Biweekly pulse check (every other Monday). The email asks question 1
 * ("Overall, how are things going?") inline — five 1-click buttons that land
 * on the survey page with that answer pre-selected (`?overall=N`); the page
 * then asks the remaining six questions (NPS sits sixth). Question copy comes
 * from src/lib/survey-questions.ts so it can't drift from the page.
 */
export function buildWeeklySurveyEmail(params: {
  clientName?: string | null;
  weekStart: string;
  /** `${portalUrl}/survey/${token}` — no query string. */
  surveyUrl: string;
}): { subject: string; html: string } {
  const { clientName, weekStart, surveyUrl } = params;
  const firstName = (clientName || "").trim().split(/\s+/)[0];
  const greeting = firstName ? `Hi ${escapeHtml(firstName)}` : "Hi there";

  const q1 = SURVEY_QUESTIONS[0];
  const scoreButton = (n: number) =>
    `<td align="center" style="padding:0 4px;">
      <a href="${surveyUrl}?overall=${n}" style="display:block;width:44px;height:44px;line-height:44px;border-radius:12px;background-color:${C.tile};border:1px solid ${C.tileBorder};color:${C.ink};font-size:18px;font-weight:800;text-decoration:none;text-align:center;">${n}</a>
    </td>`;

  const html = emailWrapper(`
    <p style="margin:0 0 6px;color:${C.label};font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:1px;">Week of ${formatWeekOf(weekStart)}</p>
    <h1 style="margin:0 0 8px;color:${C.ink};font-size:22px;font-weight:800;">Quick pulse check</h1>
    <p style="margin:0 0 24px;color:${C.body};font-size:14px;line-height:1.6;">
      ${greeting}, Marcel here. Every two weeks I ask a few quick questions so we catch anything early. Start with this one: <strong style="color:${C.ink};">${escapeHtml(q1.prompt)}</strong>
    </p>
    <div style="margin:20px 0;padding:20px 16px;background-color:${C.box};border:1px solid ${C.border};border-radius:12px;">
      <table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center" style="margin:0 auto;">
        <tr>${[1, 2, 3, 4, 5].map(scoreButton).join("")}</tr>
      </table>
      <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin-top:10px;">
        <tr>
          <td style="color:${C.label};font-size:11px;text-align:left;">${escapeHtml(q1.lowLabel ?? "")}</td>
          <td style="color:${C.label};font-size:11px;text-align:right;">${escapeHtml(q1.highLabel ?? "")}</td>
        </tr>
      </table>
    </div>
    <p style="margin:0 0 20px;color:${C.body};font-size:13px;line-height:1.6;text-align:center;">
      Tap a number and the rest takes about ${Math.round(SURVEY_ESTIMATED_SECONDS / 30) * 30} seconds &mdash; ${SURVEY_QUESTION_COUNT} short questions, including how likely you&rsquo;d be to recommend us. I read every one personally.
    </p>
    <div style="text-align:center;margin:20px 0 28px;">
      <a href="${surveyUrl}" style="${secondaryButtonStyle}">Open the full survey</a>
    </div>
    <div style="text-align:center;">
      <p style="margin:0;color:${C.fine};font-size:11px;">
        Your answers go straight to Marcel. Link is private to you.
      </p>
      <p style="margin:8px 0 0;color:${C.fine};font-size:10px;word-break:break-all;">
        ${surveyUrl}
      </p>
    </div>
  `);

  return {
    subject: "Quick pulse check — how are things going with Nexli?",
    html,
  };
}

/**
 * The weekly "here's what we did on your account" note. Body is plain text;
 * blank lines become paragraphs.
 */
export function buildWeeklyUpdateEmail(params: {
  clientName?: string | null;
  weekStart: string;
  headline?: string | null;
  body: string;
  adSpendCents?: number | null;
  dashboardUrl: string;
  /** This week's unanswered survey link, if any. */
  surveyUrl?: string | null;
  /** Recorded as a voice note: show a "Voice update" badge + transcript excerpt. */
  voice?: { transcriptExcerpt: string | null } | null;
  /** CTA label for dashboardUrl. */
  ctaLabel?: string;
}): { subject: string; html: string } {
  const { clientName, weekStart, headline, body, adSpendCents, dashboardUrl, surveyUrl, voice } =
    params;
  const ctaLabel = params.ctaLabel || "Open your dashboard";
  const firstName = (clientName || "").trim().split(/\s+/)[0];
  const greeting = firstName ? `Hi ${escapeHtml(firstName)}` : "Hi there";
  const weekLabel = `Week of ${formatWeekOf(weekStart)}`;
  const title = headline?.trim() ? escapeHtml(headline.trim()) : "This week on your account";

  const voiceBlock = voice
    ? `<div style="margin:0 0 16px;padding:14px 16px;background-color:${C.box};border:1px solid ${C.border};border-radius:12px;">
        <p class="gb-mono" style="margin:0 0 6px;color:#06B6D4;font-size:12px;font-weight:700;">${emailEmoji("&#127897;")} Voice update</p>
        <p style="margin:0;color:${C.body};font-size:14px;line-height:1.7;">${
          voice.transcriptExcerpt
            ? `&ldquo;${escapeHtml(voice.transcriptExcerpt)}&rdquo;`
            : "Tap below to listen to this week&rsquo;s update."
        }</p>
      </div>`
    : "";

  const paragraphs = voice
    ? ""
    : body
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map(
      (p) =>
        `<p style="margin:0 0 12px;color:${C.body};font-size:14px;line-height:1.7;">${escapeHtml(p).replace(/\n/g, "<br>")}</p>`
    )
    .join("");

  const adSpendBlock =
    adSpendCents != null && adSpendCents > 0
      ? `<div style="margin:20px 0;padding:14px 16px;background-color:${C.box};border:1px solid ${C.border};border-radius:12px;">
          <p style="margin:0;color:${C.label};font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:1px;">Ad budget deployed this week</p>
          <p style="margin:6px 0 0;color:${C.ink};font-size:20px;font-weight:800;">$${Math.round(adSpendCents / 100).toLocaleString("en-US")}</p>
        </div>`
      : "";

  const surveyBlock = surveyUrl
    ? `<div style="margin:20px 0;padding:16px;background-color:${C.box};border:1px solid ${C.border};border-radius:12px;text-align:center;">
        <p style="margin:0 0 10px;color:${C.body};font-size:13px;line-height:1.6;">How are we doing? It takes less than a minute.</p>
        <a href="${surveyUrl}" style="${secondaryButtonStyle}">Take this week&rsquo;s 60-second pulse check</a>
      </div>`
    : "";

  const html = emailWrapper(`
    <p style="margin:0 0 6px;color:${C.label};font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:1px;">${weekLabel} &middot; From your Nexli team</p>
    <h1 style="margin:0 0 8px;color:${C.ink};font-size:22px;font-weight:800;">${title}</h1>
    <p style="margin:0 0 20px;color:${C.body};font-size:14px;">${greeting}, here&rsquo;s what we worked on for you this week.</p>
    ${voiceBlock}
    <div style="margin:0 0 8px;">${paragraphs}</div>
    ${adSpendBlock}
    <div style="text-align:center;margin:28px 0;">
      ${emailButton(dashboardUrl, escapeHtml(ctaLabel))}
    </div>
    ${surveyBlock}
    <div style="text-align:center;">
      <p style="margin:0;color:${C.fine};font-size:11px;">
        Questions? Just reply to this email &mdash; it goes straight to Marcel.
      </p>
    </div>
  `);

  return {
    subject: headline?.trim()
      ? `Your weekly update: ${headline.trim()}`
      : `Your weekly update from Nexli — ${weekLabel}`,
    html,
  };
}
