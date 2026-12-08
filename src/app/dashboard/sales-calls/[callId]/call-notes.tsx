"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Check, ExternalLink, FileText, Mail, MessageSquareText, Pencil, Plus, Sparkles, Trash2 } from "lucide-react";
import {
  AiWorking,
  Button,
  Chip,
  FIELD,
  InfoDisclosure,
  Notice,
  PageColumn,
  PageHero,
  RainmakerCanvas,
  Skeleton,
  Surface,
} from "@/components/rainmaker";
import { InkPad } from "@/components/sales-calls/ink-pad";
import { CLOSE, OPENING, SECTIONS, type CallSection } from "@/lib/sales-calls/template";
import { emptyNotes, type Analysis, type SalesCallView, type SectionNotes, type Stroke } from "@/lib/sales-calls/types";

/**
 * One sales call's notes (Dec 8 2026): Marcel's question template, a page to
 * write on with the Apple Pencil (and a box to type) under each section,
 * saved as he writes; then Claude turns them into the prospect's Bottleneck
 * Analysis, he edits it, and sends it by email or text.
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

export function CallNotes({ callId }: { callId: string }) {
  const [view, setView] = useState<SalesCallView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notes, setNotes] = useState<Record<string, SectionNotes>>({});
  const [saving, setSaving] = useState<"idle" | "saving" | "saved" | "failed">("idle");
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
            <Skeleton className="h-24" />
            <Skeleton className="h-96" />
          </div>
        </PageColumn>
      </RainmakerCanvas>
    );
  }

  const a = view.application;
  return (
    <RainmakerCanvas>
      <PageColumn width="form" className="pb-24">
        <PageHero
          size="compact"
          back={{ href: "/dashboard/sales-calls", label: "Sales calls" }}
          pill={{ icon: <FileText className="h-3.5 w-3.5" />, label: "Sales call notes" }}
          title={view.name}
          sub={view.firm ?? undefined}
          meta={
            <span className="text-xs text-neutral-400" role="status">
              {saving === "saving" ? "Saving…" : saving === "saved" ? "Saved" : saving === "failed" ? "Not saved yet — it keeps trying" : "Writes save as you go"}
            </span>
          }
        />

        <ProspectCard view={view} onChange={setView} />

        <p className="mt-6 rounded-xl border border-white/10 bg-white/[0.03] px-4 py-3 text-sm text-neutral-300">{OPENING}</p>

        <div className="mt-6 space-y-6">
          {SECTIONS.map((s) => (
            <SectionCard key={s.id} section={s} notes={notes[s.id] ?? emptyNotes()} revenue={a?.annualRevenue ?? null} onChange={(patch) => change(s.id, patch)} />
          ))}
        </div>

        <p className="mt-6 rounded-xl border border-emerald-400/25 bg-emerald-500/[0.06] px-4 py-3 text-sm font-semibold text-emerald-100">{CLOSE}</p>

        <AnalysisPanel
          view={view}
          onChange={setView}
          beforeDraft={async () => {
            for (const s of Object.keys(pending.current)) await flush(s);
          }}
        />
      </PageColumn>
    </RainmakerCanvas>
  );
}

/** Who they are and what they put in their application. */
function ProspectCard({ view, onChange }: { view: SalesCallView; onChange: (v: SalesCallView) => void }) {
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({ name: view.name, firm: view.firm ?? "", email: view.email ?? "", phone: view.phone ?? "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const a = view.application;
  const facts = a
    ? [
        ["Revenue", a.annualRevenue],
        ["Goal", a.goal],
        ["Timeline", a.timeline],
        ["Budget", a.budgetRange],
        ["Tax savings", a.taxSavings],
        ["Problem for", a.problemDuration],
        ["Firm type", a.firmType],
      ].filter((x): x is [string, string] => Boolean(x[1]))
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
    <Surface className="p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 text-sm text-neutral-300">
          <p>{[view.email, view.phone].filter(Boolean).join(" · ") || "No email or phone yet"}</p>
          {a?.website && (
            <a href={a.website.startsWith("http") ? a.website : `https://${a.website}`} target="_blank" rel="noreferrer" className="mt-1 inline-flex items-center gap-1 text-xs text-cyan-300 hover:underline">
              {a.website} <ExternalLink className="h-3 w-3" />
            </a>
          )}
        </div>
        <Button variant="ghost" size="sm" onClick={() => setEditing((e) => !e)}>
          <Pencil className="h-3.5 w-3.5" /> {editing ? "Close" : "Edit details"}
        </Button>
      </div>
      {facts.length > 0 ? (
        <div className="mt-3">
          <p className="text-[10px] font-black uppercase tracking-[0.14em] text-neutral-500">From their application</p>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {facts.map(([k, v]) => (
              <Chip key={k} tone={k === "Revenue" ? "cyan" : "neutral"}>
                {k}: {v}
              </Chip>
            ))}
          </div>
        </div>
      ) : (
        <p className="mt-3 text-xs text-neutral-500">No application on file for this prospect.</p>
      )}
      {editing && (
        <div className="mt-4 grid gap-2 sm:grid-cols-2">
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
    </Surface>
  );
}

/** One section: its questions, the writing pad, and a box for typed notes. */
function SectionCard({ section, notes, revenue, onChange }: { section: CallSection; notes: SectionNotes; revenue: string | null; onChange: (patch: Partial<SectionNotes>) => void }) {
  const onInk = useCallback((ink: Stroke[], height: number) => onChange({ ink, height }), [onChange]);
  return (
    <Surface className="p-4 sm:p-6">
      <p className="text-[10px] font-black uppercase tracking-[0.16em] text-cyan-300/80">{section.part}</p>
      <h2 className="mt-1 text-xl font-bold text-white">{section.title}</h2>
      {section.application && (
        <p className="mt-2 text-sm text-neutral-300">
          Revenue on their application: <span className="font-bold text-cyan-200">{revenue ?? "not given"}</span>
        </p>
      )}
      {section.questions.length > 0 && (
        <ol className="mt-3 space-y-1.5">
          {section.questions.map((q, i) => (
            <li key={i} className="flex gap-2.5 text-[15px] leading-snug text-neutral-200">
              <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-white/10 text-[11px] font-bold text-neutral-300">{i + 1}</span>
              <span>{q}</span>
            </li>
          ))}
        </ol>
      )}
      {section.coach && <p className="mt-3 rounded-xl border border-amber-400/25 bg-amber-500/[0.07] px-3.5 py-2.5 text-sm text-amber-100">{section.coach}</p>}
      {section.script && (
        <blockquote className="mt-3 rounded-xl border-l-4 border-cyan-400/60 bg-cyan-500/[0.06] px-4 py-3 text-[15px] italic leading-relaxed text-cyan-50">“{section.script}”</blockquote>
      )}
      <div className="mt-4">
        <InkPad ink={notes.ink} height={notes.height} onChange={onInk} />
      </div>
      <textarea
        value={notes.text}
        onChange={(e) => onChange({ text: e.target.value })}
        rows={3}
        placeholder="Typed notes (or write here with Scribble)"
        aria-label={`${section.title}: typed notes`}
        className={`${FIELD} mt-3 resize-y`}
      />
    </Surface>
  );
}

/** Claude's Bottleneck Analysis from the notes: edited here, then sent. */
function AnalysisPanel({ view, onChange, beforeDraft }: { view: SalesCallView; onChange: (v: SalesCallView) => void; beforeDraft: () => Promise<void> }) {
  const [drafting, setDrafting] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<Analysis | null>(view.analysis);
  const [saved, setSaved] = useState(JSON.stringify(view.analysis));
  const [busy, setBusy] = useState<string | null>(null);
  const [email, setEmail] = useState(view.email ?? "");
  const [sentNote, setSentNote] = useState<string | null>(null);
  const dirty = draft !== null && JSON.stringify(draft) !== saved;

  async function write() {
    if (view.analysis && !window.confirm("Write the analysis again from the notes? Your edits to this one will be replaced.")) return;
    setError(null);
    setDrafting(performance.timeOrigin + performance.now());
    await beforeDraft();
    const r = await call<{ call: SalesCallView }>(api(view.id, "/analysis"), "POST");
    setDrafting(null);
    if (r.ok) {
      onChange(r.data.call);
      setDraft(r.data.call.analysis);
      setSaved(JSON.stringify(r.data.call.analysis));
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
  async function send(via: "email" | "sms" | "link") {
    if (via === "email" && !window.confirm(`Email the Bottleneck Analysis to ${email}?`)) return;
    if (via === "sms" && !window.confirm(`Text ${view.name} the link to their Bottleneck Analysis${view.phone ? ` (${view.phone})` : ""}?`)) return;
    if (!(await saveEdits())) return;
    setBusy(via);
    setError(null);
    const r = await call<{ call: SalesCallView }>(api(view.id, "/send"), "POST", { via, ...(via === "email" ? { to: email } : {}) });
    setBusy(null);
    if (!r.ok) return setError(r.error);
    onChange(r.data.call);
    if (via === "link" && r.data.call.shareUrl) window.open(r.data.call.shareUrl, "_blank", "noopener");
    else setSentNote(via === "email" ? `Emailed to ${email}.` : "Texted.");
  }

  const set = (patch: Partial<Analysis>) => setDraft((d) => (d ? { ...d, ...patch } : d));
  const list = <K extends "findings" | "bottlenecks" | "plan">(k: K, i: number, patch: Partial<Analysis[K][number]>) =>
    setDraft((d) => (d ? { ...d, [k]: d[k].map((x, j) => (j === i ? { ...x, ...patch } : x)) } : d));
  const remove = (k: "findings" | "bottlenecks" | "plan", i: number) => setDraft((d) => (d ? { ...d, [k]: d[k].filter((_, j) => j !== i) } : d));
  const area = (value: string, onValue: (v: string) => void, label: string, rows = 3) => (
    <textarea value={value} onChange={(e) => onValue(e.target.value)} rows={rows} aria-label={label} className={`${FIELD} resize-y`} />
  );

  return (
    <Surface elevated className="mt-10 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-[10px] font-black uppercase tracking-[0.16em] text-cyan-300/80">For {view.name.split(/\s+/)[0]}</p>
          <h2 className="mt-1 text-xl font-bold text-white">Bottleneck Analysis</h2>
          <p className="mt-1 text-sm text-neutral-400">Claude reads your notes (handwriting too) and writes their analysis and plan of action. Edit it, then send it.</p>
        </div>
        <Button onClick={() => void write()} disabled={drafting !== null || Boolean(busy)} variant={view.analysis ? "secondary" : "primary"}>
          <Sparkles className="h-4 w-4" /> {view.analysis ? "Write it again" : "Write their analysis"}
        </Button>
      </div>
      {drafting !== null && (
        <div className="mt-4">
          <AiWorking title="Claude is reading your notes and writing their analysis…" startedAt={drafting} note="Usually under a minute." />
        </div>
      )}
      {error && (
        <Notice tone="error" className="mt-4" onClose={() => setError(null)}>
          {error}
        </Notice>
      )}

      {draft && drafting === null && (
        <div className="mt-5 space-y-5">
          <label className="block space-y-1.5">
            <span className="text-xs font-semibold text-neutral-400">Headline</span>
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
          <EditList
            title="What we heard"
            items={draft.findings.map((f) => [f.title, f.summary])}
            onTitle={(i, v) => list("findings", i, { title: v })}
            onBody={(i, v) => list("findings", i, { summary: v })}
            onRemove={(i) => remove("findings", i)}
            onAdd={() => setDraft((d) => (d ? { ...d, findings: [...d.findings, { title: "", summary: "" }] } : d))}
          />
          <EditList
            title="Their biggest bottlenecks"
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
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="secondary" onClick={() => void saveEdits()} disabled={!dirty} busy={busy === "save"}>
              <Check className="h-4 w-4" /> {dirty ? "Save changes" : "Saved"}
            </Button>
            <Button variant="ghost" onClick={() => void send("link")} busy={busy === "link"}>
              <ExternalLink className="h-4 w-4" /> Preview their page
            </Button>
          </div>

          <div className="rounded-2xl border border-white/10 bg-black/20 p-4">
            <p className="text-sm font-bold text-white">Send it</p>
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
                  ? `“Hi ${view.name.split(/\s+/)[0]}, it's Marcel from Nexli. Thanks for the call today. Here are your notes and your plan of action…” + their link`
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
          </div>
        </div>
      )}
    </Surface>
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
