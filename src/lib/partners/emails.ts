import { EMAIL_COLORS as C, emailButton, emailWrapper, escapeHtml, sendEmailWithLog } from "@/lib/email";
import { PARTNER, firstNameOf, money } from "@/lib/partners/shared";

/**
 * The Partner Program's emails (Dec 9 2026), in the portal's one dark email
 * look. Partners have no client-portal login, so no "Sign in to your Client
 * Portal" footer. Replies go to mail@nexli.net.
 */

const REPLY_TO = "mail@nexli.net";
const usd0 = (cents: number) => `$${Math.round(cents / 100).toLocaleString("en-US")}`;

const box = (inner: string) =>
  `<div class="gb-box" style="margin:20px 0;padding:16px 18px;background-color:${C.box};border:1px solid ${C.border};border-radius:12px;">${inner}</div>`;
const p = (text: string, last = false) => `<p style="margin:0 0 ${last ? 0 : 14}px;color:${C.body};font-size:14px;line-height:1.6;">${text}</p>`;
const label = (text: string) =>
  `<p style="margin:0 0 6px;color:${C.label};font-size:11px;font-weight:700;letter-spacing:0.12em;text-transform:uppercase;">${text}</p>`;

/** Marcel added someone as a partner: their link, how they earn, and a sign-in that lasts a week. */
export async function sendPartnerInvite(args: { to: string; name: string; link: string; signInUrl: string; partnerId: string }) {
  const first = escapeHtml(firstNameOf(args.name));
  const html = emailWrapper(
    `
    <h1 style="margin:0 0 10px;color:${C.ink};font-size:22px;font-weight:800;">Welcome to the Nexli Partner Program</h1>
    ${p(`Hi ${first}, you&rsquo;re set up as a Nexli partner. Share your link with CPA firm owners. When a firm that comes through it becomes a Digital Rainmaker client, you earn <strong style="color:${C.ink};">${usd0(PARTNER.TOTAL_CENTS)}</strong>.`)}
    ${box(`${label("Your partner link")}<p style="margin:0;font-size:14px;line-height:1.5;"><a href="${args.link}" style="color:${C.link};text-decoration:underline;word-break:break-all;">${escapeHtml(args.link)}</a></p>`)}
    ${box(
      `${label("How you&rsquo;re paid")}${p(
        `${usd0(PARTNER.MONTHLY_CENTS)} after each of the client&rsquo;s first ${PARTNER.MONTHS} monthly payments clears, or all ${usd0(PARTNER.TOTAL_CENTS)} at once if they prepay their six months. If a client stops paying, the payouts for the months they don&rsquo;t pay stop too.`,
        true
      )}`
    )}
    ${p("Open your partner page to accept the partner terms and upload your W-9. That&rsquo;s where you&rsquo;ll see everyone who comes through your link and every payout.")}
    <div style="text-align:center;margin:26px 0 8px;">${emailButton(args.signInUrl, "Open your partner page")}</div>
    <p style="margin:12px 0 0;color:${C.fine};font-size:12px;text-align:center;">This button works for 7 days. After that, sign in with your email at the same page.</p>
  `,
    undefined,
    { signIn: false }
  );
  await sendEmailWithLog({
    to: args.to,
    subject: "Your Nexli partner link",
    html,
    replyTo: REPLY_TO,
    recipientName: args.name,
    emailType: "partner_invite",
    relatedId: args.partnerId,
  });
}

/** The one-time sign-in link a partner asks for on the partner page. */
export async function sendPartnerSignIn(args: { to: string; name: string; signInUrl: string; partnerId: string }) {
  const html = emailWrapper(
    `
    <h1 style="margin:0 0 8px;color:${C.ink};font-size:22px;font-weight:800;">Sign in to your partner page</h1>
    ${p(`Hi ${escapeHtml(firstNameOf(args.name))}, tap the button to open your Nexli partner page.`)}
    <div style="text-align:center;margin:26px 0 8px;">${emailButton(args.signInUrl, "Open my partner page")}</div>
    <p style="margin:12px 0 0;color:${C.fine};font-size:12px;text-align:center;">This link works once, for 30 minutes. If you didn&rsquo;t ask for it, you can ignore this email.</p>
  `,
    undefined,
    { signIn: false }
  );
  await sendEmailWithLog({
    to: args.to,
    subject: "Your Nexli partner sign-in link",
    html,
    replyTo: REPLY_TO,
    recipientName: args.name,
    emailType: "partner_sign_in",
    relatedId: args.partnerId,
  });
}

/** Marcel marked a payout paid: tell the partner it's on its way. */
export async function sendPartnerPaid(args: { to: string; name: string; amountCents: number; clientName: string; what: string; pageUrl: string; payoutId: string }) {
  const html = emailWrapper(
    `
    <h1 style="margin:0 0 8px;color:${C.ink};font-size:22px;font-weight:800;">${escapeHtml(money(args.amountCents))} is on its way</h1>
    ${p(`Hi ${escapeHtml(firstNameOf(args.name))}, Nexli just sent your partner payout for <strong style="color:${C.ink};">${escapeHtml(args.clientName)}</strong> (${escapeHtml(args.what.toLowerCase())}). Bank transfers usually land in 1–2 business days.`)}
    ${p("Thank you for the introduction.")}
    <div style="text-align:center;margin:26px 0 8px;">${emailButton(args.pageUrl, "See your payouts", undefined, "sm")}</div>
  `,
    undefined,
    { signIn: false }
  );
  await sendEmailWithLog({
    to: args.to,
    subject: `Partner payout sent: ${money(args.amountCents)} for ${args.clientName}`,
    html,
    replyTo: REPLY_TO,
    recipientName: args.name,
    emailType: "partner_payout",
    relatedId: args.payoutId,
  });
}
