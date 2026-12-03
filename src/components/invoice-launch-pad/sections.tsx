"use client";

// ─── Invoice pay page sections (Launch Pad visual system) ──
// Presentational only — shared by the live pay page for invoices Nexli
// issues (/invoice/[token] → invoice-launch-pad-client.tsx) and the design
// preview (/invoice/preview). Dual pricing framing: the listed amount is the
// bank transfer (ACH) price; card payments are charged at the card price.

import { useState } from "react";
import { SETUP_SCOPE } from "@/lib/drs-pricing";
import {
  ACCENT,
  SYNE,
  CTA_CLASSES,
  SECONDARY_BTN,
  labelCls,
  Icon,
  PATHS,
  LpCard,
  IconChip,
  Pill,
  ShimmerCard,
  NexliLegalFooter,
} from "@/components/launch-pad";
import { NUM_FONT, READ_FONT } from "@/components/engagement-launch-pad/styles";
import { INVOICE_PATHS as P } from "./icons";
import { fmtDay, fmtLongDay, money } from "./format";
import type { BankRemit, BillingType, HeroStatus, InvoiceKind, InvoiceLine, InvoiceStatement, PayMethod } from "./types";

const BILLING_PILL: Record<BillingType, { label: string; cls: string }> = {
  one_time: { label: "One-time", cls: "bg-white/5 text-neutral-300 border border-white/10" },
  monthly: { label: "Monthly", cls: ACCENT.blue.badgeDone },
  yearly: { label: "Yearly", cls: ACCENT.violet.badgeDone },
};

// ─── Card header ───────────────────────────────────────────

export function CardHeader({
  accent,
  icon,
  title,
  sub,
}: {
  accent: "blue" | "violet" | "emerald";
  icon: React.ReactNode;
  title: string;
  sub?: string;
}) {
  return (
    <div className="flex items-center gap-3">
      <IconChip accent={accent}>
        <Icon d={icon} size={22} className={ACCENT[accent].icon} />
      </IconChip>
      <div className="min-w-0">
        <h2 className="text-base sm:text-lg font-bold text-white" style={SYNE}>
          {title}
        </h2>
        {sub && <p className="text-sm text-neutral-400 mt-0.5">{sub}</p>}
      </div>
    </div>
  );
}

// ─── Hero ──────────────────────────────────────────────────

export function InvoiceHero({
  invoiceNumber,
  firstName,
  from,
  issued,
  due,
  billedTo,
  amountLabel,
  amountCents,
  currency,
  status,
}: {
  invoiceNumber: string;
  firstName: string;
  from: string;
  issued: Date;
  due: Date;
  billedTo: string | null;
  amountLabel: string;
  amountCents: number;
  currency?: string;
  status: HeroStatus;
}) {
  return (
    <section className="lp-card" style={{ animationDelay: "0.05s" }}>
      <div className="flex flex-col sm:flex-row sm:items-end gap-6">
        <div className="flex-1 min-w-0">
          <p className="text-[10px] font-black uppercase tracking-[0.2em] text-neutral-400">
            Invoice <span style={NUM_FONT}>{invoiceNumber}</span>
          </p>
          <h1
            className="text-3xl sm:text-4xl font-bold tracking-tight text-white mt-1"
            style={SYNE}
          >
            {firstName ? (
              <>
                Hi{" "}
                <span className="text-transparent bg-clip-text bg-gradient-to-r from-blue-500 via-violet-500 to-cyan-500">
                  {firstName}
                </span>
                , here&apos;s your invoice
              </>
            ) : (
              <>
                Here&apos;s your{" "}
                <span className="text-transparent bg-clip-text bg-gradient-to-r from-blue-500 via-violet-500 to-cyan-500">
                  invoice
                </span>
              </>
            )}
          </h1>
          <p className="text-sm mt-3 leading-relaxed text-neutral-300" style={READ_FONT}>
            From <span className="font-semibold text-white">{from}</span> · Issued{" "}
            <span style={NUM_FONT}>{fmtDay(issued)}</span> · Due{" "}
            <span style={NUM_FONT}>{fmtDay(due)}</span>
          </p>
          {billedTo && (
            <p className="text-xs mt-1 text-neutral-400" style={READ_FONT}>
              Billed to {billedTo}
            </p>
          )}
        </div>
        <div className="sm:text-right sm:shrink-0 min-w-0">
          <p className={labelCls}>{amountLabel}</p>
          <p className="text-4xl sm:text-5xl font-extrabold text-white leading-none" style={NUM_FONT}>
            {money(amountCents, currency)}
          </p>
          <div className="mt-3">
            {status.kind === "due" && <Pill tone="warn">Due {fmtDay(status.due)}</Pill>}
            {status.kind === "overdue" && (
              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-rose-500/20 text-rose-300 border border-rose-500/30">
                <span style={NUM_FONT}>{status.days}</span>&nbsp;{status.days === 1 ? "day" : "days"} overdue
              </span>
            )}
            {status.kind === "processing" && <Pill tone="warn">Processing</Pill>}
            {status.kind === "paid" && (
              <Pill tone="done" accent="emerald">
                Paid {fmtDay(status.paidOn)} ✓
              </Pill>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

// ─── Paid receipt ──────────────────────────────────────────

export function PaidReceipt({
  paidOn,
  amountCents,
  methodLabel,
  currency,
  action,
  footnote,
}: {
  paidOn: Date;
  amountCents: number;
  methodLabel: string;
  currency?: string;
  /** Optional button row (e.g. print / download receipt). */
  action?: React.ReactNode;
  footnote?: React.ReactNode;
}) {
  return (
    <ShimmerCard className="lp-card">
      <div className="text-3xl mb-1">🎉</div>
      <h2 className="text-xl font-bold text-white" style={SYNE}>
        Payment received — thank you
      </h2>
      <dl className="mt-4 grid grid-cols-1 sm:grid-cols-3 gap-3 text-left sm:text-center">
        <ReceiptStat label="Paid on" value={fmtLongDay(paidOn)} />
        <ReceiptStat label="Amount" value={money(amountCents, currency)} />
        <ReceiptStat label="Method" value={methodLabel} words />
      </dl>
      {action && <div className="mt-5 flex justify-center">{action}</div>}
      {footnote}
    </ShimmerCard>
  );
}

function ReceiptStat({ label, value, words }: { label: string; value: string; words?: boolean }) {
  return (
    <div className="rounded-xl px-4 py-3 bg-white/5 border border-white/10">
      <dt className="text-[10px] font-black uppercase tracking-[0.2em] text-neutral-500">{label}</dt>
      <dd className="text-sm font-bold text-white mt-0.5" style={words ? READ_FONT : NUM_FONT}>
        {value}
      </dd>
    </div>
  );
}

/** Receipt action button (download / print). */
export function ReceiptButton({
  onClick,
  disabled,
  title,
  children,
}: {
  onClick?: () => void;
  disabled?: boolean;
  title?: string;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={title}
      className={`${SECONDARY_BTN} inline-flex items-center justify-center gap-2 ${disabled ? "cursor-not-allowed" : ""}`}
    >
      <Icon d={P.download} size={15} /> {children}
    </button>
  );
}

// ─── What this covers ──────────────────────────────────────

export function CoversCard({
  items,
  currency,
  showScope,
  split,
}: {
  items: InvoiceLine[];
  currency?: string;
  /** Show the "Included in your setup" accordion (setup / annual invoices). */
  showScope: boolean;
  /** Monthly invoices: platform vs ad-budget split tiles. */
  split?: { platformCents: number; adCents: number } | null;
}) {
  const [scopeOpen, setScopeOpen] = useState(false);
  return (
    <LpCard className="lp-card" style={{ animationDelay: "0.1s" }}>
      <CardHeader accent="blue" icon={P.list} title="What this covers" />
      <ul className="mt-5 divide-y divide-white/10">
        {items.map((item, i) => {
          const pill = BILLING_PILL[item.billingType] ?? BILLING_PILL.one_time;
          return (
            <li
              key={`${i}-${item.description}`}
              className="py-3 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4"
            >
              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold text-white leading-snug [overflow-wrap:anywhere]" style={READ_FONT}>
                  {item.description}
                </p>
                <span className={`inline-flex mt-1.5 items-center px-2 py-0.5 rounded-full text-[10px] font-bold ${pill.cls}`}>
                  {pill.label}
                </span>
              </div>
              <p className="text-base font-bold text-white sm:text-right shrink-0" style={NUM_FONT}>
                {money(item.amountCents, currency)}
              </p>
            </li>
          );
        })}
      </ul>

      {split && (
        <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 gap-3">
          <SplitTile
            accent="blue"
            label="Platform upkeep"
            amount={money(split.platformCents, currency)}
            sub="Maintenance and support, ad management, reporting, AI usage"
          />
          <SplitTile
            accent="emerald"
            label="Ad budget"
            amount={money(split.adCents, currency)}
            sub="Pass-through, no markup — deployed on your ad accounts"
          />
        </div>
      )}

      {showScope && (
        <div className="mt-5 rounded-xl bg-white/[0.03] border border-white/10">
          <button
            type="button"
            onClick={() => setScopeOpen((o) => !o)}
            aria-expanded={scopeOpen}
            aria-controls="setup-scope"
            className="w-full min-h-11 flex items-center justify-between gap-3 px-4 py-3 text-left"
          >
            <span className="text-sm font-semibold text-white">Included in your setup</span>
            <span className="flex items-center gap-2 text-xs text-neutral-400">
              <span style={NUM_FONT}>{SETUP_SCOPE.reduce((n, g) => n + g.items.length, 0)}</span> items
              <Icon
                d={P.chevronDown}
                size={16}
                className={`transition-transform ${scopeOpen ? "rotate-180" : ""}`}
              />
            </span>
          </button>
          {scopeOpen && (
            <div id="setup-scope" className="px-4 pb-4 grid grid-cols-1 sm:grid-cols-2 gap-4">
              {SETUP_SCOPE.map((g) => (
                <div key={g.title}>
                  <p className={labelCls}>{g.title}</p>
                  <ul className="space-y-1">
                    {g.items.map((it) => (
                      <li key={it.name} className="flex items-start gap-2 text-xs text-neutral-300" style={READ_FONT}>
                        <Icon d={PATHS.check} size={13} className="text-cyan-400 mt-0.5 shrink-0" />
                        {it.name}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </LpCard>
  );
}

function SplitTile({
  accent,
  label,
  amount,
  sub,
}: {
  accent: "blue" | "emerald";
  label: string;
  amount: string;
  sub: string;
}) {
  return (
    <div className={`rounded-xl p-4 ${ACCENT[accent].noteStrip}`}>
      <p className={labelCls}>{label}</p>
      <p className="text-2xl font-extrabold text-white" style={NUM_FONT}>
        {amount}
        <span className="text-xs font-semibold text-neutral-400">/mo</span>
      </p>
      <p className="text-[11px] text-neutral-400 mt-1" style={READ_FONT}>
        {sub}
      </p>
    </div>
  );
}

// ─── Totals ────────────────────────────────────────────────

export function TotalsCard({
  subtotalCents,
  taxCents,
  totalCents,
  amountPaidCents,
  balanceCents,
  paid,
  currency,
}: {
  subtotalCents: number;
  taxCents: number;
  totalCents: number;
  amountPaidCents: number;
  balanceCents: number;
  paid: boolean;
  currency?: string;
}) {
  return (
    <LpCard className="lp-card" style={{ animationDelay: "0.15s" }}>
      <CardHeader accent="violet" icon={P.calculator} title="Totals" />
      <dl className="mt-5 space-y-2 text-sm" style={READ_FONT}>
        <TotalRow label="Subtotal" value={money(subtotalCents, currency)} />
        <TotalRow label="Tax" value={money(taxCents, currency)} />
        <TotalRow label="Total" value={money(totalCents, currency)} strong />
        <TotalRow label="Amount paid" value={money(amountPaidCents, currency)} />
      </dl>
      <div className="mt-4 pt-4 border-t border-white/10 flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
        <div>
          <p className={labelCls}>Balance due</p>
          <p className="text-[11px] text-neutral-400">Bank transfer (ACH) price</p>
        </div>
        <p className={`text-3xl font-extrabold ${paid ? "text-emerald-300" : "text-white"}`} style={NUM_FONT}>
          {money(balanceCents, currency)}
        </p>
      </div>
    </LpCard>
  );
}

function TotalRow({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-4">
      <dt className={`min-w-0 ${strong ? "font-semibold text-white" : "text-neutral-400"}`}>{label}</dt>
      <dd className={strong ? "font-bold text-white" : "text-neutral-300"} style={NUM_FONT}>
        {value}
      </dd>
    </div>
  );
}

// ─── Pay ───────────────────────────────────────────────────

export function PayCard({
  achCents,
  cardCents,
  achOnly,
  chargebackWaived = false,
  autopay,
  autopayPayments,
  currency,
  paying,
  onPay,
  children,
}: {
  /** Bank transfer (ACH) price — the balance, or the monthly ACH amount for autopay. */
  achCents: number;
  /** Card price — cardPriceCents(balance), or the monthly card amount for autopay. */
  cardCents: number;
  achOnly: boolean;
  /** DRS invoice paid at signing: show the non-refundable / chargeback-waiver notice. */
  chargebackWaived?: boolean;
  /** Autopay-eligible: amounts are per month and paying turns on autopay. */
  autopay: boolean;
  /** Autopay that stops by itself after this many payments (the Book of Business Accelerator). */
  autopayPayments?: number;
  currency?: string;
  paying: PayMethod | null;
  onPay: (method: PayMethod) => void;
  /** Inline notices / errors, rendered under the tiles. */
  children?: React.ReactNode;
}) {
  const savings = cardCents - achCents;
  const perMo = autopay ? "/mo" : "";
  const busy = paying !== null;

  return (
    <LpCard className="lp-card" style={{ animationDelay: "0.2s" }}>
      <CardHeader
        accent="emerald"
        icon={autopay ? P.repeat : PATHS.lock}
        title={autopay ? (autopayPayments ? "Start your Accelerator" : "Start your monthly service") : "Pay this invoice"}
        sub={
          autopay
            ? autopayPayments
              ? `Pay today and you're set: we charge the same method automatically for the other ${autopayPayments - 1} payments, a month apart, and then it stops.`
              : "Pay today and you're set: we'll charge the same method automatically each month — no invoice to chase."
            : achOnly
              ? "Bank transfer (ACH) or wire only."
              : "Choose how you'd like to pay."
        }
      />
      {chargebackWaived && (
        <p
          className="mt-4 rounded-xl border border-amber-400/30 bg-amber-400/10 px-4 py-3 text-xs text-amber-100"
          style={READ_FONT}
        >
          This payment is non-refundable. Under Section 2 of your signed agreement you waived the right to dispute
          or charge it back with your bank or card issuer.
        </p>
      )}
      <div className={`mt-5 grid grid-cols-1 gap-3 ${achOnly ? "" : "sm:grid-cols-2"}`}>
        {/* Bank transfer */}
        <div className="rounded-xl p-4 sm:p-5 bg-emerald-500/[0.06] border border-emerald-500/30 flex flex-col">
          <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
            <Icon d={P.bank} size={18} className="text-emerald-400 shrink-0" />
            <p className="text-sm font-bold text-white flex-auto sm:flex-1 min-w-0">Bank transfer (ACH)</p>
            {!achOnly && savings > 0 && (
              <Pill tone="done" accent="emerald">
                Save&nbsp;<span style={NUM_FONT}>{money(savings, currency)}{perMo}</span>&nbsp;vs card
              </Pill>
            )}
          </div>
          <p className="text-3xl font-extrabold text-white mt-3" style={NUM_FONT}>
            {money(achCents, currency)}
            {autopay && <span className="text-sm font-semibold text-neutral-400">/mo</span>}
          </p>
          <p className="text-[11px] text-neutral-400 mt-0.5">
            {autopay ? "by bank transfer · autopay" : "Bank transfer (ACH) price"}
          </p>
          <button
            type="button"
            onClick={() => onPay("ach")}
            disabled={busy}
            className={`${CTA_CLASSES} mt-4 w-full`}
          >
            {paying === "ach" ? (
              "Opening secure checkout…"
            ) : autopay ? (
              "Pay & turn on autopay"
            ) : (
              // One inline run: CTA_CLASSES is a flex row, so bare text +
              // <span> siblings would become separate flex items and wrap
              // as three columns on phones.
              <span>
                Pay <span style={NUM_FONT}>{money(achCents, currency)}</span> by bank transfer
              </span>
            )}
          </button>
        </div>

        {/* Card */}
        {!achOnly && (
          <div className="rounded-xl p-4 sm:p-5 bg-white/[0.03] border border-white/10 flex flex-col">
            <div className="flex items-center gap-2">
              <Icon d={P.card} size={18} className="text-neutral-300 shrink-0" />
              <p className="text-sm font-bold text-white flex-1">Credit / debit card</p>
            </div>
            <p className="text-3xl font-extrabold text-white mt-3" style={NUM_FONT}>
              {money(cardCents, currency)}
              {autopay && <span className="text-sm font-semibold text-neutral-400">/mo</span>}
            </p>
            <p className="text-[11px] text-neutral-400 mt-0.5">{autopay ? "by card · autopay" : savings > 0 ? "Card price" : "Same price by card"}</p>
            <button
              type="button"
              onClick={() => onPay("card")}
              disabled={busy}
              className="mt-4 w-full flex items-center justify-center gap-2 min-h-11 bg-emerald-600 text-white px-6 py-3 rounded-full text-sm font-bold hover:bg-emerald-500 hover:scale-[1.02] active:scale-[0.98] transition-all shadow-xl shadow-emerald-600/20 disabled:opacity-50 disabled:hover:scale-100"
            >
              {paying === "card" ? (
                "Opening secure checkout…"
              ) : autopay ? (
                "Pay & turn on autopay"
              ) : (
                <span>
                  Pay <span style={NUM_FONT}>{money(cardCents, currency)}</span> by card
                </span>
              )}
            </button>
          </div>
        )}
      </div>

      {achOnly && (
        <div className="mt-3 space-y-1">
          <p className="text-xs text-neutral-400" style={READ_FONT}>
            Card payments are not accepted on this invoice. Work is scheduled once funds clear.
          </p>
          <p className="text-xs text-neutral-400" style={READ_FONT}>
            Wire instructions available on request.
          </p>
        </div>
      )}

      {children}

      <div className="mt-4 space-y-1">
        <p className="flex items-center gap-1.5 text-[11px] text-neutral-400">
          <Icon d={PATHS.lock} size={13} className="text-emerald-400 shrink-0" />
          Secure checkout by Stripe
        </p>
        {autopay && (
          <p className="text-[11px] text-neutral-400" style={READ_FONT}>
            Autopay uses the method you choose today. To change card or bank details later, use Manage
            autopay. Your initial term and cancellation terms are in your agreement.
          </p>
        )}
        {!achOnly && savings > 0 && (
          <p className="text-[11px] text-neutral-400" style={READ_FONT}>
            Amounts shown are the bank transfer (ACH) price; card payments are charged at the card price.
          </p>
        )}
      </div>
    </LpCard>
  );
}

// ─── Pay by bank transfer (Mercury) ────────────────────────
// Up-front invoices (setup, annual, renewal, Enterprise) are paid by ACH or
// wire straight into Nexli's bank account — no card or processor. The portal
// sees the money arrive and marks the invoice paid.

export function BankTransferCard({
  remit,
  amountCents,
  invoiceNumber,
  currency,
  chargebackWaived = false,
  sentAt,
  sending,
  onSent,
  children,
}: {
  /** Null while Nexli's bank details can't be loaded. */
  remit: BankRemit | null;
  amountCents: number;
  invoiceNumber: string;
  currency?: string;
  chargebackWaived?: boolean;
  /** When the client said they sent it ("I've sent the transfer"). */
  sentAt: Date | null;
  sending: boolean;
  onSent: () => void;
  children?: React.ReactNode;
}) {
  const [tab, setTab] = useState<"ach" | "wire">("ach");
  const wire = tab === "wire" && remit?.wire ? remit.wire : null;
  const amount = money(amountCents, currency);

  return (
    <LpCard className="lp-card" style={{ animationDelay: "0.2s" }}>
      <CardHeader
        accent="emerald"
        icon={P.bank}
        title="Pay by bank transfer"
        sub="Send an ACH or wire from your bank to Nexli's account. No card fees, nothing to sign up for."
      />
      {chargebackWaived && (
        <p
          className="mt-4 rounded-xl border border-amber-400/30 bg-amber-400/10 px-4 py-3 text-xs text-amber-100"
          style={READ_FONT}
        >
          This payment is non-refundable. Under Section 2 of your signed agreement you waived the right to dispute
          or reverse it with your bank.
        </p>
      )}

      {!remit ? (
        <InlineNote tone="amber">
          Our bank details didn&apos;t load. Refresh this page in a minute, or reply to your invoice email and
          we&apos;ll send them.
        </InlineNote>
      ) : (
        <>
          {remit.wire && (
            <div role="tablist" aria-label="Transfer type" className="mt-5 grid grid-cols-2 gap-1 rounded-full border border-white/10 bg-white/[0.03] p-1">
              {(["ach", "wire"] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  role="tab"
                  aria-selected={tab === t}
                  onClick={() => setTab(t)}
                  className={`min-h-10 rounded-full text-sm font-bold transition-colors ${
                    tab === t ? "bg-emerald-500/20 text-white ring-1 ring-emerald-400/40" : "text-neutral-400 hover:text-white"
                  }`}
                >
                  {t === "ach" ? "ACH transfer" : "Wire transfer"}
                </button>
              ))}
            </div>
          )}

          <div className="mt-4 rounded-xl border border-emerald-500/30 bg-emerald-500/[0.06] p-4 sm:p-5">
            <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-emerald-300/90">Send exactly</p>
            <div className="mt-1 flex items-center justify-between gap-3">
              <p className="text-3xl font-extrabold text-white" style={NUM_FONT}>
                {amount}
              </p>
              <CopyButton value={(amountCents / 100).toFixed(2)} label="amount" />
            </div>
          </div>

          <dl className="mt-3 divide-y divide-white/[0.06] rounded-xl border border-white/10 bg-white/[0.02]">
            <RemitRow label={wire ? "Beneficiary" : "Account name"} value={remit.beneficiary} />
            {wire?.beneficiaryAddress && <RemitRow label="Beneficiary address" value={wire.beneficiaryAddress} />}
            <RemitRow label={wire ? "Routing (ABA) number" : "Routing number"} value={remit.routingNumber} mono />
            <RemitRow label="Account number" value={remit.accountNumber} mono />
            <RemitRow label="Account type" value={remit.accountType} copy={false} />
            {wire && <RemitRow label="Bank name" value={wire.bankName} />}
            {wire && <RemitRow label="Bank address" value={wire.bankAddress} />}
            <RemitRow label={wire ? "Reference (OBI)" : "Memo"} value={invoiceNumber} mono highlight />
          </dl>

          <ol className="mt-4 space-y-1.5 text-sm text-neutral-300" style={READ_FONT}>
            <li>
              1. In your bank, send {wire ? "a domestic wire" : "an ACH transfer"} to the account above.
            </li>
            <li>
              2. Send exactly <b className="text-white" style={NUM_FONT}>{amount}</b>.
            </li>
            <li>
              3. Put <b className="text-white" style={NUM_FONT}>{invoiceNumber}</b> in the {wire ? "reference" : "memo"} so we can match it.
            </li>
          </ol>
          <p className="mt-2 flex items-center gap-1.5 text-xs text-neutral-400">
            <Icon d={P.clock} size={13} className="shrink-0 text-neutral-500" />
            {wire
              ? "Wires usually arrive the same business day. Your bank may charge a wire fee."
              : "ACH transfers usually arrive in 1–3 business days."}
          </p>

          {sentAt ? (
            <div role="status" className="mt-5 flex items-start gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3">
              <Icon d={P.send} size={18} className="mt-0.5 shrink-0 text-emerald-300" />
              <p className="text-sm text-emerald-100" style={READ_FONT}>
                <b className="text-white">Transfer on its way</b> (you told us on {fmtDay(sentAt)}). We check our bank
                every few minutes and email your receipt as soon as it lands.
              </p>
            </div>
          ) : (
            <button type="button" onClick={onSent} disabled={sending} className={`${CTA_CLASSES} mt-5 w-full`}>
              {sending ? "Checking…" : "I've sent the transfer"}
            </button>
          )}
        </>
      )}

      {children}

      <p className="mt-4 flex items-start gap-1.5 text-[11px] text-neutral-400" style={READ_FONT}>
        <Icon d={P.shield} size={13} className="mt-px shrink-0 text-emerald-400" />
        Nexli will never email you new bank details. Always pay from this page, and if anyone sends you different
        details, call us before paying.
      </p>
    </LpCard>
  );
}

/**
 * Nov 19 2026 pricing — a second way to pay a prepayment or Performance Pay
 * invoice: by wire (or ACH) from the client's bank, straight to Nexli's
 * account. Shown under the card/ACH checkout; a transfer that arrives is
 * matched to the invoice by its number (lib/mercury.ts).
 */
export function WireOptionCard({
  remit,
  amountCents,
  invoiceNumber,
  currency,
}: {
  remit: BankRemit;
  amountCents: number;
  invoiceNumber: string;
  currency?: string;
}) {
  const wire = remit.wire;
  const amount = money(amountCents, currency);
  return (
    <LpCard className="lp-card" style={{ animationDelay: "0.22s" }}>
      <details className="group">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-3 [&::-webkit-details-marker]:hidden">
          <span className="flex items-center gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-300">
              <Icon d={P.bank} size={18} />
            </span>
            <span>
              <span className="block text-sm font-bold text-white">Prefer to pay by wire?</span>
              <span className="block text-xs text-neutral-400">Send it from your bank instead. Same amount, nothing to sign up for.</span>
            </span>
          </span>
          <span className="shrink-0 text-xs font-bold text-cyan-300 group-open:hidden">Show bank details</span>
          <span className="hidden shrink-0 text-xs font-bold text-cyan-300 group-open:inline">Hide</span>
        </summary>

        <div className="mt-4 rounded-xl border border-emerald-500/30 bg-emerald-500/[0.06] p-4">
          <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-emerald-300/90">Send exactly</p>
          <div className="mt-1 flex items-center justify-between gap-3">
            <p className="text-2xl font-extrabold text-white" style={NUM_FONT}>
              {amount}
            </p>
            <CopyButton value={(amountCents / 100).toFixed(2)} label="amount" />
          </div>
        </div>
        <dl className="mt-3 divide-y divide-white/[0.06] rounded-xl border border-white/10 bg-white/[0.02]">
          <RemitRow label={wire ? "Beneficiary" : "Account name"} value={remit.beneficiary} />
          {wire?.beneficiaryAddress && <RemitRow label="Beneficiary address" value={wire.beneficiaryAddress} />}
          <RemitRow label={wire ? "Routing (ABA) number" : "Routing number"} value={remit.routingNumber} mono />
          <RemitRow label="Account number" value={remit.accountNumber} mono />
          <RemitRow label="Account type" value={remit.accountType} copy={false} />
          {wire && <RemitRow label="Bank name" value={wire.bankName} />}
          {wire && <RemitRow label="Bank address" value={wire.bankAddress} />}
          <RemitRow label={wire ? "Reference (OBI)" : "Memo"} value={invoiceNumber} mono highlight />
        </dl>
        <p className="mt-3 text-xs leading-relaxed text-neutral-400" style={READ_FONT}>
          Put <b className="text-white" style={NUM_FONT}>{invoiceNumber}</b> in the {wire ? "reference" : "memo"} so we can match it. We check
          our bank every few minutes and email your receipt as soon as it lands. Nexli will never email you new bank
          details: always pay from this page.
        </p>
      </details>
    </LpCard>
  );
}

/** Nov 19 2026 pricing — how a month's Performance Pay was worked out (totals only; the client list stays inside the portal). */
export function StatementCard({ statement, currency }: { statement: InvoiceStatement; currency?: string }) {
  const m = (cents: number) => money(cents, currency);
  const rows: { label: string; value: string; strong?: boolean }[] = [
    { label: `Collected from ${statement.clients} ad-sourced client${statement.clients === 1 ? "" : "s"}`, value: m(statement.collectedCents) },
    { label: "Less ad spend for the month", value: `− ${m(statement.adSpendCents)}` },
    { label: "Net attributed revenue", value: m(statement.netCents), strong: true },
    { label: `${statement.percent}% of net attributed revenue`, value: m(Math.round((statement.netCents * statement.percent) / 100)) },
    { label: "Less the agency fee already paid for the month", value: `− ${m(statement.creditCents)}` },
    { label: "Performance pay due", value: m(statement.dueCents), strong: true },
  ];
  return (
    <LpCard className="lp-card" style={{ animationDelay: "0.18s" }}>
      <CardHeader
        accent="violet"
        icon={P.receipt}
        title="How this was worked out"
        sub={`Your statement for ${statement.periodLabel}. The client-by-client list is in your portal.`}
      />
      <dl className="mt-4 divide-y divide-white/[0.06] rounded-xl border border-white/10 bg-white/[0.02]">
        {rows.map((r) => (
          <div key={r.label} className="flex items-baseline justify-between gap-4 px-4 py-2.5">
            <dt className={`text-sm ${r.strong ? "font-bold text-white" : "text-neutral-300"}`}>{r.label}</dt>
            <dd className={`shrink-0 text-sm ${r.strong ? "font-extrabold text-white" : "font-semibold text-neutral-200"}`} style={NUM_FONT}>
              {r.value}
            </dd>
          </div>
        ))}
      </dl>
    </LpCard>
  );
}

function RemitRow({
  label,
  value,
  mono = false,
  highlight = false,
  copy = true,
}: {
  label: string;
  value: string;
  mono?: boolean;
  highlight?: boolean;
  copy?: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-3 px-4 py-2.5">
      <div className="min-w-0">
        <dt className="text-[11px] font-semibold uppercase tracking-[0.12em] text-neutral-500">{label}</dt>
        <dd
          className={`mt-0.5 text-sm font-semibold [overflow-wrap:anywhere] ${highlight ? "text-emerald-200" : "text-white"}`}
          style={mono ? NUM_FONT : undefined}
        >
          {value}
        </dd>
      </div>
      {copy && <CopyButton value={value} label={label.toLowerCase()} />}
    </div>
  );
}

function CopyButton({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard blocked (old browser / insecure frame): the value is on screen to copy by hand.
    }
  }
  return (
    <button
      type="button"
      onClick={() => void copy()}
      aria-label={`Copy ${label}`}
      className={`flex min-h-10 shrink-0 items-center gap-1.5 rounded-full border px-3 text-xs font-bold transition-colors ${
        copied ? "border-emerald-400/40 bg-emerald-500/15 text-emerald-200" : "border-white/10 bg-white/5 text-neutral-300 hover:bg-white/10 hover:text-white"
      }`}
    >
      <Icon d={copied ? PATHS.check : P.copy} size={13} className="shrink-0" />
      {copied ? "Copied" : "Copy"}
    </button>
  );
}

// ─── Inline note (pay errors, canceled checkout, previews) ─

export function InlineNote({
  tone,
  children,
}: {
  tone: "amber" | "error" | "neutral";
  children: React.ReactNode;
}) {
  const cls =
    tone === "amber"
      ? "bg-amber-400/10 border-amber-400/30"
      : tone === "error"
        ? "bg-rose-500/10 border-rose-500/30"
        : "bg-white/[0.04] border-white/10";
  const iconCls = tone === "amber" ? "text-amber-300" : tone === "error" ? "text-rose-300" : "text-neutral-400";
  const textCls = tone === "amber" ? "text-amber-200" : tone === "error" ? "text-rose-200" : "text-neutral-300";
  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      className={`mt-4 flex items-start gap-2 rounded-xl px-4 py-3 border ${cls}`}
    >
      <Icon d={P.info} size={16} className={`${iconCls} shrink-0 mt-0.5`} />
      <p className={`text-xs font-semibold min-w-0 [overflow-wrap:anywhere] ${textCls}`}>{children}</p>
    </div>
  );
}

// ─── Bank transfer processing ──────────────────────────────

export function AchPendingCard() {
  return (
    <div
      className="lp-card rounded-2xl p-5 sm:p-6 bg-amber-400/10 border border-amber-400/30 flex items-start gap-3"
      style={{ animationDelay: "0.2s" }}
      role="status"
    >
      <Icon d={P.clock} size={22} className="text-amber-300 shrink-0 mt-0.5" />
      <div>
        <h2 className="text-base sm:text-lg font-bold text-amber-100" style={SYNE}>
          Bank transfer processing
        </h2>
        <p className="text-sm text-amber-200/90 mt-1" style={READ_FONT}>
          Bank transfer processing — this usually takes 3–5 business days. We&apos;ll email your receipt when it
          clears.
        </p>
      </div>
    </div>
  );
}

// ─── Autopay on ────────────────────────────────────────────

export function AutopayOnCard({
  method,
  nextChargeDate,
  unpaid,
  managing,
  onManage,
  children,
}: {
  method: PayMethod | null;
  nextChargeDate: Date | null;
  /** This invoice is still open — it will be charged automatically. */
  unpaid?: boolean;
  managing: boolean;
  onManage: () => void;
  /** Inline error, if Manage autopay failed. */
  children?: React.ReactNode;
}) {
  const methodLabel = method === "card" ? "Card" : method === "ach" ? "Bank transfer" : null;
  return (
    <div
      className={`lp-card rounded-2xl p-5 sm:p-6 ${ACCENT.emerald.successStrip}`}
      style={{ animationDelay: "0.2s" }}
    >
      <div className="flex flex-col sm:flex-row sm:items-center gap-4">
        <div className="flex items-start gap-3 flex-1 min-w-0">
          <IconChip accent="emerald" float={false}>
            <Icon d={P.repeat} size={22} className={ACCENT.emerald.icon} />
          </IconChip>
          <div className="min-w-0">
            <h2 className="text-base sm:text-lg font-bold text-white" style={SYNE}>
              Autopay is on
              {methodLabel && <> · {methodLabel}</>}
              {nextChargeDate && (
                <>
                  {" "}
                  · next charge <span style={NUM_FONT}>{fmtDay(nextChargeDate)}</span>
                </>
              )}
            </h2>
            <p className="text-sm text-emerald-100/80 mt-0.5" style={READ_FONT}>
              {unpaid
                ? "This invoice is charged automatically — nothing for you to do."
                : "We charge the same method automatically each month — no invoice to chase."}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onManage}
          disabled={managing}
          className={`${SECONDARY_BTN} w-full sm:w-auto shrink-0`}
        >
          {managing ? "Opening…" : "Manage autopay"}
        </button>
      </div>
      {children}
    </div>
  );
}

// ─── What happens next ─────────────────────────────────────

function nextSteps(kind: InvoiceKind, autopay: boolean, bankTransfer: boolean, firstPayment: boolean): string[] {
  // Nov 19 2026 pricing. The first Agency Fee (or the prepayment) opens the Launch Pad; later ones just continue the service.
  switch (kind) {
    case "agency":
      return firstPayment
        ? [autopay ? "Pay & turn on autopay" : "Pay this invoice", "Your Launch Pad opens", "We start your build"]
        : [
            autopay ? "Pay & turn on autopay" : "Pay this invoice",
            "Your service continues",
            autopay ? "Autopay handles each month" : "Weekly updates from your team",
          ];
    case "prepay":
      // Paid by bank transfer into Mercury (BANK_TRANSFER_DRS_ROLES); Stripe ACH only if Mercury is off.
      return firstPayment
        ? [bankTransfer ? "Send the bank transfer" : "Pay this invoice", "We confirm it landed", "Your Launch Pad opens"]
        : [bankTransfer ? "Send the bank transfer" : "Pay this invoice", "We confirm it landed", "Your next six months are covered"];
    case "performance":
      return ["Pay this invoice", "Receipt emailed to you", "Next statement after your next month"];
    case "accelerator":
      return [autopay ? "Pay & turn on autopay" : "Pay this invoice", "Send us your client list", "We book them on your calendar"];
  }
  if (bankTransfer) {
    switch (kind) {
      case "setup":
      case "annual":
        return ["Send the bank transfer", "We confirm it landed", "Your Launch Pad opens"];
      case "renewal":
        return ["Send the bank transfer", "Your platform continues for another year", "Same team, same weekly updates"];
      case "enterprise":
        return ["Send the bank transfer", "Funds clear", "Kickoff week scheduled"];
    }
  }
  switch (kind) {
    case "setup":
    case "annual":
      return ["Pay this invoice", "Your Launch Pad opens", "We start your build"];
    case "monthly":
      return [
        autopay ? "Pay & turn on autopay" : "Pay this invoice",
        "Ads and services go live",
        autopay ? "Autopay handles each month" : "Weekly updates from your team",
      ];
    case "ad_budget":
      return [
        autopay ? "Pay & turn on autopay" : "Pay this invoice",
        "Your ads go live",
        autopay ? "Autopay handles each month" : "Weekly updates from your team",
      ];
    case "renewal":
      return ["Pay this invoice", "Your platform continues for another year", "Same team, same weekly updates"];
    case "enterprise":
      return ["Wire / ACH", "Funds clear", "Kickoff week scheduled"];
    default:
      return ["Pay this invoice", "Receipt emailed to you", "Your Nexli team takes it from there"];
  }
}

export function NextSteps({
  kind,
  paid,
  autopay = false,
  bankTransfer = false,
  firstPayment = false,
}: {
  kind: InvoiceKind;
  /** Marks step one done. */
  paid: boolean;
  autopay?: boolean;
  /** Paid by bank transfer into Mercury. */
  bankTransfer?: boolean;
  /** Nov 19 2026 pricing: this is the client's first payment (it opens their Launch Pad). */
  firstPayment?: boolean;
}) {
  return (
    <section className="lp-card" style={{ animationDelay: "0.25s" }} aria-labelledby="next-heading">
      <p id="next-heading" className={labelCls}>
        What happens next
      </p>
      <ol className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {nextSteps(kind, autopay, bankTransfer, firstPayment).map((step, i) => {
          const done = paid && i === 0;
          return (
            <li
              key={step}
              className={`flex items-center gap-3 rounded-xl px-4 py-3 border ${
                done ? ACCENT.emerald.successStrip : "bg-white/[0.03] border-white/10"
              }`}
            >
              <span
                className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold shrink-0 ${
                  done ? "bg-gradient-to-br from-emerald-500 to-cyan-500 text-white" : "bg-white/10 text-neutral-300"
                }`}
                style={NUM_FONT}
              >
                {done ? <Icon d={PATHS.check} size={14} /> : i + 1}
              </span>
              <span className="text-sm font-semibold text-white" style={READ_FONT}>
                {step}
              </span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

// ─── Notes / terms ─────────────────────────────────────────

export function NotesCard({ notes, terms }: { notes?: string | null; terms?: string | null }) {
  if (!notes && !terms) return null;
  return (
    <div
      className="lp-card rounded-2xl p-5 sm:p-6 bg-white/[0.02] border border-white/5"
      style={{ animationDelay: "0.3s" }}
    >
      <div className="flex items-center gap-2 mb-3">
        <Icon d={P.fileText} size={15} className="text-neutral-500" />
        <p className="text-[10px] font-black uppercase tracking-[0.2em] text-neutral-400">Notes &amp; terms</p>
      </div>
      {notes && (
        <p className="text-xs leading-relaxed text-neutral-400 whitespace-pre-line [overflow-wrap:anywhere]" style={READ_FONT}>
          {notes}
        </p>
      )}
      {terms && (
        <p className={`text-xs leading-relaxed text-neutral-400 whitespace-pre-line [overflow-wrap:anywhere] ${notes ? "mt-2" : ""}`} style={READ_FONT}>
          <span className="font-semibold text-neutral-400">Terms:</span> {terms}
        </p>
      )}
    </div>
  );
}

// ─── Footer ────────────────────────────────────────────────

export function InvoiceFooter() {
  return (
    <footer className="text-center pb-6 space-y-2">
      <p className="text-[11px] text-neutral-400">
        Questions about this invoice? Your Nexli team is one message away.
      </p>
      {/* This Launch Pad pay page only renders Nexli's own invoices. */}
      <NexliLegalFooter />
    </footer>
  );
}

/** Shell badge icon. */
export function InvoiceBadgeIcon() {
  return <Icon d={P.receipt} size={14} className="text-cyan-400" />;
}
