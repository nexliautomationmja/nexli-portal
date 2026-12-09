"use client";

import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";
import type { Notification } from "@/lib/hooks/use-notifications";

interface Toast {
  id: string;
  notification: Notification;
  exiting: boolean;
}

interface NotificationToastsProps {
  newNotifications: Notification[];
  onClear: () => void;
}

const TYPE_ICONS: Record<string, string> = {
  invoice_paid: "\u{1F4B0}",
  invoice_sent: "\u{1F4E8}",
  setup_paid: "\u2705",
  monthly_paid: "\u{1F680}",
  document_uploaded: "\u{1F4C4}",
  engagement_signed: "\u270D\uFE0F",
  esign_completed: "\u2705",
  new_lead: "\u{1F514}",
  portal_login: "\u{1F511}",
  document_viewed: "\u{1F441}",
  portal_message: "\u{1F4AC}",
  tax_organizer_submitted: "\u{1F4CB}",
  onboarding_task_submitted: "\u{1F680}",
  onboarding_overdue: "\u23F0",
  survey_submitted: "\u{1F4DD}",
  survey_low_score: "\u{1F6A8}",
  weekly_update_due: "\u{1F4EC}",
  autopay_failed: "\u26A0\uFE0F",
  autopay_canceled: "\u26D4",
  bank_transfer_sent: "\u{1F3E6}",
  bank_transfer_review: "\u{1F50E}",
  annual_term_ending: "\u{1F4C5}",
  performance_statement: "\u{1F4C8}",
  accelerator_paid: "\u{1F4DA}",
  partner_payout: "\u{1F91D}",
};

export function NotificationToasts({
  newNotifications,
  onClear,
}: NotificationToastsProps) {
  const [toasts, setToasts] = useState<Toast[]>([]);

  useEffect(() => {
    if (newNotifications.length === 0) return;

    const newToasts: Toast[] = newNotifications.map((n) => ({
      id: n.id,
      notification: n,
      exiting: false,
    }));

    setToasts((prev) => [...newToasts, ...prev].slice(0, 3));
    onClear();

    newToasts.forEach((toast) => {
      setTimeout(() => {
        setToasts((prev) =>
          prev.map((t) =>
            t.id === toast.id ? { ...t, exiting: true } : t
          )
        );
        setTimeout(() => {
          setToasts((prev) => prev.filter((t) => t.id !== toast.id));
        }, 300);
      }, 5000);
    });
  }, [newNotifications, onClear]);

  if (toasts.length === 0) return null;

  return (
    <div className="fixed top-4 right-4 z-[200] flex flex-col gap-2 max-w-sm">
      {toasts.map((toast) => (
        <div
          key={toast.id}
          className={cn(
            "glass-card p-4 flex items-start gap-3 transition-all duration-300",
            toast.exiting
              ? "opacity-0 translate-x-full"
              : "opacity-100 translate-x-0 animate-slideInRight"
          )}
          style={{ boxShadow: "0 4px 20px rgba(0,0,0,0.3)" }}
        >
          <span className="text-xl shrink-0">
            {TYPE_ICONS[toast.notification.type] || "\u{1F4CC}"}
          </span>
          <div className="flex-1 min-w-0">
            <p
              className="text-sm font-semibold"
              style={{ color: "var(--text-main)" }}
            >
              {toast.notification.title}
            </p>
            <p
              className="text-xs mt-0.5"
              style={{ color: "var(--text-muted)" }}
            >
              {toast.notification.message}
            </p>
          </div>
          <button
            onClick={() => {
              setToasts((prev) =>
                prev.map((t) =>
                  t.id === toast.id ? { ...t, exiting: true } : t
                )
              );
              setTimeout(() => {
                setToasts((prev) =>
                  prev.filter((t) => t.id !== toast.id)
                );
              }, 300);
            }}
            className="shrink-0 text-sm hover:opacity-70 transition-opacity"
            style={{ color: "var(--text-muted)" }}
          >
            &times;
          </button>
        </div>
      ))}
    </div>
  );
}
