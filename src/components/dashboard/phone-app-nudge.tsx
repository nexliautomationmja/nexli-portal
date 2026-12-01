"use client";

import { useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { PASSKEY_FLAG } from "@/lib/phone-app/shared";

/**
 * Inside the home-screen app, until it's set up (or dismissed): a pointer to
 * Settings → Phone app for notifications and Face ID sign-in.
 */
const DISMISSED = "nexli-phone-app-nudge";
const noop = () => () => {};

function needsSetup(): boolean {
  try {
    const standalone = window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
    if (!standalone || localStorage.getItem(DISMISSED) === "1") return false;
    const noPush = "Notification" in window && Notification.permission === "default";
    return noPush || localStorage.getItem(PASSKEY_FLAG) !== "1";
  } catch {
    return false;
  }
}

export function PhoneAppNudge() {
  const needed = useSyncExternalStore(noop, needsSetup, () => false);
  const [hidden, setHidden] = useState(false);
  if (!needed || hidden) return null;
  const dismiss = () => {
    try {
      localStorage.setItem(DISMISSED, "1");
    } catch {}
    setHidden(true);
  };
  return (
    <div className="mb-4 flex items-center gap-3 rounded-2xl border px-4 py-3 text-sm" style={{ borderColor: "var(--glass-border)", color: "var(--text-main)", background: "var(--input-bg)" }}>
      <p className="min-w-0 flex-1 leading-snug">Finish setting up the app: lock-screen notifications and Face ID sign-in.</p>
      <Link href="/dashboard/settings#phone-app" onClick={dismiss} className="btn-primary shrink-0 px-4 py-2 text-xs">
        Set up
      </Link>
      <button type="button" onClick={dismiss} aria-label="Dismiss" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg hover:bg-[var(--card-border)]" style={{ color: "var(--text-muted)" }}>
        ×
      </button>
    </div>
  );
}
