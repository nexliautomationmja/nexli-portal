"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { browserSupportsWebAuthn, startRegistration } from "@simplewebauthn/browser";
import { PASSKEY_FLAG, PUSH_KINDS, type PushKind } from "@/lib/phone-app/shared";

/**
 * Settings → Phone app (Dec 1 2026, Marcel: "Yes add notifications and Face
 * ID sign in please"): lock-screen notifications on this device, which kinds
 * stay quiet, and Face ID sign-in (a passkey on this device).
 */

const noop = () => () => {};
const useClientValue = <T,>(read: () => T, server: T) => useSyncExternalStore(noop, read, () => server);

function deviceName(): string {
  const ua = navigator.userAgent;
  if (/iPhone/.test(ua)) return "iPhone";
  if (/iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return "iPad";
  if (/Macintosh/.test(ua)) return "Mac";
  if (/Android/.test(ua)) return "Android phone";
  if (/Windows/.test(ua)) return "Windows computer";
  return "This device";
}
const pushSupported = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
const isIos = () => /iPhone|iPad/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
const isStandalone = () => window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;

/** The VAPID public key (base64url) as bytes for pushManager.subscribe. */
function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const pad = "=".repeat((4 - (base64url.length % 4)) % 4);
  const raw = atob((base64url + pad).replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

async function currentSubscription(): Promise<PushSubscription | null> {
  if (!pushSupported()) return null;
  const reg = await navigator.serviceWorker.getRegistration("/");
  return (await reg?.pushManager.getSubscription()) ?? null;
}

const fmt = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }) : "never");

interface PushState {
  publicKey: string;
  thisDevice: boolean;
  devices: { device: string; since: string; lastSent: string | null }[];
  muted: PushKind[];
}
interface Passkey {
  id: string;
  name: string;
  site: string;
  synced: boolean;
  created: string;
  lastUsed: string | null;
}

const BTN = "btn-primary px-5 py-2.5 text-sm disabled:opacity-60";
const BTN2 = "rounded-xl border px-4 py-2 text-sm font-semibold transition-colors hover:bg-[var(--input-bg)] disabled:opacity-60";

export function PhoneAppCard() {
  const supported = useClientValue(pushSupported, true);
  const ios = useClientValue(isIos, false);
  const standalone = useClientValue(isStandalone, false);
  const webauthn = useClientValue(() => browserSupportsWebAuthn(), true);

  const [tick, setTick] = useState(0);
  const [push, setPush] = useState<PushState | null>(null);
  const [passkeys, setPasskeys] = useState<Passkey[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    let off = false;
    (async () => {
      const sub = await currentSubscription().catch(() => null);
      const [p, k] = await Promise.all([
        fetch(`/api/dashboard/phone-app/push${sub ? `?endpoint=${encodeURIComponent(sub.endpoint)}` : ""}`).then((r) => r.json().then((d) => ({ ok: r.ok, d }))),
        fetch("/api/dashboard/phone-app/passkeys").then((r) => r.json().then((d) => ({ ok: r.ok, d }))),
      ]);
      if (off) return;
      if (p.ok) setPush(p.d as PushState);
      else setError(p.d?.error ?? "Couldn't load the phone app settings.");
      if (k.ok) setPasskeys((k.d as { passkeys: Passkey[] }).passkeys);
    })().catch(() => {
      if (!off) setError("Couldn't load the phone app settings.");
    });
    return () => {
      off = true;
    };
  }, [tick]);

  const reload = () => setTick((t) => t + 1);
  const start = (what: string) => {
    setBusy(what);
    setError(null);
    setNote(null);
  };

  async function turnOn() {
    if (!push) return;
    start("on");
    try {
      // Asked first, while it's still the tap (iPhones only ask from a tap).
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        throw new Error(
          permission === "denied"
            ? ios
              ? "Notifications are blocked for Nexli. Turn them on in iPhone Settings → Notifications → Nexli, then try again."
              : "Notifications are blocked for this site. Allow them in your browser's site settings, then try again."
            : "Notifications weren't allowed."
        );
      }
      const reg = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
      await navigator.serviceWorker.ready;
      const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(push.publicKey) }));
      const r = await fetch("/api/dashboard/phone-app/push", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ subscription: sub.toJSON(), device: deviceName() }),
      });
      const d = await r.json().catch(() => null);
      if (!r.ok) throw new Error(d?.error || "Couldn't save this device.");
      setNote("Notifications are on for this device. Tap “Send a test” to check.");
      reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't turn notifications on.");
    } finally {
      setBusy(null);
    }
  }

  async function turnOff() {
    start("off");
    try {
      const sub = await currentSubscription();
      if (sub) {
        await fetch("/api/dashboard/phone-app/push", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ endpoint: sub.endpoint }) });
        await sub.unsubscribe().catch(() => {});
      }
      setNote("Notifications are off for this device.");
      reload();
    } catch {
      setError("Couldn't turn them off.");
    } finally {
      setBusy(null);
    }
  }

  async function test() {
    start("test");
    try {
      const r = await fetch("/api/dashboard/phone-app/push/test", { method: "POST" });
      const d = await r.json().catch(() => null);
      if (!r.ok) throw new Error(d?.error || "The test didn't go out.");
      setNote(`Sent to ${d.sent} device${d.sent === 1 ? "" : "s"}. It should show up in a few seconds.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "The test didn't go out.");
    } finally {
      setBusy(null);
    }
  }

  async function toggle(kind: PushKind) {
    if (!push) return;
    const muted = push.muted.includes(kind) ? push.muted.filter((k) => k !== kind) : [...push.muted, kind];
    setPush({ ...push, muted });
    const r = await fetch("/api/dashboard/phone-app/push", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ muted }) });
    if (!r.ok) {
      setError("Couldn't save that. Try again.");
      reload();
    }
  }

  async function setUpFaceId() {
    start("faceid");
    try {
      const r = await fetch("/api/dashboard/phone-app/passkeys", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ step: "options" }) });
      const o = await r.json().catch(() => null);
      if (!r.ok) throw new Error(o?.error || "Couldn't start the setup.");
      const response = await startRegistration({ optionsJSON: o.options });
      const v = await fetch("/api/dashboard/phone-app/passkeys", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ step: "verify", challengeId: o.challengeId, response, name: deviceName() }),
      });
      const d = await v.json().catch(() => null);
      if (!v.ok) throw new Error(d?.error || "Couldn't save it.");
      try {
        localStorage.setItem(PASSKEY_FLAG, "1");
      } catch {}
      setNote("Face ID sign-in is set up. Next time, tap “Sign in with Face ID” on the sign-in page.");
      reload();
    } catch (err) {
      const name = err instanceof Error ? err.name : "";
      setError(
        name === "InvalidStateError"
          ? "This device already has a Face ID sign-in for Nexli."
          : name === "NotAllowedError"
            ? "Face ID was canceled."
            : err instanceof Error
              ? err.message
              : "Couldn't set up Face ID."
      );
    } finally {
      setBusy(null);
    }
  }

  async function removeKey(k: Passkey) {
    if (!window.confirm(`Remove the Face ID sign-in on “${k.name}”? That device will need your password next time.`)) return;
    start(`rm-${k.id}`);
    const r = await fetch("/api/dashboard/phone-app/passkeys", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: k.id }) });
    if (!r.ok) setError("Couldn't remove it.");
    else if ((passkeys ?? []).length <= 1) {
      try {
        localStorage.removeItem(PASSKEY_FLAG);
      } catch {}
    }
    setBusy(null);
    reload();
  }

  const groups = [...new Set(PUSH_KINDS.map((k) => k.group))];

  return (
    <div className="space-y-6">
      {ios && !standalone && (
        <p className="rounded-xl border px-4 py-3 text-sm leading-relaxed" style={{ borderColor: "var(--glass-border)", color: "var(--text-main)" }}>
          On your iPhone, open Nexli from the home screen to set these up: notifications only work inside the home-screen app. Not installed yet? In Safari tap Share →{" "}
          <b>Add to Home Screen</b>.
        </p>
      )}

      {/* Notifications */}
      <section className="space-y-3">
        <div>
          <h4 className="text-sm font-semibold" style={{ color: "var(--text-main)" }}>
            Notifications
          </h4>
          <p className="text-xs" style={{ color: "var(--text-muted)" }}>
            On your lock screen: leads, payments, signatures, client messages, finished videos. The emails keep coming as they do now.
          </p>
        </div>
        {!supported ? (
          <p className="text-sm" style={{ color: "var(--text-muted)" }}>
            {ios ? "Open the Nexli app from your home screen to turn these on." : "This browser can't show notifications."}
          </p>
        ) : !push ? (
          <p className="text-sm" style={{ color: "var(--text-muted)" }}>
            Loading…
          </p>
        ) : (
          <div className="flex flex-wrap items-center gap-3">
            {push.thisDevice ? (
              <>
                <span className="text-sm font-semibold text-emerald-600 dark:text-emerald-400">✓ On for this device</span>
                <button type="button" className={BTN2} style={{ borderColor: "var(--glass-border)", color: "var(--text-main)" }} disabled={Boolean(busy)} onClick={() => void test()}>
                  {busy === "test" ? "Sending…" : "Send a test"}
                </button>
                <button type="button" className="text-xs font-semibold text-rose-500 hover:underline disabled:opacity-60" disabled={Boolean(busy)} onClick={() => void turnOff()}>
                  Turn off on this device
                </button>
              </>
            ) : (
              <button type="button" className={BTN} disabled={Boolean(busy)} onClick={() => void turnOn()}>
                {busy === "on" ? "Turning on…" : "Turn on notifications"}
              </button>
            )}
          </div>
        )}
        {push && push.devices.length > 0 && (
          <p className="text-xs" style={{ color: "var(--text-muted)" }}>
            On for: {push.devices.map((d) => `${d.device} (since ${fmt(d.since)})`).join(" · ")}
          </p>
        )}
        {push && (
          <details className="rounded-xl border" style={{ borderColor: "var(--glass-border)" }}>
            <summary className="cursor-pointer select-none px-4 py-3 text-sm font-semibold" style={{ color: "var(--text-main)" }}>
              Choose what notifies you ({PUSH_KINDS.length - push.muted.length} of {PUSH_KINDS.length} on)
            </summary>
            <div className="grid gap-4 px-4 pb-4 sm:grid-cols-2">
              {groups.map((g) => (
                <div key={g}>
                  <p className="mb-1.5 text-[11px] font-bold uppercase tracking-[0.14em]" style={{ color: "var(--text-muted)" }}>
                    {g}
                  </p>
                  <div className="space-y-1">
                    {PUSH_KINDS.filter((k) => k.group === g).map((k) => (
                      <label key={k.id} className="flex min-h-9 cursor-pointer items-center gap-2.5 text-sm" style={{ color: "var(--text-main)" }}>
                        <input type="checkbox" className="h-4 w-4 accent-blue-600" checked={!push.muted.includes(k.id)} onChange={() => void toggle(k.id)} />
                        {k.label}
                      </label>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </details>
        )}
      </section>

      {/* Face ID */}
      <section className="space-y-3">
        <div>
          <h4 className="text-sm font-semibold" style={{ color: "var(--text-main)" }}>
            Face ID sign-in
          </h4>
          <p className="text-xs" style={{ color: "var(--text-muted)" }}>
            Sign in with Face ID instead of typing your password. Your face never leaves the phone: it unlocks a passkey saved in your iCloud Keychain.
          </p>
        </div>
        {!webauthn ? (
          <p className="text-sm" style={{ color: "var(--text-muted)" }}>
            This browser can&apos;t use Face ID sign-in.
          </p>
        ) : (
          <button type="button" className={passkeys && passkeys.length > 0 ? BTN2 : BTN} style={passkeys && passkeys.length > 0 ? { borderColor: "var(--glass-border)", color: "var(--text-main)" } : undefined} disabled={Boolean(busy)} onClick={() => void setUpFaceId()}>
            {busy === "faceid" ? "Waiting for Face ID…" : passkeys && passkeys.length > 0 ? "Set up on this device too" : "Set up Face ID on this device"}
          </button>
        )}
        {passkeys && passkeys.length > 0 && (
          <div className="divide-y rounded-xl border" style={{ borderColor: "var(--glass-border)" }}>
            {passkeys.map((k) => (
              <div key={k.id} className="flex items-center gap-3 px-4 py-3" style={{ borderColor: "var(--glass-border)" }}>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold" style={{ color: "var(--text-main)" }}>
                    {k.name}
                    {k.synced ? " · iCloud Keychain" : ""}
                  </p>
                  <p className="truncate text-xs" style={{ color: "var(--text-muted)" }}>
                    Added {fmt(k.created)} · last used {fmt(k.lastUsed)}
                    {k.site !== "portal.nexli.net" ? ` · ${k.site}` : ""}
                  </p>
                </div>
                <button type="button" className="text-xs font-semibold text-rose-500 hover:underline disabled:opacity-60" disabled={Boolean(busy)} onClick={() => void removeKey(k)}>
                  Remove
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {(error || note) && (
        <p className={`text-sm font-medium ${error ? "text-red-700 dark:text-red-400" : "text-emerald-700 dark:text-emerald-400"}`} role="status">
          {error ?? note}
        </p>
      )}
    </div>
  );
}
