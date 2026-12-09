import { db } from "@/db";
import { notifications } from "@/db/schema";
import { sendEmailWithLog, emailWrapper, emailButton, emailEmoji, EMAIL_COLORS as C } from "@/lib/email";
import { getOwnerBranding } from "@/lib/branding";

export type NotificationType =
  | "invoice_paid"
  | "invoice_sent"
  | "setup_paid"
  | "monthly_paid"
  | "document_uploaded"
  | "engagement_signed"
  | "esign_completed"
  | "new_lead"
  | "portal_login"
  | "document_viewed"
  | "portal_message"
  | "tax_organizer_submitted"
  | "onboarding_task_submitted"
  | "onboarding_overdue"
  | "survey_submitted"
  | "survey_low_score"
  | "weekly_update_due"
  | "autopay_failed"
  | "autopay_canceled"
  | "bank_transfer_sent"
  | "bank_transfer_review"
  | "annual_term_ending"
  | "performance_statement"
  | "accelerator_paid"
  | "partner_payout";

interface CreateNotificationParams {
  userId: string;
  type: NotificationType;
  title: string;
  message: string;
  metadata?: Record<string, unknown>;
}

const ADMIN_EMAIL = "mail@nexli.net";
const PORTAL_URL =
  process.env.NEXT_PUBLIC_PORTAL_URL || "https://portal.nexli.net";

const TYPE_CONFIG: Record<
  NotificationType,
  { emoji: string; color: string }
> = {
  invoice_paid: { emoji: "\u{1F4B0}", color: "#10B981" },
  invoice_sent: { emoji: "\u{1F4E8}", color: "#2563EB" },
  setup_paid: { emoji: "\u2705", color: "#10B981" },
  monthly_paid: { emoji: "\u{1F680}", color: "#10B981" },
  document_uploaded: { emoji: "\u{1F4C4}", color: "#2563EB" },
  engagement_signed: { emoji: "\u270D\uFE0F", color: "#10B981" },
  esign_completed: { emoji: "\u2705", color: "#10B981" },
  new_lead: { emoji: "\u{1F514}", color: "#8B5CF6" },
  portal_login: { emoji: "\u{1F511}", color: "#06B6D4" },
  document_viewed: { emoji: "\u{1F441}", color: "#F59E0B" },
  portal_message: { emoji: "\u{1F4AC}", color: "#2563EB" },
  tax_organizer_submitted: { emoji: "\u{1F4CB}", color: "#10B981" },
  onboarding_task_submitted: { emoji: "\u{1F680}", color: "#06B6D4" },
  onboarding_overdue: { emoji: "\u23F0", color: "#F43F5E" },
  survey_submitted: { emoji: "\u{1F4DD}", color: "#2563EB" },
  survey_low_score: { emoji: "\u{1F6A8}", color: "#F43F5E" },
  weekly_update_due: { emoji: "\u{1F4EC}", color: "#F59E0B" },
  autopay_failed: { emoji: "\u26A0\uFE0F", color: "#F43F5E" },
  autopay_canceled: { emoji: "\u26D4", color: "#F43F5E" },
  bank_transfer_sent: { emoji: "\u{1F3E6}", color: "#2563EB" },
  bank_transfer_review: { emoji: "\u{1F50E}", color: "#F59E0B" },
  annual_term_ending: { emoji: "\u{1F4C5}", color: "#F59E0B" },
  performance_statement: { emoji: "\u{1F4C8}", color: "#10B981" },
  accelerator_paid: { emoji: "\u{1F4DA}", color: "#F59E0B" },
  partner_payout: { emoji: "\u{1F91D}", color: "#10B981" },
};

/** Where tapping the phone notification opens. */
const PUSH_URL: Record<NotificationType, string> = {
  invoice_paid: "/dashboard/invoices",
  invoice_sent: "/dashboard/invoices",
  setup_paid: "/dashboard/invoices",
  monthly_paid: "/dashboard/invoices",
  bank_transfer_sent: "/dashboard/invoices",
  bank_transfer_review: "/dashboard/invoices",
  autopay_failed: "/dashboard/invoices",
  autopay_canceled: "/dashboard/invoices",
  performance_statement: "/dashboard/invoices",
  accelerator_paid: "/dashboard/engagements",
  partner_payout: "/dashboard/partners",
  annual_term_ending: "/dashboard/engagements",
  engagement_signed: "/dashboard/engagements",
  esign_completed: "/dashboard/engagements",
  new_lead: "/dashboard/pipeline",
  portal_message: "/dashboard/portal-messages",
  document_uploaded: "/dashboard/documents",
  document_viewed: "/dashboard/documents",
  tax_organizer_submitted: "/dashboard/tax-organizers",
  onboarding_task_submitted: "/dashboard/onboarding",
  onboarding_overdue: "/dashboard/onboarding",
  survey_submitted: "/dashboard/client-tracker",
  survey_low_score: "/dashboard/client-tracker",
  weekly_update_due: "/dashboard/client-tracker",
  portal_login: "/dashboard/clients",
};

export async function createNotification({
  userId,
  type,
  title,
  message,
  metadata,
}: CreateNotificationParams) {
  const [notif] = await db
    .insert(notifications)
    .values({ userId, type, title, message, metadata: metadata || null, read: false })
    .returning();

  // Send email to admin — await so Vercel doesn't kill it early
  try {
    await sendNotificationEmail({ userId, type, title, message });
  } catch (err) {
    console.error("Notification email failed:", err);
  }

  // And to his phone's lock screen (the Nexli home-screen app), unless he muted this kind. Never throws.
  const { pushToAdmin } = await import("@/lib/phone-app/push");
  await pushToAdmin(type, { title: `${TYPE_CONFIG[type].emoji} ${title}`, body: message, url: PUSH_URL[type], tag: type });

  return notif;
}

async function sendNotificationEmail(params: {
  userId: string;
  type: NotificationType;
  title: string;
  message: string;
}) {
  const { userId, type, title, message } = params;
  const { emoji, color } = TYPE_CONFIG[type];
  const branding = await getOwnerBranding(userId);

  const html = emailWrapper(`
    <div style="text-align:center;margin-bottom:20px;">
      <span style="font-size:32px;">${emailEmoji(emoji)}</span>
    </div>
    <h1 style="margin:0 0 8px;color:${C.ink};font-size:18px;font-weight:700;text-align:center;">
      ${title}
    </h1>
    <p style="margin:0 0 24px;color:${C.body};font-size:14px;text-align:center;line-height:1.5;">
      ${message}
    </p>
    <div style="text-align:center;">
      ${emailButton(`${PORTAL_URL}/dashboard`, "Open Dashboard", branding, "sm")}
    </div>
    <p style="margin:20px 0 0;color:${C.fine};font-size:10px;text-align:center;">
      <span class="gb-mono" style="color:${color};">${type.replace(/_/g, " ")}</span>
    </p>
  `, branding);

  await sendEmailWithLog({
    to: ADMIN_EMAIL,
    subject: `${emoji} ${title}`,
    html,
    fromName: branding.fromName,
    recipientName: "Nexli Admin",
    emailType: `notification_${type}`,
  });
}
