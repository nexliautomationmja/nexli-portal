"use client";

import { useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@supabase/supabase-js";
import { Check, FileText, Handshake, LogOut, Mail, MessageSquare, Share2, Upload } from "lucide-react";
import { LaunchPadShell, useForceDark } from "@/components/launch-pad";
import { BIG_NUM, Button, CANVAS_VARS, Chip, CopyField, FIELD, KpiGrid, KpiTile, NUM_FONT, Notice, SYNE, Surface, labelCls, type Tone } from "@/components/rainmaker";
import { PARTNER, PARTNER_TERMS, money, type PartnerDashboard, type ReferralRow } from "@/lib/partners/shared";

const usd0 = (cents: number) => `$${Math.round(cents / 100).toLocaleString("en-US")}`;
const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "");

function Shell({ children }: { children: React.ReactNode }) {
  useForceDark();
  return (
    <LaunchPadShell badge="Partner Program" badgeIcon={<Handshake className="h-3.5 w-3.5 text-cyan-300" aria-hidden="true" />}>
      <div className="space-y-6" style={CANVAS_VARS}>
        {children}
      </div>
    </LaunchPadShell>
  );
}

// ── Signed out ──────────────────────────────────────────

const SIGN_IN_ERRORS: Record<string, string> = {
  expired: "That sign-in link has expired or was already used. Enter your email for a new one.",
  busy: "Too many tries. Wait a few minutes, then ask for a new link.",
};

export function PartnerSignIn({ error }: { error: string | null }) {
  const [email, setEmail] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "sent">("idle");
  const [problem, setProblem] = useState<string | null>(error ? (SIGN_IN_ERRORS[error] ?? null) : null);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    setState("sending");
    setProblem(null);
    try {
      const r = await fetch("/api/partner/auth/send-link", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email }) });
      const d = (await r.json().catch(() => ({}))) as { error?: string };
      if (!r.ok) {
        setProblem(d.error ?? "Something went wrong. Try again.");
        setState("idle");
        return;
      }
      setState("sent");
    } catch {
      setProblem("Couldn't reach Nexli. Check your connection and try again.");
      setState("idle");
    }
  }

  return (
    <Shell>
      <Surface className="mx-auto max-w-md p-6 sm:p-8">
        <h1 className="text-2xl font-extrabold tracking-tight text-white sm:text-3xl" style={SYNE}>
          Your partner page
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-neutral-300">See everyone who came through your link and every payout. Enter the email Nexli has for you and we&apos;ll email you a sign-in link.</p>
        {state === "sent" ? (
          <Notice tone="success" className="mt-5" title="Check your email">
            If {email} is a Nexli partner, a sign-in link is on its way. It works once, for 30 minutes.
          </Notice>
        ) : (
          <form onSubmit={send} className="mt-5 space-y-3">
            <label className="block">
              <span className={labelCls}>Email</span>
              <input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className={`${FIELD} mt-1.5`} placeholder="you@example.com" />
            </label>
            {problem && <Notice tone="error">{problem}</Notice>}
            <Button type="submit" busy={state === "sending"} className="w-full">
              <Mail className="h-4 w-4" aria-hidden="true" /> Email me a sign-in link
            </Button>
          </form>
        )}
      </Surface>
      <HowItWorks />
    </Shell>
  );
}

// ── Signed in ───────────────────────────────────────────

export function PartnerHome({ data }: { data: PartnerDashboard }) {
  const router = useRouter();
  const { partner, stats } = data;
  const ready = partner.termsAccepted;

  async function signOut() {
    await fetch("/api/partner/auth/sign-out", { method: "POST" }).catch(() => null);
    router.refresh();
  }

  return (
    <Shell>
      <section className="space-y-2">
        <h1 className="text-3xl font-extrabold tracking-tight text-white sm:text-4xl" style={SYNE}>
          Hi {partner.firstName}
        </h1>
        <p className="max-w-2xl text-sm leading-relaxed text-neutral-300 sm:text-base">
          Every CPA firm you send that becomes a Digital Rainmaker client earns you <span className="font-bold text-white">{usd0(PARTNER.TOTAL_CENTS)}</span>: {usd0(PARTNER.MONTHLY_CENTS)} as each of their first {PARTNER.MONTHS} monthly payments clears, or all of it at once if they prepay.
        </p>
      </section>

      {!ready ? <TermsCard name={partner.name} onDone={() => router.refresh()} /> : <LinkCard link={partner.link} />}
      {ready && !partner.hasW9 && <W9Card onDone={() => router.refresh()} />}

      <KpiGrid cols={3}>
        <KpiTile label="Clicks on your link" value={stats.clicks.toLocaleString("en-US")} />
        <KpiTile label="People you sent" value={stats.leads} tone={stats.leads > 0 ? "blue" : "neutral"} />
        <KpiTile label="Clients" value={stats.clients} tone={stats.clients > 0 ? "green" : "neutral"} />
        <KpiTile label="Earned" value={money(stats.earnedCents)} tone={stats.earnedCents > 0 ? "green" : "neutral"} />
        <KpiTile label="Paid to you" value={money(stats.paidCents)} />
        <KpiTile label="Coming to you" value={money(stats.comingCents)} tone={stats.comingCents > 0 ? "amber" : "neutral"} />
      </KpiGrid>

      <Surface className="p-4 sm:p-5">
        <h2 className="text-lg font-bold text-white" style={SYNE}>
          People you sent
        </h2>
        {data.referrals.length === 0 ? (
          <p className="mt-2 text-sm text-neutral-400">No one yet. When someone fills in a form or books a call on nexli.net after tapping your link, they show up here.</p>
        ) : (
          <ul className="mt-3 divide-y divide-white/5">
            {data.referrals.map((r) => (
              <ReferralItem key={r.key} r={r} />
            ))}
          </ul>
        )}
      </Surface>

      <Surface className="p-4 sm:p-5">
        <h2 className="text-lg font-bold text-white" style={SYNE}>
          Payouts
        </h2>
        {data.payouts.length === 0 ? (
          <p className="mt-2 text-sm text-neutral-400">Your first payout shows up here as soon as a client you sent makes their first payment.</p>
        ) : (
          <ul className="mt-3 divide-y divide-white/5">
            {data.payouts.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                <div className="min-w-0">
                  <div className="truncate text-sm font-semibold text-white">{p.clientName}</div>
                  <div className="text-xs text-neutral-400">
                    {p.label} · client paid {day(p.clientPaidAt)}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-sm font-bold text-white" style={NUM_FONT}>
                    {money(p.amountCents)}
                  </span>
                  {p.status === "paid" ? (
                    <Chip tone="green" size="xs" icon={<Check className="h-2.5 w-2.5" aria-hidden="true" />}>
                      Paid {day(p.paidAt)}
                    </Chip>
                  ) : (
                    <Chip tone="amber" size="xs">
                      Coming by {day(p.dueBy)}
                    </Chip>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
        {ready && (
          <p className="mt-3 text-xs leading-relaxed text-neutral-400">
            Nexli pays by bank transfer from its bank, Mercury. Before your first payout you&apos;ll get a secure email from Mercury asking where to send it; Nexli never asks for bank details by email or text.
            {partner.hasW9 ? " Your W-9 is on file." : ""}
          </p>
        )}
      </Surface>

      <HowItWorks />

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/5 pt-5 text-xs text-neutral-400">
        <span>
          Signed in as {partner.email} · Questions?{" "}
          <a href="mailto:mail@nexli.net" className="text-cyan-300 hover:underline">
            mail@nexli.net
          </a>
        </span>
        <button type="button" onClick={signOut} className="inline-flex min-h-9 items-center gap-1.5 rounded-full px-3 font-semibold text-neutral-300 hover:bg-white/5 hover:text-white">
          <LogOut className="h-3.5 w-3.5" aria-hidden="true" /> Sign out
        </button>
      </div>
    </Shell>
  );
}

const STAGE: Record<ReferralRow["stage"], { label: string; tone: Tone }> = {
  lead: { label: "Signed up", tone: "blue" },
  call: { label: "Talking with Nexli", tone: "violet" },
  client: { label: "Client", tone: "green" },
  lost: { label: "Not a fit", tone: "neutral" },
};

function ReferralItem({ r }: { r: ReferralRow }) {
  const s = STAGE[r.stage];
  return (
    <li className="py-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="truncate text-sm font-semibold text-white">{r.name}</div>
          <div className="truncate text-xs text-neutral-400">
            {r.firm ? `${r.firm} · ` : ""}since {day(r.since)}
          </div>
        </div>
        <Chip tone={s.tone} size="xs">
          {s.label}
        </Chip>
      </div>
      {r.stage === "client" && (
        <div className="mt-2.5">
          <div className="flex gap-1" aria-hidden="true">
            {Array.from({ length: PARTNER.MONTHS }, (_, i) => (
              <span key={i} className={`h-1.5 flex-1 rounded-full ${i < r.monthsCleared ? "bg-emerald-400" : "bg-white/10"}`} />
            ))}
          </div>
          <div className="mt-1.5 text-xs text-neutral-300" style={NUM_FONT}>
            {r.prepaid ? "Prepaid all six months" : `${r.monthsCleared} of ${PARTNER.MONTHS} months paid`} · {money(r.earnedCents)} earned
            {r.paidCents < r.earnedCents ? ` · ${money(r.earnedCents - r.paidCents)} coming` : ""}
          </div>
        </div>
      )}
    </li>
  );
}

function HowItWorks() {
  const steps = [
    { n: "1", title: "Share your link", body: "Send it to CPA firm owners you know, or post it. Say that Nexli pays you if they become a client." },
    { n: "2", title: "They talk with Nexli", body: "They book a call on nexli.net. You see them here as soon as they sign up." },
    {
      n: "3",
      title: `You earn ${usd0(PARTNER.TOTAL_CENTS)}`,
      body: `${usd0(PARTNER.MONTHLY_CENTS)} after each of their first ${PARTNER.MONTHS} monthly payments clears, paid by the ${PARTNER.PAY_BY_DAY}th of the next month. All ${usd0(PARTNER.TOTAL_CENTS)} at once if they prepay. If they stop paying, the payouts stop too.`,
    },
  ];
  return (
    <Surface className="p-4 sm:p-5">
      <h2 className="text-lg font-bold text-white" style={SYNE}>
        How it works
      </h2>
      <ol className="mt-3 grid gap-3 sm:grid-cols-3">
        {steps.map((s) => (
          <li key={s.n} className="rounded-xl border border-white/5 bg-black/20 p-3.5">
            <div className="flex items-center gap-2">
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-cyan-500/15 text-xs font-bold text-cyan-200" style={BIG_NUM}>
                {s.n}
              </span>
              <span className="text-sm font-bold text-white">{s.title}</span>
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-neutral-300">{s.body}</p>
          </li>
        ))}
      </ol>
    </Surface>
  );
}

// ── Getting set up ──────────────────────────────────────

function TermsCard({ name, onDone }: { name: string; onDone: () => void }) {
  const [agree, setAgree] = useState(false);
  const [signed, setSigned] = useState(name);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function accept() {
    setBusy(true);
    setError(null);
    try {
      const r = await fetch("/api/partner/terms", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ agree, name: signed }) });
      const d = (await r.json().catch(() => ({}))) as { error?: string };
      if (!r.ok) {
        setError(d.error ?? "Couldn't save. Try again.");
        return;
      }
      onDone();
    } catch {
      setError("Couldn't reach Nexli. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Surface className="border-cyan-400/25 p-4 sm:p-5">
      <div className={labelCls}>Step 1 of 2</div>
      <h2 className="mt-1 text-lg font-bold text-white" style={SYNE}>
        The partner terms
      </h2>
      <p className="mt-1 text-sm text-neutral-300">Read and sign these to get your link.</p>
      <div className="mt-4 max-h-80 space-y-4 overflow-y-auto rounded-xl border border-white/5 bg-black/30 p-4">
        {PARTNER_TERMS.map((t, i) => (
          <div key={t.heading}>
            <div className="text-sm font-bold text-white">
              {i + 1}. {t.heading}
            </div>
            <p className="mt-1 text-[13px] leading-relaxed text-neutral-300">{t.body}</p>
          </div>
        ))}
      </div>
      <label className="mt-4 flex min-h-11 items-start gap-3 text-sm text-neutral-200">
        <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} className="mt-1 h-4 w-4 shrink-0 accent-cyan-500" />
        <span>I agree to the Nexli Partner Program terms above.</span>
      </label>
      <label className="mt-2 block">
        <span className={labelCls}>Type your full name to sign</span>
        <input value={signed} onChange={(e) => setSigned(e.target.value)} autoComplete="name" className={`${FIELD} mt-1.5`} />
      </label>
      {error && (
        <Notice tone="error" className="mt-3">
          {error}
        </Notice>
      )}
      <Button className="mt-4 w-full sm:w-auto" busy={busy} disabled={!agree || signed.trim().length < 2} onClick={accept}>
        <Check className="h-4 w-4" aria-hidden="true" /> Agree and sign
      </Button>
    </Surface>
  );
}

const noSubscribe = () => () => {};

function disclosureMessage(link: string) {
  return `I want to introduce you to Nexli. They build CPA firms a complete system for winning new clients: Meta ads, a funnel, a branded client portal and the automations behind it. Take a look: ${link}\n\n(Full disclosure: Nexli pays me if your firm becomes a client.)`;
}

function LinkCard({ link }: { link: string }) {
  const [copied, setCopied] = useState(false);
  const message = disclosureMessage(link);
  // The phone share sheet, where the browser has one (read after hydration, so server and browser agree).
  const canShare = useSyncExternalStore(noSubscribe, () => typeof navigator.share === "function", () => false);

  async function copyMessage() {
    try {
      await navigator.clipboard.writeText(message);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      /* clipboard blocked */
    }
  }

  return (
    <Surface className="border-cyan-400/25 bg-gradient-to-br from-blue-600/[0.14] via-transparent to-cyan-500/[0.08] p-4 sm:p-5">
      <h2 className="text-lg font-bold text-white" style={SYNE}>
        Your link
      </h2>
      <p className="mt-1 text-sm text-neutral-300">It opens nexli.net and tells Nexli you sent them.</p>
      <CopyField className="mt-3" value={link} />
      <div className="mt-4 rounded-xl border border-white/5 bg-black/25 p-3.5">
        <div className={labelCls}>A message you can send</div>
        <p className="mt-1.5 whitespace-pre-line text-[13px] leading-relaxed text-neutral-200">{message}</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" onClick={copyMessage}>
            {copied ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : <FileText className="h-3.5 w-3.5" aria-hidden="true" />}
            {copied ? "Copied" : "Copy message"}
          </Button>
          {canShare && (
            <Button size="sm" variant="secondary" onClick={() => navigator.share({ text: message }).catch(() => null)}>
              <Share2 className="h-3.5 w-3.5" aria-hidden="true" /> Share
            </Button>
          )}
          <a href={`sms:?&body=${encodeURIComponent(message)}`} className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-white/10 bg-white/5 px-4 text-xs font-semibold text-neutral-200 hover:bg-white/10 hover:text-white">
            <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" /> Text it
          </a>
          <a
            href={`mailto:?subject=${encodeURIComponent("An introduction: Nexli")}&body=${encodeURIComponent(message)}`}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-white/10 bg-white/5 px-4 text-xs font-semibold text-neutral-200 hover:bg-white/10 hover:text-white"
          >
            <Mail className="h-3.5 w-3.5" aria-hidden="true" /> Email it
          </a>
        </div>
      </div>
      <p className="mt-3 text-xs leading-relaxed text-neutral-400">Wherever you share it, say that Nexli pays you if they become a client. The message above already does.</p>
    </Surface>
  );
}

let storage: ReturnType<typeof createClient> | null = null;
function storageClient() {
  if (!storage) {
    storage = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, { auth: { persistSession: false, autoRefreshToken: false } });
  }
  return storage;
}

function W9Card({ onDone }: { onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function upload(file: File) {
    setBusy(true);
    setError(null);
    try {
      const type = file.type || (file.name.toLowerCase().endsWith(".pdf") ? "application/pdf" : "");
      const t = await fetch("/api/partner/w9", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "target", type, size: file.size }) });
      const target = (await t.json().catch(() => ({}))) as { path?: string; token?: string; error?: string };
      if (!t.ok || !target.path || !target.token) throw new Error(target.error ?? "Couldn't start the upload.");
      const { error: upErr } = await storageClient().storage.from("documents").uploadToSignedUrl(target.path, target.token, file, { contentType: type, upsert: false });
      if (upErr) throw new Error(upErr.message || "The upload didn't finish.");
      const r = await fetch("/api/partner/w9", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "register", path: target.path }) });
      const d = (await r.json().catch(() => ({}))) as { error?: string };
      if (!r.ok) throw new Error(d.error ?? "Couldn't save the W-9.");
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : "The upload didn't work. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Surface className="border-amber-400/25 p-4 sm:p-5">
      <div className={labelCls}>Step 2 of 2</div>
      <h2 className="mt-1 text-lg font-bold text-white" style={SYNE}>
        Upload your W-9
      </h2>
      <p className="mt-1 text-sm leading-relaxed text-neutral-300">
        Nexli needs it before it can pay you (and sends you a 1099 where the law requires). Fill in the IRS form, sign it, and upload it as a PDF or a photo. It&apos;s stored privately and only Nexli can open it.
      </p>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <label className={`inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-full bg-blue-600 px-5 text-sm font-bold text-white shadow-xl shadow-blue-600/20 hover:bg-blue-500 ${busy ? "pointer-events-none opacity-60" : ""}`}>
          <Upload className="h-4 w-4" aria-hidden="true" /> {busy ? "Uploading…" : "Upload my W-9"}
          <input
            type="file"
            accept="application/pdf,image/jpeg,image/png,image/heic,image/heif,.pdf,.heic"
            className="sr-only"
            disabled={busy}
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) void upload(f);
            }}
          />
        </label>
        <a href="https://www.irs.gov/pub/irs-pdf/fw9.pdf" target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-1.5 rounded-full px-3 text-sm font-semibold text-cyan-300 hover:underline">
          <FileText className="h-4 w-4" aria-hidden="true" /> Get a blank W-9 from the IRS
        </a>
      </div>
      {error && (
        <Notice tone="error" className="mt-3">
          {error}
        </Notice>
      )}
    </Surface>
  );
}
