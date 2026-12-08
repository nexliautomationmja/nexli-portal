"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Check, ChevronLeft, ExternalLink, Keyboard, Mail, MessageSquareText, Pencil, Plus, Sparkles, Trash2 } from "lucide-react";
import { AiWorking, Button, FIELD, InfoDisclosure, Notice, PageColumn, RainmakerCanvas, Skeleton, Surface } from "@/components/rainmaker";
import { DEFAULT_PEN, PenBar, WritingSpace, type PenSettings, type WritingSpaceHandle } from "@/components/sales-calls/ink-pad";
import { DocCover, DocFooter, DocQuestions, DocSectionHead } from "@/components/sales-calls/doc";
import { BODY_FONT, DOC } from "@/lib/sales-calls/doc-style";
import { CLOSE, OPENING, SECTIONS, type CallSection } from "@/lib/sales-calls/template";
import { emptyNotes, type Analysis, type AnalysisArea, type SalesCallView, type SectionNotes, type Stroke } from "@/lib/sales-calls/types";
import { STATUS_LABEL, type AreaStatus } from "@/lib/sales-calls/methodology";

/**
 * One sales call's notes (Dec 8 2026), as a Nexli-branded document: Marcel's
 * question template with a blank space under each section to write in with
 * the Apple Pencil, in white on the page (Marcel: "a Nexli-branded document,
 * kind of like my SOP document … leave a blank space for me to write"). Saved
 * as he writes. Then he sends the document to the prospect (email or text),
 * and, when he wants it for the email, Claude's Bottleneck Analysis on top.
 */

const api = (id: string, path = "") => `/api/dashboard/sales-calls/${id}${path}`;

async function call<T>(url: string, method: string, body?: unknown): Promise<{ ok: true; data: T } | { ok: false; error: string }> {
  try {
    const r = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
    const data = await r.json().catch(() => ({}));
    return r.ok ? { ok: true, data: data as T } : { ok: false, error: (data as { error?: string }).error ?? `Something went wrong (${r.status}).` };
  } catch {
    return { ok: false, error: "Lost the connection. Try again." };
  }
}

const SAVE_DELAY = 1200;

/** Only Marcel sees these lines (they're never in the prospect's copy). */
function YoursOnly({ children, tone = "neutral" }: { children: React.ReactNode; tone?: "neutral" | "amber" | "cyan" | "green" }) {
  const t = {
    neutral: "border-white/10 bg-white/[0.04] text-white/75",
    amber: "border-amber-400/25 bg-amber-500/[0.07] text-amber-100",
    cyan: "border-cyan-400/30 bg-cyan-500/[0.07] text-cyan-50",
    green: "border-emerald-400/25 bg-emerald-500/[0.07] text-emerald-100",
  }[tone];
  return (
    <div className={`mt-3 rounded-xl border px-4 py-3 text-sm ${t}`}>
      {children}
      <span className="ml-2 whitespace-nowrap text-[10px] font-semibold uppercase tracking-[0.14em] text-white/35">Only you see this</span>
    </div>
  );
}

export function CallNotes({ callId }: { callId: string }) {
  const [view, setView] = useState<SalesCallView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notes, setNotes] = useState<Record<string, SectionNotes>>({});
  const [saving, setSaving] = useState<"idle" | "saving" | "saved" | "failed">("idle");
  const [pen, setPen] = useState<PenSettings>(DEFAULT_PEN);
  // Undo works on the space written in last.
  const spaces = useRef<Record<string, WritingSpaceHandle | null>>({});
  const [active, setActive] = useState<string | null>(null);
  const [hist, setHist] = useState<Record<string, { u: number; r: number }>>({});
  const timers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const pending = useRef<Record<string, SectionNotes>>({});

  useEffect(() => {
    let stop = false;
    void call<{ call: SalesCallView }>(api(callId), "GET").then((r) => {
      if (stop) return;
      if (r.ok) {
        setView(r.data.call);
        setNotes(r.data.call.notes);
      } else setError(r.error);
    });
    return () => {
      stop = true;
    };
  }, [callId]);

  const flush = useCallback(
    async (section: string, keepalive = false) => {
      const n = pending.current[section];
      if (!n) return;
      delete pending.current[section];
      clearTimeout(timers.current[section]);
      setSaving("saving");
      try {
        const r = await fetch(api(callId), {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ section, notes: n }),
          keepalive,
        });
        setSaving(r.ok ? "saved" : "failed");
        if (!r.ok) pending.current[section] = pending.current[section] ?? n;
      } catch {
        pending.current[section] = pending.current[section] ?? n;
        setSaving("failed");
      }
    },
    [callId]
  );

  /** A section changed: shown at once, saved a moment after the writing stops. */
  const change = useCallback(
    (section: string, patch: Partial<SectionNotes>) => {
      setNotes((all) => {
        const next = { ...(all[section] ?? emptyNotes()), ...patch };
        pending.current[section] = next;
        clearTimeout(timers.current[section]);
        timers.current[section] = setTimeout(() => void flush(section), SAVE_DELAY);
        return { ...all, [section]: next };
      });
    },
    [flush]
  );

  // Leaving the page (or the iPad going to sleep): save what's waiting.
  useEffect(() => {
    const out = () => {
      for (const s of Object.keys(pending.current)) void flush(s, true);
    };
    const hidden = () => {
      if (document.visibilityState === "hidden") out();
    };
    window.addEventListener("pagehide", out);
    document.addEventListener("visibilitychange", hidden);
    return () => {
      window.removeEventListener("pagehide", out);
      document.removeEventListener("visibilitychange", hidden);
      out();
    };
  }, [flush]);

  if (error) {
    return (
      <RainmakerCanvas>
        <PageColumn width="form">
          <Notice tone="error" title="Couldn't open these notes" className="mt-10">
            {error}
          </Notice>
        </PageColumn>
      </RainmakerCanvas>
    );
  }
  if (!view) {
    return (
      <RainmakerCanvas>
        <PageColumn width="form">
          <div className="space-y-4 pt-10">
            <Skeleton className="h-48" />
            <Skeleton className="h-96" />
          </div>
        </PageColumn>
      </RainmakerCanvas>
    );
  }

  const a = view.application;
  const made = new Date(view.createdAt);
  const date = (Number.isNaN(made.getTime()) ? new Date() : made).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
  const h = active ? hist[active] : undefined;
  return (
    <RainmakerCanvas>
      <PageColumn width="form" className="pb-24">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 pt-5 sm:pt-8">
          <Link
            href="/dashboard/sales-calls"
            className="inline-flex min-h-10 items-center gap-1 rounded-full border border-white/10 bg-white/[0.03] px-3 text-xs font-semibold text-neutral-300 hover:border-white/20 hover:text-white"
          >
            <ChevronLeft className="h-4 w-4" /> Sales calls
          </Link>
          <span className="text-xs text-neutral-400" role="status">
            {saving === "saving" ? "Saving…" : saving === "saved" ? "Saved" : saving === "failed" ? "Not saved yet — it keeps trying" : "Saves as you write"}
          </span>
        </div>

        <article className="overflow-hidden rounded-3xl border border-white/10 shadow-2xl shadow-black/40" style={{ background: DOC.page, color: DOC.body, fontFamily: BODY_FONT }}>
          <DocCover label="Bottleneck Analysis · Call notes" title={view.firm || view.name} sub={`Prepared for ${view.name} · ${date}`} />
          <div className="px-5 py-8 sm:px-10">
            <ProspectFacts view={view} onChange={setView} />

            <YoursOnly>{OPENING}</YoursOnly>

            <div className="mt-10 space-y-12">
              {SECTIONS.map((s) => (
                <SectionBlock
                  key={s.id}
                  section={s}
                  notes={notes[s.id] ?? emptyNotes()}
                  revenue={a?.annualRevenue ?? null}
                  pen={pen}
                  spaceRef={(el) => {
                    spaces.current[s.id] = el;
                  }}
                  onChange={(patch) => change(s.id, patch)}
                  onUsed={() => setActive(s.id)}
                  onHistory={(u, r) => setHist((x) => ({ ...x, [s.id]: { u, r } }))}
                />
              ))}
            </div>

            <YoursOnly tone="green">{CLOSE}</YoursOnly>
          </div>
          <DocFooter />
        </article>

        <PenBar
          pen={pen}
          onPen={setPen}
          canUndo={Boolean(h?.u)}
          canRedo={Boolean(h?.r)}
          onUndo={() => active && spaces.current[active]?.undo()}
          onRedo={() => active && spaces.current[active]?.redo()}
        />

        <SendPanel
          view={view}
          onChange={setView}
          beforeSend={async () => {
            for (const s of Object.keys(pending.current)) await flush(s);
          }}
        />
      </PageColumn>
    </RainmakerCanvas>
  );
}

/** What they put in their application, on the document; their contact details behind "Edit details". */
function ProspectFacts({ view, onChange }: { view: SalesCallView; onChange: (v: SalesCallView) => void }) {
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({ name: view.name, firm: view.firm ?? "", email: view.email ?? "", phone: view.phone ?? "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const a = view.application;
  const facts = a
    ? ([
        ["Annual revenue", a.annualRevenue],
        ["Goal", a.goal],
        ["Timeline", a.timeline],
        ["Budget", a.budgetRange],
        ["Tax savings", a.taxSavings],
        ["Problem for", a.problemDuration],
      ].filter((x) => Boolean(x[1])) as [string, string][])
    : [];
  async function save() {
    setBusy(true);
    const r = await call<{ call: SalesCallView }>(api(view.id), "PATCH", { prospect: form });
    setBusy(false);
    if (r.ok) {
      onChange(r.data.call);
      setEditing(false);
      setError(null);
    } else setError(r.error);
  }
  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm" style={{ color: DOC.muted }}>
          {[view.email, view.phone].filter(Boolean).join(" · ") || "No email or phone yet"}
          {a?.website && (
            <>
              {" · "}
              <a href={a.website.startsWith("http") ? a.website : `https://${a.website}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 hover:underline" style={{ color: DOC.cyan }}>
                {a.website} <ExternalLink className="h-3 w-3" />
              </a>
            </>
          )}
        </p>
        <button type="button" onClick={() => setEditing((e) => !e)} className="inline-flex min-h-9 items-center gap-1 text-xs font-semibold text-white/60 hover:text-white">
          <Pencil className="h-3.5 w-3.5" /> {editing ? "Close" : "Edit details"}
        </button>
      </div>
      {editing && (
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          {(["name", "firm", "email", "phone"] as const).map((k) => (
            <input
              key={k}
              value={form[k]}
              onChange={(e) => setForm((f) => ({ ...f, [k]: e.target.value }))}
              placeholder={k === "firm" ? "Firm name" : k[0].toUpperCase() + k.slice(1)}
              aria-label={k}
              className={FIELD}
              inputMode={k === "email" ? "email" : k === "phone" ? "tel" : undefined}
            />
          ))}
          <div className="flex items-center gap-2 sm:col-span-2">
            <Button size="sm" onClick={() => void save()} busy={busy}>
              Save details
            </Button>
            {error && <span className="text-xs text-rose-300">{error}</span>}
          </div>
        </div>
      )}
      {facts.length > 0 ? (
        <div className="mt-4 grid gap-2.5 sm:grid-cols-3">
          {facts.map(([k, v]) => (
            <div key={k} className="rounded-2xl px-4 py-3" style={{ background: DOC.card }}>
              <p className="text-[10px] font-semibold uppercase tracking-[0.18em]" style={{ color: DOC.cyan }}>
                {k}
              </p>
              <p className="mt-0.5 text-sm font-semibold text-white">{v}</p>
            </div>
          ))}
        </div>
      ) : (
        <p className="mt-3 text-xs" style={{ color: DOC.muted }}>
          No application on file for this prospect.
        </p>
      )}
    </div>
  );
}

/** One section of the document: heading, questions, then a blank space to write in (and typing, if wanted). */
function SectionBlock({
  section,
  notes,
  revenue,
  pen,
  spaceRef,
  onChange,
  onUsed,
  onHistory,
}: {
  section: CallSection;
  notes: SectionNotes;
  revenue: string | null;
  pen: PenSettings;
  spaceRef: (el: WritingSpaceHandle | null) => void;
  onChange: (patch: Partial<SectionNotes>) => void;
  onUsed: () => void;
  onHistory: (u: number, r: number) => void;
}) {
  const [typing, setTyping] = useState(Boolean(notes.text.trim()));
  const onInk = useCallback((ink: Stroke[], height: number) => onChange({ ink, height }), [onChange]);
  return (
    <section>
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <DocSectionHead label={section.internal ? `${section.part} · only you see this` : section.part} title={section.title} />
        </div>
        {section.application && (
          <p className="text-sm" style={{ color: DOC.muted }}>
            Revenue on their application: <span className="font-semibold text-white">{revenue ?? "not given"}</span>
          </p>
        )}
      </div>
      <DocQuestions questions={section.questions} />
      {section.coach && <YoursOnly tone="amber">{section.coach}</YoursOnly>}
      {section.script && <YoursOnly tone="cyan">“{section.script}”</YoursOnly>}
      <div className="mt-4">
        <WritingSpace ref={spaceRef} ink={notes.ink} height={notes.height} pen={pen} onChange={onInk} onUsed={onUsed} onHistory={onHistory} />
      </div>
      {typing ? (
        <textarea
          value={notes.text}
          onChange={(e) => onChange({ text: e.target.value })}
          rows={3}
          placeholder="Type here (Scribble works too)"
          aria-label={`${section.title}: typed notes`}
          className="mt-2 w-full resize-y rounded-xl border border-white/10 bg-transparent px-3.5 py-2.5 text-[16px] text-white outline-none placeholder:text-white/30 focus:border-cyan-400/50 sm:text-[15px]"
        />
      ) : (
        <button type="button" onClick={() => setTyping(true)} className="mt-1 inline-flex min-h-9 items-center gap-1.5 text-[11px] font-semibold text-white/45 hover:text-white">
          <Keyboard className="h-3.5 w-3.5" /> Type instead
        </button>
      )}
    </section>
  );
}

/** Sending them the document, and Claude's Bottleneck Analysis for the email when wanted. */
function SendPanel({ view, onChange, beforeSend }: { view: SalesCallView; onChange: (v: SalesCallView) => void; beforeSend: () => Promise<void> }) {
  const [drafting, setDrafting] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<Analysis | null>(view.analysis);
  const [saved, setSaved] = useState(JSON.stringify(view.analysis));
  const [busy, setBusy] = useState<string | null>(null);
  const [email, setEmail] = useState(view.email ?? "");
  const [sentNote, setSentNote] = useState<string | null>(null);
  const dirty = draft !== null && JSON.stringify(draft) !== saved;
  const first = view.name.split(/\s+/)[0];

  async function write() {
    if (view.analysis && !window.confirm("Write the analysis again from the notes? Your edits to this one will be replaced.")) return;
    setError(null);
    setDrafting(performance.timeOrigin + performance.now());
    await beforeSend();
    const r = await call<{ call: SalesCallView }>(api(view.id, "/analysis"), "POST");
    setDrafting(null);
    if (r.ok) {
      onChange(r.data.call);
      setDraft(r.data.call.analysis);
      setSaved(JSON.stringify(r.data.call.analysis));
    } else setError(r.error);
  }
  async function removeAnalysis() {
    if (!window.confirm("Take the analysis off? They'll get the notes document only.")) return;
    setBusy("remove");
    const r = await call<{ call: SalesCallView }>(api(view.id), "PATCH", { analysis: null });
    setBusy(null);
    if (r.ok) {
      onChange(r.data.call);
      setDraft(null);
      setSaved("null");
    } else setError(r.error);
  }
  async function saveEdits(): Promise<boolean> {
    if (!draft || !dirty) return true;
    setBusy("save");
    const r = await call<{ call: SalesCallView }>(api(view.id), "PATCH", { analysis: draft });
    setBusy(null);
    if (r.ok) {
      onChange(r.data.call);
      setSaved(JSON.stringify(r.data.call.analysis));
      return true;
    }
    setError(r.error);
    return false;
  }
  async function send(via: "email" | "sms" | "link" | "notes") {
    const what = view.analysis ? "their notes and Bottleneck Analysis" : "their call notes";
    if (via === "email" && !window.confirm(`Email ${what} to ${email}?`)) return;
    if (via === "sms" && !window.confirm(`Text ${view.name} the link to ${what}${view.phone ? ` (${view.phone})` : ""}?`)) return;
    await beforeSend();
    if (!(await saveEdits())) return;
    setBusy(via);
    setError(null);
    const r = await call<{ call: SalesCallView }>(api(view.id, "/send"), "POST", { via: via === "notes" ? "link" : via, ...(via === "email" ? { to: email } : {}) });
    setBusy(null);
    if (!r.ok) return setError(r.error);
    onChange(r.data.call);
    if ((via === "link" || via === "notes") && r.data.call.shareUrl) window.open(via === "notes" ? `${r.data.call.shareUrl}/notes` : r.data.call.shareUrl, "_blank", "noopener");
    else setSentNote(via === "email" ? `Emailed to ${email}.` : "Texted.");
  }

  const set = (patch: Partial<Analysis>) => setDraft((d) => (d ? { ...d, ...patch } : d));
  const setArea = (id: string, patch: Partial<AnalysisArea>) => setDraft((d) => (d ? { ...d, areas: (d.areas ?? []).map((x) => (x.id === id ? { ...x, ...patch } : x)) } : d));
  const list = <K extends "bottlenecks" | "plan">(k: K, i: number, patch: Partial<Analysis[K][number]>) =>
    setDraft((d) => (d ? { ...d, [k]: d[k].map((x, j) => (j === i ? { ...x, ...patch } : x)) } : d));
  const remove = (k: "bottlenecks" | "plan", i: number) => setDraft((d) => (d ? { ...d, [k]: d[k].filter((_, j) => j !== i) } : d));
  const area = (value: string, onValue: (v: string) => void, label: string, rows = 3) => (
    <textarea value={value} onChange={(e) => onValue(e.target.value)} rows={rows} aria-label={label} className={`${FIELD} resize-y`} />
  );

  return (
    <div className="mt-8 space-y-6">
      {error && (
        <Notice tone="error" onClose={() => setError(null)}>
          {error}
        </Notice>
      )}

      <Surface elevated className="p-4 sm:p-6">
        <h2 className="text-xl font-bold text-white">Send {first} the document</h2>
        <p className="mt-1 text-sm text-neutral-400">
          {view.analysis
            ? "They get two Nexli documents: their Bottleneck Analysis, and your handwritten call notes a tap away."
            : "They get your handwritten call notes as a Nexli document. Write their Bottleneck Analysis below to send that too."}{" "}
          Your coaching notes, the tie-down and the offer line are never in them.
        </p>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          {view.analysis && (
            <Button variant="ghost" onClick={() => void send("link")} busy={busy === "link"}>
              <ExternalLink className="h-4 w-4" /> Preview the analysis
            </Button>
          )}
          <Button variant="ghost" onClick={() => void send("notes")} busy={busy === "notes"}>
            <ExternalLink className="h-4 w-4" /> Preview the call notes
          </Button>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <input value={email} onChange={(e) => setEmail(e.target.value)} inputMode="email" placeholder="their@email.com" aria-label="Their email" className={`${FIELD} max-w-xs`} />
          <Button onClick={() => void send("email")} disabled={!email.trim()} busy={busy === "email"}>
            <Mail className="h-4 w-4" /> Send by email
          </Button>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Button variant="secondary" onClick={() => void send("sms")} disabled={!view.ghlContactId} busy={busy === "sms"}>
            <MessageSquareText className="h-4 w-4" /> Send by text
          </Button>
          <span className="text-xs text-neutral-400">
            {view.ghlContactId
              ? `“Hi ${first}, it's Marcel from Nexli. Thanks for the call today. Here are your notes${view.analysis ? " and your plan of action" : ""} from our Bottleneck Analysis…” + their link`
              : "Texts go through GHL: start the notes from their Pipeline card so they're linked to their contact."}
          </span>
        </div>
        {sentNote && <p className="mt-3 text-sm text-emerald-300">{sentNote}</p>}
        {view.sent.length > 0 && (
          <ul className="mt-3 space-y-1 text-xs text-neutral-400">
            {view.sent.map((s, i) => (
              <li key={i}>
                {s.via === "email" ? "Emailed" : "Texted"} {s.to} · {new Date(s.at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}
              </li>
            ))}
          </ul>
        )}
      </Surface>

      <Surface className="p-4 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-white">Their Bottleneck Analysis</h2>
            <p className="mt-1 text-sm text-neutral-400">
              Its own Nexli document. Claude breaks down your handwritten notes the Nexli way: the five areas (acquisition, revenue and growth, capacity, offer and focus, sales process), each scored with what we heard, what it&apos;s costing them and what good looks like, then their #1 bottleneck and a plan of action. Edit anything before sending.
            </p>
          </div>
          <div className="flex gap-2">
            {view.analysis && (
              <Button variant="ghost" onClick={() => void removeAnalysis()} busy={busy === "remove"}>
                <Trash2 className="h-4 w-4" /> Take it off
              </Button>
            )}
            <Button onClick={() => void write()} disabled={drafting !== null || Boolean(busy)} variant={view.analysis ? "secondary" : "primary"}>
              <Sparkles className="h-4 w-4" /> {view.analysis ? "Write it again" : "Write their analysis"}
            </Button>
          </div>
        </div>
        {drafting !== null && (
          <div className="mt-4">
            <AiWorking title="Claude is reading your notes and writing their analysis…" startedAt={drafting} note="Usually under a minute." />
          </div>
        )}
        {draft && drafting === null && (
          <div className="mt-5 space-y-5">
            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-neutral-400">Headline (the email&apos;s subject)</span>
              <input value={draft.headline} onChange={(e) => set({ headline: e.target.value })} className={FIELD} />
            </label>
            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-neutral-400">Opening</span>
              {area(draft.intro, (v) => set({ intro: v }), "Opening")}
            </label>
            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-neutral-400">Where they want to be</span>
              {area(draft.goal, (v) => set({ goal: v }), "Where they want to be", 2)}
            </label>
            <div className="space-y-2">
              <p className="text-xs font-semibold text-neutral-400">The five areas</p>
              {(draft.areas ?? []).map((x) => (
                <div key={x.id} className="space-y-1.5 rounded-xl border border-white/10 bg-white/[0.02] p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm font-bold text-white">{x.name}</span>
                    <select value={x.status} onChange={(e) => setArea(x.id, { status: e.target.value as AreaStatus })} aria-label={`${x.name} status`} className={`${FIELD} w-auto`}>
                      {(Object.keys(STATUS_LABEL) as AreaStatus[]).map((k) => (
                        <option key={k} value={k}>
                          {STATUS_LABEL[k]}
                        </option>
                      ))}
                    </select>
                  </div>
                  {x.status !== "not-discussed" &&
                    (
                      [
                        ["heard", "What we heard"],
                        ["impact", "What it's costing them"],
                        ["fix", "What good looks like"],
                      ] as const
                    ).map(([k, label]) => (
                      <label key={k} className="block space-y-1">
                        <span className="text-[11px] font-semibold text-neutral-500">{label}</span>
                        <textarea value={x[k]} onChange={(e) => setArea(x.id, { [k]: e.target.value })} rows={2} className={`${FIELD} resize-y`} />
                      </label>
                    ))}
                </div>
              ))}
            </div>
            <EditList
              title="Their biggest bottlenecks (the first is #1)"
              items={draft.bottlenecks.map((b) => [b.title, b.why])}
              onTitle={(i, v) => list("bottlenecks", i, { title: v })}
              onBody={(i, v) => list("bottlenecks", i, { why: v })}
              onRemove={(i) => remove("bottlenecks", i)}
              onAdd={() => setDraft((d) => (d ? { ...d, bottlenecks: [...d.bottlenecks, { title: "", why: "" }] } : d))}
            />
            <EditList
              title="Plan of action"
              numbered
              items={draft.plan.map((p) => [p.step, p.detail])}
              onTitle={(i, v) => list("plan", i, { step: v })}
              onBody={(i, v) => list("plan", i, { detail: v })}
              onRemove={(i) => remove("plan", i)}
              onAdd={() => setDraft((d) => (d ? { ...d, plan: [...d.plan, { step: "", detail: "" }] } : d))}
            />
            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-neutral-400">Closing</span>
              {area(draft.closing, (v) => set({ closing: v }), "Closing")}
            </label>
            {draft.read.length > 0 && (
              <InfoDisclosure summary="What Claude read from your handwriting (only you see this)">
                <div className="mt-2 space-y-2 rounded-xl border border-white/10 bg-black/30 p-3">
                  {draft.read.map((r, i) => (
                    <p key={i} className="whitespace-pre-wrap text-xs text-neutral-300">
                      <span className="font-bold text-neutral-200">{r.section}: </span>
                      {r.text}
                    </p>
                  ))}
                </div>
              </InfoDisclosure>
            )}
            <Button variant="secondary" onClick={() => void saveEdits()} disabled={!dirty} busy={busy === "save"}>
              <Check className="h-4 w-4" /> {dirty ? "Save changes" : "Saved"}
            </Button>
          </div>
        )}
      </Surface>
    </div>
  );
}

function EditList({
  title,
  items,
  numbered,
  onTitle,
  onBody,
  onRemove,
  onAdd,
}: {
  title: string;
  items: [string, string][];
  numbered?: boolean;
  onTitle: (i: number, v: string) => void;
  onBody: (i: number, v: string) => void;
  onRemove: (i: number) => void;
  onAdd: () => void;
}) {
  return (
    <div className="space-y-2">
      <p className="text-xs font-semibold text-neutral-400">{title}</p>
      {items.map(([t, b], i) => (
        <div key={i} className="space-y-1.5 rounded-xl border border-white/10 bg-white/[0.02] p-3">
          <div className="flex items-center gap-2">
            {numbered && <span className="text-xs font-bold text-cyan-300">{i + 1}.</span>}
            <input value={t} onChange={(e) => onTitle(i, e.target.value)} aria-label={`${title} ${i + 1}`} className={FIELD} />
            <button type="button" onClick={() => onRemove(i)} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-neutral-500 hover:text-rose-300" aria-label="Remove">
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
          <textarea value={b} onChange={(e) => onBody(i, e.target.value)} rows={2} aria-label={`${title} ${i + 1} detail`} className={`${FIELD} resize-y`} />
        </div>
      ))}
      <button type="button" onClick={onAdd} className="inline-flex min-h-9 items-center gap-1 text-xs font-semibold text-cyan-300 hover:underline">
        <Plus className="h-3.5 w-3.5" /> Add
      </button>
    </div>
  );
}
