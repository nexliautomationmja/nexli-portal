"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Check, Download, FileText, Handshake, Mail, Pause, Pencil, Play, Plus, RotateCcw, TriangleAlert } from "lucide-react";
import {
  Button,
  Chip,
  CopyField,
  EmptyState,
  FIELD,
  GradientText,
  InfoDisclosure,
  KpiGrid,
  KpiTile,
  MiniStat,
  NUM_FONT,
  Notice,
  PageColumn,
  PageHero,
  RainmakerCanvas,
  Section,
  Sheet,
  Skeleton,
  Surface,
  Toast,
  labelCls,
  useToast,
} from "@/components/rainmaker";
import { PARTNER, PORTAL_ORIGIN, cleanCode, codeFromName, firstNameOf, money, payoutLabel, type PartnerRow, type PayoutRow } from "@/lib/partners/shared";

/**
 * The Partner Program (Dec 9 2026, admin): payouts to send first (each one a
 * referred client's payment that cleared), then every partner with their
 * link and numbers, then what's been paid. Marcel sends each payout from
 * Mercury and taps Paid here; the partner gets an email.
 */

type Data = { partners: PartnerRow[]; payouts: PayoutRow[] };

const usd0 = (cents: number) => `$${Math.round(cents / 100).toLocaleString("en-US")}`;
const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "—");
const todayInput = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

export function PartnersClient() {
  const [data, setData] = useState<Data | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<PartnerRow | null>(null);
  const [paying, setPaying] = useState<PayoutRow | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const { toast, showToast } = useToast();

  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/dashboard/partners");
      const d = (await r.json().catch(() => null)) as Data | null;
      if (!r.ok || !d) throw new Error(String(r.status));
      setData(d);
      setState("ready");
      return true;
    } catch {
      setState((s) => (s === "ready" ? s : "error"));
      return false;
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const partners = useMemo(() => data?.partners ?? [], [data]);
  const payouts = useMemo(() => data?.payouts ?? [], [data]);
  const owed = useMemo(() => payouts.filter((p) => p.status === "owed").sort((a, b) => (a.dueBy ?? "").localeCompare(b.dueBy ?? "")), [payouts]);
  const paid = useMemo(() => payouts.filter((p) => p.status === "paid").sort((a, b) => (b.paidAt ?? "").localeCompare(a.paidAt ?? "")), [payouts]);
  const byId = useMemo(() => new Map(partners.map((p) => [p.id, p])), [partners]);
  const loading = state === "loading";
  const year = new Date().getFullYear();

  async function patch(p: PartnerRow, body: Record<string, unknown>, done: string) {
    setBusy(p.id);
    try {
      const r = await fetch(`/api/dashboard/partners/${p.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const d = (await r.json().catch(() => ({}))) as { error?: string };
      if (!r.ok) {
        showToast(d.error ?? "Couldn't save. Try again.", "error");
        return;
      }
      await load();
      showToast(done, "success");
    } catch {
      showToast("Couldn't reach the portal. Try again.", "error");
    } finally {
      setBusy(null);
    }
  }

  async function undoPaid(p: PayoutRow) {
    if (!confirm(`Move ${money(p.amountCents)} for ${p.clientName} back to "to send"? ${p.partnerName} isn't emailed.`)) return;
    setBusy(p.id);
    try {
      const r = await fetch(`/api/dashboard/partners/payouts/${p.id}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "owed" }) });
      const d = (await r.json().catch(() => ({}))) as { error?: string };
      if (!r.ok) showToast(d.error ?? "Couldn't undo. Try again.", "error");
      else {
        await load();
        showToast("Back in payouts to send");
      }
    } finally {
      setBusy(null);
    }
  }

  return (
    <RainmakerCanvas>
      <PageColumn>
        <PageHero
          pill={{ icon: <Handshake className="h-3 w-3" aria-hidden="true" />, label: "Partner Program" }}
          title={
            <>
              Partners who <GradientText>send clients.</GradientText>
            </>
          }
          sub={`Each partner shares a link to nexli.net. Every firm that comes through it and signs the $10,000/month Digital Rainmaker System earns them ${usd0(PARTNER.TOTAL_CENTS)}: ${usd0(PARTNER.MONTHLY_CENTS)} as each of the client's first ${PARTNER.MONTHS} monthly payments clears, or all of it once a prepayment clears.`}
          actions={
            <Button onClick={() => setAdding(true)}>
              <Plus className="h-4 w-4" aria-hidden="true" /> Add a partner
            </Button>
          }
        />

        {state === "error" && (
          <Notice tone="error" title="The partners didn't load" action={<Button size="sm" variant="secondary" onClick={() => { setState("loading"); void load(); }}>Try again</Button>}>
            Check your connection and try again.
          </Notice>
        )}

        <Section id="numbers" eyebrow="Partner Program" title="Where it stands">
          <KpiGrid>
            <KpiTile label="Partners" value={partners.filter((p) => p.status === "active").length} loading={loading} />
            <KpiTile label="People sent" value={partners.reduce((s, p) => s + p.leads, 0)} tone="blue" loading={loading} sub={`${partners.reduce((s, p) => s + p.clicks, 0).toLocaleString("en-US")} clicks on their links`} />
            <KpiTile
              label="To send now"
              value={money(owed.reduce((s, p) => s + p.amountCents, 0))}
              tone={owed.length > 0 ? "amber" : "neutral"}
              loading={loading}
              sub={owed.length > 0 ? `${owed.length} payout${owed.length === 1 ? "" : "s"}` : "nothing owed"}
            />
            <KpiTile label={`Paid in ${year}`} value={money(partners.reduce((s, p) => s + p.paidThisYearCents, 0))} loading={loading} sub={`${partners.reduce((s, p) => s + p.clients, 0)} referred clients`} />
          </KpiGrid>
        </Section>

        <Section id="to-pay" eyebrow="Payouts" title="To send" sub="Each one is a referred client's payment that cleared. Send it from Mercury, then tap Paid: the partner gets an email.">
          {loading ? (
            <Skeleton className="h-24 rounded-2xl" />
          ) : owed.length === 0 ? (
            <Surface className="p-5 text-sm text-neutral-400">Nothing to send. A payout shows up here (with a bell and an email to you) the moment a referred client&apos;s payment clears.</Surface>
          ) : (
            <Surface className="divide-y divide-white/5">
              {owed.map((p) => {
                const partner = byId.get(p.partnerId);
                const late = p.dueBy ? new Date(p.dueBy).getTime() < Date.now() : false;
                return (
                  <div key={p.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
                    <div className="min-w-0">
                      <div className="text-sm font-bold text-white">
                        {money(p.amountCents)} to {p.partnerName}
                      </div>
                      <div className="text-xs text-neutral-400">
                        {p.clientName} · {payoutLabel(p.kind, p.slot)} · client paid {day(p.clientPaidAt)}
                      </div>
                      <div className="mt-1 flex flex-wrap gap-1.5">
                        <Chip size="xs" tone={late ? "red" : "amber"}>
                          {late ? "Late: was due" : "Send by"} {day(p.dueBy)}
                        </Chip>
                        {partner && !partner.hasW9 && (
                          <Chip size="xs" tone="red" icon={<TriangleAlert className="h-2.5 w-2.5" aria-hidden="true" />}>
                            No W-9 yet
                          </Chip>
                        )}
                      </div>
                    </div>
                    <Button size="sm" onClick={() => setPaying(p)}>
                      <Check className="h-3.5 w-3.5" aria-hidden="true" /> Paid
                    </Button>
                  </div>
                );
              })}
            </Surface>
          )}
        </Section>

        <Section id="partners" eyebrow="Partners" title="Your partners" sub="Their link, how far they've got, and what they've earned.">
          {loading ? (
            <Skeleton className="h-40 rounded-2xl" />
          ) : partners.length === 0 ? (
            <EmptyState
              icon={<Handshake className="h-6 w-6" aria-hidden="true" />}
              title="No partners yet"
              body="Add someone who knows CPA firm owners. They get an email with their link and a page that shows everyone they send and every payout."
              action={
                <Button onClick={() => setAdding(true)}>
                  <Plus className="h-4 w-4" aria-hidden="true" /> Add a partner
                </Button>
              }
            />
          ) : (
            <div className="grid gap-4 lg:grid-cols-2">
              {partners.map((p) => (
                <PartnerCard key={p.id} p={p} busy={busy === p.id} year={year} onEdit={() => setEditing(p)} onPatch={(body, done) => patch(p, body, done)} />
              ))}
            </div>
          )}
        </Section>

        {paid.length > 0 && (
          <Section id="paid" eyebrow="Payouts" title="Paid" right={<a href={`/api/dashboard/partners/export?year=${year}`} className="inline-flex min-h-9 items-center gap-1.5 text-xs font-semibold text-cyan-300 hover:underline"><Download className="h-3.5 w-3.5" aria-hidden="true" /> {year} totals for 1099s</a>}>
            <Surface className="divide-y divide-white/5">
              {paid.map((p) => (
                <div key={p.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-white">
                      {money(p.amountCents)} to {p.partnerName}
                    </div>
                    <div className="text-xs text-neutral-400">
                      {p.clientName} · {payoutLabel(p.kind, p.slot)} · paid {day(p.paidAt)}
                      {p.paidNote ? ` · ${p.paidNote}` : ""}
                    </div>
                  </div>
                  <button type="button" disabled={busy === p.id} onClick={() => undoPaid(p)} className="inline-flex min-h-9 items-center gap-1.5 rounded-full px-3 text-xs font-semibold text-neutral-400 hover:bg-white/5 hover:text-white disabled:opacity-50">
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" /> Undo
                  </button>
                </div>
              ))}
            </Surface>
          </Section>
        )}

        <Section id="how" eyebrow="How it works" title="How a partner gets credit">
          <Surface className="space-y-3 p-4 text-sm leading-relaxed text-neutral-300 sm:p-5">
            <p>
              A partner&apos;s link (portal.nexli.net/p/their-name) counts the click and opens nexli.net with their code. nexli.net saves it on every form and booking, and the portal matches it to the Pipeline lead. The lead&apos;s card then says <span className="font-semibold text-emerald-200">Referred by</span> them. You can also pick the partner on any Pipeline card by hand, for introductions that didn&apos;t come through the link.
            </p>
            <p>
              Payouts are worked out from the client&apos;s paid invoices on the $10,000/month letter: the first {PARTNER.MONTHS} monthly fees earn {usd0(PARTNER.MONTHLY_CENTS)} each, a paid prepayment earns {usd0(PARTNER.TOTAL_CENTS)}. Renewals, performance pay, Enterprise and the previous pricing earn nothing. If a client&apos;s payment is voided or refunded before you&apos;ve paid the partner, its payout drops off.
            </p>
            <InfoDisclosure summary="Until nexli.net keeps partner codes for 90 days">
              nexli.net saves where a visitor came from the first time and keeps it 30 days, but a later Facebook ad click replaces it, and someone who visited before keeps their old source. Until the site keeps the partner code on its own (a site change, listed for your site session), a referral that slips through can be credited by hand on its Pipeline card.
            </InfoDisclosure>
          </Surface>
        </Section>
      </PageColumn>

      {adding && <PartnerSheet onClose={() => setAdding(false)} onSaved={async (msg) => { setAdding(false); await load(); showToast(msg, "success"); }} />}
      {editing && <PartnerSheet partner={editing} onClose={() => setEditing(null)} onSaved={async (msg) => { setEditing(null); await load(); showToast(msg, "success"); }} />}
      {paying && <PaySheet payout={paying} partner={byId.get(paying.partnerId) ?? null} onClose={() => setPaying(null)} onSaved={async (msg) => { setPaying(null); await load(); showToast(msg, "success"); }} />}
      <Toast toast={toast} />
    </RainmakerCanvas>
  );
}

function PartnerCard({ p, busy, year, onEdit, onPatch }: { p: PartnerRow; busy: boolean; year: number; onEdit: () => void; onPatch: (body: Record<string, unknown>, done: string) => void }) {
  const paused = p.status === "paused";
  return (
    <Surface className={`space-y-4 p-4 sm:p-5 ${paused ? "opacity-70" : ""}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="truncate text-base font-bold text-white">{p.name}</div>
          <div className="truncate text-xs text-neutral-400">{[p.company, p.email, p.phone].filter(Boolean).join(" · ")}</div>
        </div>
        {paused ? <Chip size="xs">Paused</Chip> : <Chip size="xs" tone="green">Active</Chip>}
      </div>

      <div className="flex flex-wrap gap-1.5">
        {p.termsAcceptedAt ? (
          <Chip size="xs" tone="green" icon={<Check className="h-2.5 w-2.5" aria-hidden="true" />}>
            Terms signed {day(p.termsAcceptedAt)}
          </Chip>
        ) : (
          <Chip size="xs" tone="amber">
            Terms not signed yet
          </Chip>
        )}
        {p.hasW9 ? (
          <a href={`/api/dashboard/partners/${p.id}/w9`} target="_blank" rel="noopener noreferrer">
            <Chip size="xs" tone="green" icon={<FileText className="h-2.5 w-2.5" aria-hidden="true" />}>
              W-9 on file · view
            </Chip>
          </a>
        ) : (
          <Chip size="xs" tone="amber">
            No W-9 yet
          </Chip>
        )}
        <Chip size="xs">{p.lastLoginAt ? `Last signed in ${day(p.lastLoginAt)}` : p.invitedAt ? `Invited ${day(p.invitedAt)}` : "Not invited yet"}</Chip>
      </div>

      <CopyField label="Their link" value={p.link} />

      <div className="grid grid-cols-3 gap-3 sm:grid-cols-6">
        <MiniStat label="Clicks" value={p.clicks.toLocaleString("en-US")} />
        <MiniStat label="People" value={p.leads} />
        <MiniStat label="Clients" value={p.clients} tone={p.clients > 0 ? "green" : "neutral"} />
        <MiniStat label="To send" value={money(p.owedCents)} tone={p.owedCents > 0 ? "amber" : "neutral"} />
        <MiniStat label="Paid" value={money(p.paidCents)} />
        <MiniStat label={`Paid ${year}`} value={money(p.paidThisYearCents)} />
      </div>

      {p.notes && <p className="text-xs leading-relaxed text-neutral-400">{p.notes}</p>}

      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="secondary" disabled={busy} onClick={onEdit}>
          <Pencil className="h-3.5 w-3.5" aria-hidden="true" /> Edit
        </Button>
        {!paused && (
          <Button size="sm" variant="secondary" busy={busy} onClick={() => onPatch({ invite: true }, `Invite sent to ${p.email}`)}>
            <Mail className="h-3.5 w-3.5" aria-hidden="true" /> {p.invitedAt ? "Resend invite" : "Send invite"}
          </Button>
        )}
        <Button
          size="sm"
          variant="secondary"
          disabled={busy}
          onClick={() => {
            if (!paused && !confirm(`Pause ${p.name}? Their link stops crediting them and they can't sign in. Payouts already earned still show here.`)) return;
            onPatch({ status: paused ? "active" : "paused" }, paused ? `${p.name} is active again` : `${p.name} is paused`);
          }}
        >
          {paused ? <Play className="h-3.5 w-3.5" aria-hidden="true" /> : <Pause className="h-3.5 w-3.5" aria-hidden="true" />} {paused ? "Resume" : "Pause"}
        </Button>
      </div>
    </Surface>
  );
}

function PartnerSheet({ partner, onClose, onSaved }: { partner?: PartnerRow; onClose: () => void; onSaved: (msg: string) => void }) {
  const [form, setForm] = useState({
    name: partner?.name ?? "",
    email: partner?.email ?? "",
    phone: partner?.phone ?? "",
    company: partner?.company ?? "",
    code: partner?.code ?? "",
    notes: partner?.notes ?? "",
  });
  const [codeTouched, setCodeTouched] = useState(Boolean(partner));
  const [invite, setInvite] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const code = codeTouched ? form.code : codeFromName(form.name);
  const preview = cleanCode(code);
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const body = { ...form, code: codeTouched ? form.code : "", ...(partner ? {} : { invite }) };
      const r = await fetch(partner ? `/api/dashboard/partners/${partner.id}` : "/api/dashboard/partners", {
        method: partner ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const d = (await r.json().catch(() => ({}))) as { error?: string; invited?: boolean; inviteError?: string | null };
      if (!r.ok) {
        setError(d.error ?? "Couldn't save. Try again.");
        return;
      }
      if (d.inviteError) {
        setError(d.inviteError);
        return;
      }
      onSaved(partner ? "Saved" : d.invited ? `${form.name} added and emailed their link` : `${form.name} added`);
    } catch {
      setError("Couldn't reach the portal. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet
      open
      onClose={onClose}
      size="md"
      title={partner ? `Edit ${partner.name}` : "Add a partner"}
      sub={partner ? undefined : "They get an email with their link and a sign-in to their partner page."}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button busy={busy} disabled={!form.name.trim() || !form.email.trim()} onClick={save}>
            {partner ? "Save" : invite ? "Add and email them" : "Add partner"}
          </Button>
        </div>
      }
    >
      <div className="space-y-3">
        {(
          [
            ["name", "Name", "name", "text"],
            ["email", "Email (how they sign in)", "email", "email"],
            ["phone", "Phone (optional)", "tel", "tel"],
            ["company", "Company (optional)", "organization", "text"],
          ] as const
        ).map(([k, label, auto, type]) => (
          <label key={k} className="block">
            <span className={labelCls}>{label}</span>
            <input type={type} autoComplete={auto} value={form[k]} onChange={set(k)} className={`${FIELD} mt-1.5`} />
          </label>
        ))}
        <label className="block">
          <span className={labelCls}>Link name</span>
          <input
            value={code}
            onChange={(e) => {
              setCodeTouched(true);
              setForm((f) => ({ ...f, code: e.target.value }));
            }}
            className={`${FIELD} mt-1.5 font-mono`}
            placeholder="janesmith"
          />
          <span className="mt-1.5 block text-[11px] text-neutral-400" style={NUM_FONT}>
            {preview ? `${PORTAL_ORIGIN}/p/${preview}` : "3–24 letters, numbers or dashes"}
            {partner && preview && preview !== partner.code ? " · the old link stops crediting them" : ""}
          </span>
        </label>
        <label className="block">
          <span className={labelCls}>Notes (only you see these)</span>
          <textarea rows={2} value={form.notes} onChange={set("notes")} className={`${FIELD} mt-1.5`} />
        </label>
        {!partner && (
          <label className="flex min-h-11 items-center gap-3 text-sm text-neutral-200">
            <input type="checkbox" checked={invite} onChange={(e) => setInvite(e.target.checked)} className="h-4 w-4 accent-cyan-500" />
            Email {form.name.trim() ? firstNameOf(form.name) : "them"} their link and a sign-in now
          </label>
        )}
        {error && <Notice tone="error">{error}</Notice>}
      </div>
    </Sheet>
  );
}

function PaySheet({ payout, partner, onClose, onSaved }: { payout: PayoutRow; partner: PartnerRow | null; onClose: () => void; onSaved: (msg: string) => void }) {
  const [date, setDate] = useState(todayInput);
  const [note, setNote] = useState("");
  const [notify, setNotify] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const first = firstNameOf(payout.partnerName);

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const r = await fetch(`/api/dashboard/partners/payouts/${payout.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "paid", paidAt: `${date}T12:00:00`, note, notify }),
      });
      const d = (await r.json().catch(() => ({}))) as { error?: string };
      if (!r.ok) {
        setError(d.error ?? "Couldn't save. Try again.");
        return;
      }
      onSaved(notify ? `Marked paid · ${first} was emailed` : "Marked paid");
    } catch {
      setError("Couldn't reach the portal. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet
      open
      onClose={onClose}
      size="md"
      title={`${money(payout.amountCents)} to ${payout.partnerName}`}
      sub={`${payout.clientName} · ${payoutLabel(payout.kind, payout.slot)}`}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button busy={busy} onClick={save}>
            <Check className="h-4 w-4" aria-hidden="true" /> Mark as paid
          </Button>
        </div>
      }
    >
      <div className="space-y-3">
        <p className="text-sm leading-relaxed text-neutral-300">Send {money(payout.amountCents)} to {payout.partnerName} from Mercury first, then record it here.</p>
        {partner && !partner.hasW9 && (
          <Notice tone="warn" title="No W-9 on file">
            You can still mark it paid, but you&apos;ll need {first}&apos;s W-9 for their 1099. It&apos;s on their partner page.
          </Notice>
        )}
        <label className="block">
          <span className={labelCls}>Date you sent it</span>
          <input type="date" value={date} max={todayInput()} onChange={(e) => setDate(e.target.value)} className={`${FIELD} mt-1.5`} />
        </label>
        <label className="block">
          <span className={labelCls}>Mercury reference (optional)</span>
          <input value={note} onChange={(e) => setNote(e.target.value)} className={`${FIELD} mt-1.5`} placeholder="e.g. the transfer's memo or ID" />
        </label>
        <label className="flex min-h-11 items-center gap-3 text-sm text-neutral-200">
          <input type="checkbox" checked={notify} onChange={(e) => setNotify(e.target.checked)} className="h-4 w-4 accent-cyan-500" />
          Email {first} that it&apos;s on its way
        </label>
        {error && <Notice tone="error">{error}</Notice>}
      </div>
    </Sheet>
  );
}
