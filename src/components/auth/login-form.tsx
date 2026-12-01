"use client";

import { useState, useSyncExternalStore } from "react";
import { signIn } from "next-auth/react";
import { useRouter } from "next/navigation";
import { browserSupportsWebAuthn, startAuthentication } from "@simplewebauthn/browser";
import { PASSKEY_FLAG } from "@/lib/phone-app/shared";

/** Face ID sign-in shows on a device that set it up, and inside the home-screen app. */
const noop = () => () => {};
function faceIdOffered(): boolean {
  try {
    if (!browserSupportsWebAuthn()) return false;
    const standalone = window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
    return standalone || localStorage.getItem(PASSKEY_FLAG) === "1";
  } catch {
    return false;
  }
}

const SUBSCRIPTION_INACTIVE_MESSAGE =
  "Your subscription is paused. Contact mail@nexli.net to reactivate.";

/** Map a NextAuth sign-in error code to the message shown under the form. */
function messageForError(code: string | null | undefined): string {
  if (code === "subscription_inactive") return SUBSCRIPTION_INACTIVE_MESSAGE;
  return "Invalid email or password.";
}

export function LoginForm({ initialErrorCode }: { initialErrorCode?: string | null }) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  // A server-side redirect flow lands here with ?error=CredentialsSignin&code=…
  const [error, setError] = useState(
    initialErrorCode ? messageForError(initialErrorCode) : ""
  );
  const [loading, setLoading] = useState(false);
  const faceId = useSyncExternalStore(noop, faceIdOffered, () => false);

  const signInWithFaceId = async () => {
    setError("");
    setLoading(true);
    try {
      const r = await fetch("/api/webauthn/options", { method: "POST" });
      const o = await r.json().catch(() => null);
      if (!r.ok || !o?.options) throw new Error(o?.error || "Face ID sign-in isn't available right now. Use your password.");
      const response = await startAuthentication({ optionsJSON: o.options });
      const result = await signIn("passkey", { response: JSON.stringify(response), challengeId: o.challengeId, redirect: false });
      if (result?.error) {
        setError(result.code === "subscription_inactive" ? SUBSCRIPTION_INACTIVE_MESSAGE : "Face ID didn't match a saved sign-in. Use your password.");
        return;
      }
      router.push("/dashboard");
      router.refresh();
    } catch (err) {
      const name = err instanceof Error ? err.name : "";
      setError(name === "NotAllowedError" ? "Face ID was canceled." : err instanceof Error && err.message ? err.message : "Face ID sign-in didn't work. Use your password.");
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setLoading(true);

    const result = await signIn("credentials", {
      email,
      password,
      redirect: false,
    });

    setLoading(false);

    if (result?.error) {
      // NextAuth v5 exposes the CredentialsSignin subclass `code` here.
      setError(messageForError(result.code));
      return;
    }

    router.push("/dashboard");
    router.refresh();
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      <div>
        <label
          htmlFor="email"
          className="block text-[10px] font-black uppercase tracking-[0.2em] mb-2"
          style={{ color: "var(--text-muted)", opacity: 0.5 }}
        >
          Email Address
        </label>
        <input
          id="email"
          type="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="you@company.com"
          className="glass-input"
          autoComplete="email"
        />
      </div>

      <div>
        <label
          htmlFor="password"
          className="block text-[10px] font-black uppercase tracking-[0.2em] mb-2"
          style={{ color: "var(--text-muted)", opacity: 0.5 }}
        >
          Password
        </label>
        <input
          id="password"
          type="password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="Enter your password"
          className="glass-input"
          autoComplete="current-password"
        />
      </div>

      {error && (
        <p className="text-red-700 dark:text-red-400 text-sm font-medium">{error}</p>
      )}

      <button
        type="submit"
        disabled={loading}
        className="btn-primary w-full px-6 py-4 text-sm"
      >
        {loading ? (
          <span className="flex items-center justify-center gap-2">
            <svg
              className="animate-spin h-4 w-4"
              viewBox="0 0 24 24"
              fill="none"
            >
              <circle
                className="opacity-25"
                cx="12"
                cy="12"
                r="10"
                stroke="currentColor"
                strokeWidth="4"
              />
              <path
                className="opacity-75"
                fill="currentColor"
                d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"
              />
            </svg>
            Signing in...
          </span>
        ) : (
          "Sign In"
        )}
      </button>

      {faceId && (
        <button
          type="button"
          onClick={() => void signInWithFaceId()}
          disabled={loading}
          className="flex w-full items-center justify-center gap-2 rounded-xl border px-6 py-3.5 text-sm font-semibold transition-colors hover:bg-[var(--input-bg)] disabled:opacity-60"
          style={{ borderColor: "var(--glass-border)", color: "var(--text-main)" }}
        >
          <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M7 3H5a2 2 0 0 0-2 2v2M17 3h2a2 2 0 0 1 2 2v2M7 21H5a2 2 0 0 1-2-2v-2M17 21h2a2 2 0 0 0 2-2v-2" />
            <path d="M9 9v1M15 9v1M12 9v4h-1M9 16c1.7 1.3 4.3 1.3 6 0" />
          </svg>
          Sign in with Face ID
        </button>
      )}
    </form>
  );
}
