/**
 * The Nexli phone app's notifications (Dec 1 2026, Marcel: "Yes add
 * notifications and Face ID sign in please"): every kind he can mute, with
 * what it's about. Pure and client-safe.
 */

export const PUSH_KINDS = [
  { id: "new_lead", label: "New leads", group: "Sales", on: true },
  { id: "engagement_signed", label: "Engagement letters signed", group: "Sales", on: true },
  { id: "esign_completed", label: "Documents signed", group: "Sales", on: true },
  { id: "invoice_paid", label: "Invoices paid", group: "Money", on: true },
  { id: "setup_paid", label: "Setup payments", group: "Money", on: true },
  { id: "monthly_paid", label: "Monthly payments", group: "Money", on: true },
  { id: "bank_transfer_sent", label: "Bank transfers sent", group: "Money", on: true },
  { id: "bank_transfer_review", label: "Bank transfers to review", group: "Money", on: true },
  { id: "autopay_failed", label: "Autopay failed", group: "Money", on: true },
  { id: "autopay_canceled", label: "Autopay canceled", group: "Money", on: true },
  { id: "performance_statement", label: "Performance statements", group: "Money", on: true },
  { id: "accelerator_paid", label: "Book of Business Accelerator paid", group: "Money", on: true },
  { id: "partner_payout", label: "Partner payouts to send", group: "Money", on: true },
  { id: "annual_term_ending", label: "Terms ending", group: "Money", on: true },
  { id: "invoice_sent", label: "Invoices sent", group: "Money", on: false },
  { id: "portal_message", label: "Client messages", group: "Clients", on: true },
  { id: "document_uploaded", label: "Documents uploaded", group: "Clients", on: true },
  { id: "tax_organizer_submitted", label: "Tax organizers submitted", group: "Clients", on: true },
  { id: "onboarding_task_submitted", label: "Onboarding steps done", group: "Clients", on: true },
  { id: "onboarding_overdue", label: "Onboarding overdue", group: "Clients", on: true },
  { id: "survey_low_score", label: "Low pulse scores", group: "Clients", on: true },
  { id: "survey_submitted", label: "Pulse surveys", group: "Clients", on: true },
  { id: "weekly_update_due", label: "Weekly updates due", group: "Clients", on: true },
  { id: "portal_login", label: "Client portal logins", group: "Clients", on: false },
  { id: "document_viewed", label: "Documents viewed", group: "Clients", on: false },
  { id: "creative_clips", label: "Kling clips ready", group: "Studios", on: true },
  { id: "creative_render", label: "Videos rendered", group: "Studios", on: true },
  { id: "youtube_joined", label: "YouTube videos joined", group: "Studios", on: true },
] as const;

export type PushKind = (typeof PUSH_KINDS)[number]["id"];

export const isPushKind = (x: unknown): x is PushKind => PUSH_KINDS.some((k) => k.id === x);

/** Muted until he turns them on. */
export const DEFAULT_MUTED: PushKind[] = PUSH_KINDS.filter((k) => !k.on).map((k) => k.id);

/** Set on a device once Face ID sign-in is set up there, so its sign-in page offers the button. */
export const PASSKEY_FLAG = "nexli-passkey";
