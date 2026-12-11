"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AudioLines, Check, ChevronLeft, Copy, ExternalLink, Headphones, Keyboard, Mail, MessageSquareText, Mic, Pencil, Plus, Sparkles, Trash2, TriangleAlert } from "lucide-react";
import { AiWorking, Button, FIELD, InfoDisclosure } from "@/components/rainmaker";
import { CTA_CLASSES, ConfettiBurst, SECONDARY_BTN, SHIMMER_CONIC, SYNE, ShimmerPill } from "@/components/launch-pad";
import { ErrorStrip, LaunchPadCanvas } from "@/components/creative-studio/canvas";
import { NexliMark } from "@/components/sales-calls/nexli-mark";
import { BottleneckDocument, type DocView } from "@/components/sales-calls/bottleneck-document";
import { NotesDocument } from "@/components/sales-calls/notes-document";
import { DEFAULT_PEN, PenBar, WritingSpace, type PenSettings, type WritingSpaceHandle } from "@/components/sales-calls/ink-pad";
import { DocCover, DocFooter, DocQuestions, DocSectionHead } from "@/components/sales-calls/doc";
import { BODY_FONT, DOC } from "@/lib/sales-calls/doc-style";
import { CLOSE, OPENING, SECTIONS, type CallSection } from "@/lib/sales-calls/template";
import { analysisKey, CLONE_VERSION, emptyNotes, minutesLabel, VOICE_DEFAULT_SPEED, type Analysis, type AnalysisArea, type SalesCallView, type SectionNotes, type Stroke, type VoicePlayback } from "@/lib/sales-calls/types";
import { METHOD, methodArea, STATUS_LABEL, type AreaStatus } from "@/lib/sales-calls/methodology";
import { cleanFunnels, FIT_LABEL, FUNNELS, type FunnelFit, type FunnelPick } from "@/lib/sales-calls/funnels";

/**
 * One sales call (Dec 8 2026), laid out like the engagement composer (Launch
 * Pad: back pill, shimmer pill, Syne heading, numbered steps): 1 · the call
 * notes, a Nexli-branded document: Marcel's
 * question template with a blank space under each section to write in with
 * the Apple Pencil, in white on the page (Marcel: "a Nexli-branded document,
 * kind of like my SOP document … leave a blank space for me to write"). Saved
 * as he writes. 2 · their Bottleneck Analysis (Claude, scored on Nexli's
 * method), edited beside a live preview. 3 · send both documents by email or
 * text, previewed as the prospect will see them.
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
  const [step, setStep] = useState<1 | 2 | 3>(1);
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
  const flushAll = useCallback(async () => {
    for (const s of Object.keys(pending.current)) await flush(s);
  }, [flush]);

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

  const go = async (n: 1 | 2 | 3) => {
    await flushAll();
    setStep(n);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const header = (
    <header className="grid grid-cols-[auto_1fr_auto] items-center gap-3 pt-4 sm:pt-5">
      <Link
        href="/dashboard/sales-calls"
        className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-white/10 px-3 text-xs font-semibold text-neutral-400 transition hover:bg-white/5 hover:text-white"
      >
        <ChevronLeft className="h-3.5 w-3.5" /> Sales calls
      </Link>
      <span className="hidden justify-self-center sm:flex">
        <ShimmerPill conic={SHIMMER_CONIC}>
          <NexliMark className="h-2.5 w-auto" />
          <span className="text-[10px] font-black uppercase tracking-[0.2em] text-white md:text-xs">Sales call</span>
        </ShimmerPill>
      </span>
      <span className="justify-self-end text-right text-[11px] text-neutral-400 sm:w-[140px]" role="status">
        {saving === "saving" ? "Saving…" : saving === "saved" ? "✓ Saved" : saving === "failed" ? "Not saved yet, still trying" : "Saves as you write"}
      </span>
    </header>
  );

  if (error || !view) {
    return (
      <LaunchPadCanvas>
        <div className="mx-auto max-w-5xl px-3 pb-10 sm:px-6">
          {header}
          <div className="mx-auto mt-10 max-w-3xl">{error ? <ErrorStrip>{error}</ErrorStrip> : <div className="h-96 animate-pulse rounded-3xl bg-white/5" />}</div>
        </div>
      </LaunchPadCanvas>
    );
  }

  const a = view.application;
  const made = new Date(view.createdAt);
  const date = (Number.isNaN(made.getTime()) ? new Date() : made).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
  const h = active ? hist[active] : undefined;
  const written = SECTIONS.filter((s) => notes[s.id]?.ink.length || notes[s.id]?.text.trim()).length;
  const lastSent = view.sent[view.sent.length - 1];
  const steps: { label: string; summary: string }[] = [
    { label: "Call notes", summary: `${written} of ${SECTIONS.length} written` },
    { label: "Bottleneck Analysis", summary: view.analysis ? "Written" : "Not written yet" },
    { label: "Send", summary: lastSent ? `Sent ${new Date(lastSent.at).toLocaleDateString("en-US", { month: "short", day: "numeric" })}` : "Not sent yet" },
  ];

  return (
    <LaunchPadCanvas>
      <div className="mx-auto max-w-5xl px-3 pb-10 sm:px-6 sm:pb-20">
        {header}

        <h1 className="lp-card mt-5 text-center text-3xl font-bold tracking-tight text-white sm:mt-8 sm:text-5xl" style={SYNE}>
          {view.name}
        </h1>
        {view.firm && <p className="lp-card mt-2 text-center text-sm text-neutral-400">{view.firm}</p>}

        <nav aria-label="Steps" className="lp-card mx-auto mt-5 flex max-w-3xl items-center gap-1.5 sm:mt-7 sm:gap-2" style={{ animationDelay: "0.05s" }}>
          {steps.map((st, i) => {
            const n = (i + 1) as 1 | 2 | 3;
            const current = n === step;
            const done = n === 1 ? written > 0 : n === 2 ? Boolean(view.analysis) : Boolean(lastSent);
            return (
              <div key={st.label} className={`flex min-w-0 items-center gap-2 ${current ? "flex-1" : "flex-none sm:flex-1"}`}>
                <button
                  type="button"
                  onClick={() => void go(n)}
                  className={`flex min-h-11 min-w-0 flex-1 items-center gap-1.5 rounded-2xl border px-2 py-2 text-left transition sm:gap-2.5 sm:px-3 ${
                    current ? "border-cyan-400/50 bg-cyan-500/10 shadow-lg shadow-cyan-500/10" : "border-white/10 bg-white/[0.04] hover:bg-white/[0.07]"
                  }`}
                >
                  <span
                    className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-black ${
                      current ? "bg-gradient-to-br from-blue-500 to-cyan-400 text-white" : done ? "bg-emerald-500 text-white" : "bg-white/10 text-neutral-400"
                    }`}
                  >
                    {done && !current ? "✓" : n}
                  </span>
                  <span className="min-w-0">
                    <span className={`${current ? "block" : "hidden sm:block"} truncate text-xs font-bold text-white`}>{st.label}</span>
                    <span className="hidden truncate text-[10px] text-neutral-400 sm:block">{st.summary}</span>
                  </span>
                </button>
                {i < steps.length - 1 && <span className={`hidden h-px w-4 shrink-0 sm:block ${done ? "bg-emerald-400/60" : "bg-white/10"}`} />}
              </div>
            );
          })}
        </nav>

        <div className="mt-6 sm:mt-8">
          {step === 1 ? (
            <div className="mx-auto max-w-4xl">
              <article className="lp-card overflow-hidden rounded-3xl border border-white/10 shadow-2xl shadow-black/40" style={{ background: DOC.page, color: DOC.body, fontFamily: BODY_FONT }}>
                <DocCover label="Call notes" title={view.firm || view.name} sub={`Prepared for ${view.name} · ${date}`} />
                <div className="px-5 py-8 sm:px-10">
                  <ProspectFacts view={view} onChange={setView} />
                  {SECTIONS.filter((s) => s.precall).map((s) => (
                    <div key={s.id} className="mt-8 rounded-3xl border border-dashed border-cyan-400/30 bg-cyan-500/[0.04] p-4 sm:p-6">
                      <SectionBlock
                        section={s}
                        notes={notes[s.id] ?? emptyNotes()}
                        revenue={null}
                        website={a?.website ?? null}
                        pen={pen}
                        spaceRef={(el) => {
                          spaces.current[s.id] = el;
                        }}
                        onChange={(patch) => change(s.id, patch)}
                        onUsed={() => setActive(s.id)}
                        onHistory={(u, r) => setHist((x) => ({ ...x, [s.id]: { u, r } }))}
                      />
                    </div>
                  ))}
                  <YoursOnly>{OPENING}</YoursOnly>
                  <div className="mt-10 space-y-12">
                    {SECTIONS.filter((s) => !s.precall).map((s) => (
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

              <div className="mt-6 flex justify-end">
                <button type="button" onClick={() => void go(2)} className={`${CTA_CLASSES} w-full sm:w-auto`}>
                  Continue · their Bottleneck Analysis →
                </button>
              </div>
            </div>
          ) : step === 2 ? (
            <AnalysisStep view={view} date={date} onChange={setView} beforeDraft={flushAll} onBack={() => void go(1)} onNext={() => void go(3)} />
          ) : (
            <SendStep view={view} notes={notes} date={date} onChange={setView} beforeSend={flushAll} onBack={() => void go(2)} onNotes={() => void go(1)} />
          )}
        </div>
      </div>
    </LaunchPadCanvas>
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
  website,
  pen,
  spaceRef,
  onChange,
  onUsed,
  onHistory,
}: {
  section: CallSection;
  notes: SectionNotes;
  revenue: string | null;
  /** Their website (the pre-call look). */
  website?: string | null;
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
        {section.precall &&
          (website ? (
            <a
              href={website.startsWith("http") ? website : `https://${website}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-cyan-400/40 bg-cyan-500/10 px-4 text-xs font-bold text-cyan-100 transition hover:bg-cyan-500/20"
            >
              Open their website <ExternalLink className="h-3.5 w-3.5" />
            </a>
          ) : (
            <p className="text-xs" style={{ color: DOC.muted }}>
              No website on their application
            </p>
          ))}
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

const lpLabel = "text-[10px] font-black uppercase tracking-[0.2em] text-neutral-400";
/** JSON with object keys sorted, so a saved analysis and the draft compare equal whatever order their keys were added in. */
const stableJson = (v: unknown) =>
  JSON.stringify(v ?? null, (_k, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) : x));
const lpCard = "rounded-3xl border border-white/10 bg-white/[0.04] p-5";

/** Step 2: Claude's Bottleneck Analysis from the notes, edited beside a live preview of the document they'll get. */
function AnalysisStep({
  view,
  date,
  onChange,
  beforeDraft,
  onBack,
  onNext,
}: {
  view: SalesCallView;
  date: string;
  onChange: (v: SalesCallView) => void;
  beforeDraft: () => Promise<void>;
  onBack: () => void;
  onNext: () => void;
}) {
  const [drafting, setDrafting] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<Analysis | null>(view.analysis);
  const [saved, setSaved] = useState(stableJson(view.analysis));
  const [busy, setBusy] = useState<string | null>(null);
  const [docView, setDocView] = useState<DocView>("listen");
  const dirty = draft !== null && stableJson(draft) !== saved;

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
      setSaved(stableJson(r.data.call.analysis));
    } else setError(r.error);
  }
  /** Claude picks just the funnel (an analysis from before it existed, or to pick again); his other edits are saved first and kept. */
  async function pickFunnels() {
    if (draft?.funnels && !window.confirm("Have Claude pick their funnel again? Your edits to the funnel will be replaced.")) return;
    if (!(await saveEdits())) return;
    setError(null);
    setBusy("funnels");
    const r = await call<{ call: SalesCallView }>(api(view.id, "/analysis"), "POST", { only: "funnels" });
    setBusy(null);
    if (r.ok) {
      onChange(r.data.call);
      setDraft(r.data.call.analysis);
      setSaved(stableJson(r.data.call.analysis));
    } else setError(r.error);
  }
  async function removeAnalysis() {
    if (!window.confirm("Take the analysis off? They'll get the call notes only.")) return;
    setBusy("remove");
    const r = await call<{ call: SalesCallView }>(api(view.id), "PATCH", { analysis: null });
    setBusy(null);
    if (r.ok) {
      onChange(r.data.call);
      setDraft(null);
      setSaved(stableJson(null));
    } else setError(r.error);
  }
  async function saveEdits(): Promise<boolean> {
    if (!draft || !dirty) return true;
    setBusy("save");
    const r = await call<{ call: SalesCallView }>(api(view.id), "PATCH", { analysis: draft });
    setBusy(null);
    if (r.ok) {
      onChange(r.data.call);
      setSaved(stableJson(r.data.call.analysis));
      return true;
    }
    setError(r.error);
    return false;
  }

  const set = (patch: Partial<Analysis>) => setDraft((d) => (d ? { ...d, ...patch } : d));
  const setArea = (id: string, patch: Partial<AnalysisArea>) => setDraft((d) => (d ? { ...d, areas: (d.areas ?? []).map((x) => (x.id === id ? { ...x, ...patch } : x)) } : d));
  const list = <K extends "bottlenecks" | "plan">(k: K, i: number, patch: Partial<Analysis[K][number]>) =>
    setDraft((d) => (d ? { ...d, [k]: d[k].map((x, j) => (j === i ? { ...x, ...patch } : x)) } : d));
  const remove = (k: "bottlenecks" | "plan", i: number) => setDraft((d) => (d ? { ...d, [k]: d[k].filter((_, j) => j !== i) } : d));
  const area = (value: string, onValue: (v: string) => void, label: string, rows = 3) => (
    <textarea value={value} onChange={(e) => onValue(e.target.value)} rows={rows} aria-label={label} className={`${FIELD} resize-y`} />
  );

  const footer = (
    <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
      <button type="button" onClick={onBack} className={`${SECONDARY_BTN} w-full sm:w-auto`}>
        ← Back to the notes
      </button>
      <button
        type="button"
        onClick={async () => {
          if (await saveEdits()) onNext();
        }}
        className={`${CTA_CLASSES} w-full sm:w-auto`}
      >
        {view.analysis ? "Continue · send it →" : "Skip · send just the notes →"}
      </button>
    </div>
  );

  if (drafting !== null) {
    return (
      <div className="mx-auto max-w-3xl space-y-5">
        <AiWorking title="Claude is reading your notes and scoring the firm…" startedAt={drafting} note="Your handwriting, area by area, against Nexli's method. Usually under a minute." />
      </div>
    );
  }

  if (!draft) {
    return (
      <div className="mx-auto max-w-3xl space-y-5">
        {error && <ErrorStrip onClose={() => setError(null)}>{error}</ErrorStrip>}
        <div className="lp-card rounded-3xl border border-cyan-400/25 bg-gradient-to-br from-blue-600/[0.14] via-white/[0.03] to-cyan-500/[0.10] p-6 text-center sm:p-10">
          <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-cyan-500/15 ring-1 ring-cyan-400/30">
            <Sparkles className="h-6 w-6 text-cyan-200" />
          </span>
          <p className="mt-4 text-xl font-bold text-white sm:text-2xl" style={SYNE}>
            Their Bottleneck Analysis
          </p>
          <p className="mx-auto mt-2 max-w-xl text-sm text-neutral-400">
            Claude reads your handwritten notes, your pre-call look included, and breaks them down the Nexli way. It leads with their real growth numbers, then scores{" "}
            {METHOD.map((m) => m.name.toLowerCase()).join(", ").replace(/, ([^,]*)$/, " and $1")}, each with what we heard, what it&apos;s costing them and what good looks
            like. Then their #1 bottleneck and a plan of action, as its own Nexli document.
          </p>
          <button type="button" onClick={() => void write()} className={`${CTA_CLASSES} mx-auto mt-6`}>
            <Sparkles className="h-4 w-4" /> Write their analysis
          </button>
          <div className="mx-auto mt-6 max-w-xl text-left">
            <InfoDisclosure summary="How Claude scores it (Nexli's method)">
              <ol className="mt-2 space-y-2.5 rounded-2xl border border-white/10 bg-black/30 p-4">
                {METHOD.map((m, i) => (
                  <li key={m.id} className="text-xs leading-relaxed text-neutral-300">
                    <span className="font-bold text-white">
                      {i + 1}. {m.name}.
                    </span>{" "}
                    {m.good}
                  </li>
                ))}
              </ol>
            </InfoDisclosure>
          </div>
        </div>
        {footer}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {error && <ErrorStrip onClose={() => setError(null)}>{error}</ErrorStrip>}
      <div className="grid gap-5 lg:grid-cols-[minmax(0,420px)_1fr]">
        <div className="space-y-4">
          <VoiceNoteCard view={view} draftKey={analysisKey(draft)} beforeMake={saveEdits} onChange={onChange} onMade={() => setDocView("listen")} />
          <div className={lpCard}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className={lpLabel}>Bottleneck Analysis</p>
              <div className="flex gap-1">
                <button type="button" onClick={() => void removeAnalysis()} disabled={Boolean(busy)} className="inline-flex min-h-9 items-center gap-1 rounded-full px-2.5 text-[11px] font-semibold text-neutral-400 hover:text-rose-300">
                  <Trash2 className="h-3.5 w-3.5" /> Take it off
                </button>
                <button type="button" onClick={() => void write()} disabled={Boolean(busy)} className="inline-flex min-h-9 items-center gap-1 rounded-full px-2.5 text-[11px] font-semibold text-cyan-300 hover:text-white">
                  <Sparkles className="h-3.5 w-3.5" /> Write it again
                </button>
              </div>
            </div>
            <div className="mt-4 space-y-4">
              <label className="block space-y-1.5">
                <span className="text-xs font-semibold text-neutral-400">Headline</span>
                <input value={draft.headline} onChange={(e) => set({ headline: e.target.value })} className={FIELD} />
              </label>
              <label className="block space-y-1.5">
                <span className="text-xs font-semibold text-neutral-400">Opening</span>
                {area(draft.intro, (v) => set({ intro: v }), "Opening")}
              </label>
              <div className="space-y-1.5 rounded-2xl border border-amber-400/25 bg-amber-500/[0.06] p-3">
                <span className="block text-xs font-semibold text-amber-200">What it leads with · the real numbers</span>
                <input
                  value={draft.lead?.title ?? ""}
                  onChange={(e) => set({ lead: { title: e.target.value, body: draft.lead?.body ?? "" } })}
                  placeholder="e.g. You don't count net new clients"
                  aria-label="The real numbers: headline"
                  className={FIELD}
                />
                {area(draft.lead?.body ?? "", (v) => set({ lead: { title: draft.lead?.title ?? "", body: v } }), "The real numbers")}
              </div>
              <label className="block space-y-1.5">
                <span className="text-xs font-semibold text-neutral-400">Where they want to be</span>
                {area(draft.goal, (v) => set({ goal: v }), "Where they want to be", 2)}
              </label>
              <label className="flex cursor-pointer items-start gap-3 rounded-2xl border border-cyan-400/25 bg-cyan-500/[0.06] p-3">
                <input
                  type="checkbox"
                  checked={draft.offer !== false}
                  onChange={(e) => set({ offer: e.target.checked })}
                  className="mt-0.5 h-5 w-5 shrink-0 accent-cyan-500 sm:h-4 sm:w-4"
                />
                <span className="min-w-0">
                  <span className="block text-xs font-bold text-white">Show what&apos;s included and the price at the bottom</span>
                  <span className="mt-0.5 block text-[11px] leading-snug text-neutral-400">
                    What working with Nexli includes, the pricing laid out like the booking page, your number and the follow-up call link.
                  </span>
                </span>
              </label>
            </div>
          </div>

          <div className={lpCard}>
            <p className={lpLabel}>The {METHOD.length} areas</p>
            <div className="mt-3 space-y-2">
              {(draft.areas ?? []).map((x) => (
                <details key={x.id} className="group rounded-2xl border border-white/10 bg-white/[0.03]" open={x.status !== "not-discussed" && x.status !== "in-place"}>
                  <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-2 px-3.5 py-2 [&::-webkit-details-marker]:hidden">
                    <span className="text-sm font-bold text-white">{x.name}</span>
                    <select
                      value={x.status}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) => setArea(x.id, { status: e.target.value as AreaStatus })}
                      aria-label={`${x.name} status`}
                      className="min-h-9 rounded-full border border-white/10 bg-white/[0.06] px-3 text-xs font-bold text-white outline-none focus:border-cyan-400/60"
                    >
                      {(Object.keys(STATUS_LABEL) as AreaStatus[]).map((k) => (
                        <option key={k} value={k}>
                          {STATUS_LABEL[k]}
                        </option>
                      ))}
                    </select>
                  </summary>
                  {x.status !== "not-discussed" && (
                    <div className="space-y-2 px-3.5 pb-3.5">
                      <label className="block space-y-1">
                        <span className="text-[11px] font-semibold text-neutral-500">In one line (the short version shows this)</span>
                        <input value={x.brief ?? ""} onChange={(e) => setArea(x.id, { brief: e.target.value })} placeholder="What's off and what it costs them" className={FIELD} />
                      </label>
                      {(
                        [
                          ["heard", methodArea(x.id)?.heardLabel ?? "What we heard"],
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
                  )}
                </details>
              ))}
            </div>
          </div>

          <div className={`${lpCard} space-y-5`}>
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
            <FunnelEditor picks={draft.funnels} busy={busy} onPicks={(funnels) => set({ funnels })} onPick={() => void pickFunnels()} />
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
        </div>

        <div className="min-w-0">
          <div className="lg:sticky lg:top-4">
            <p className={`${lpLabel} mb-2`}>What they&apos;ll see{dirty ? " · as you edit" : ""}</p>
            <div className="cs-scroll lg:max-h-[calc(100dvh-3rem)] lg:overflow-y-auto lg:pr-1">
              <BottleneckDocument
                embedded
                name={view.name}
                firm={view.firm}
                date={view.createdAt || date}
                analysis={draft}
                notesHref={null}
                voice={playback(view)}
                view={docView}
                onView={setDocView}
              />
            </div>
          </div>
        </div>
      </div>
      {footer}
    </div>
  );
}

/** Step 3: send them both documents, previewed as they'll see them; a sent card when it's gone. */
function SendStep({
  view,
  notes,
  date,
  onChange,
  beforeSend,
  onBack,
  onNotes,
}: {
  view: SalesCallView;
  notes: Record<string, SectionNotes>;
  date: string;
  onChange: (v: SalesCallView) => void;
  beforeSend: () => Promise<void>;
  onBack: () => void;
  onNotes: () => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [email, setEmail] = useState(view.email ?? "");
  const [tab, setTab] = useState<"analysis" | "notes">(view.analysis ? "analysis" : "notes");
  const [docView, setDocView] = useState<DocView>("listen");
  // Daniela's voice note was made before the analysis last changed.
  const staleVoice = Boolean(view.voice && view.analysis && view.voice.analysisKey !== analysisKey(view.analysis));
  const [sent, setSent] = useState<{ via: "email" | "sms"; to: string } | null>(null);
  const [burst, setBurst] = useState(0);
  const [copied, setCopied] = useState(false);
  const first = view.name.split(/\s+/)[0];
  const what = view.analysis ? "their Bottleneck Analysis and call notes" : "their call notes";

  async function send(via: "email" | "sms" | "link" | "notes") {
    if (via === "email" && !window.confirm(`Email ${what} to ${email}?`)) return;
    if (via === "sms" && !window.confirm(`Text ${view.name} the link to ${what}${view.phone ? ` (${view.phone})` : ""}?`)) return;
    await beforeSend();
    setBusy(via);
    setError(null);
    const r = await call<{ call: SalesCallView }>(api(view.id, "/send"), "POST", { via: via === "notes" ? "link" : via, ...(via === "email" ? { to: email } : {}) });
    setBusy(null);
    if (!r.ok) return setError(r.error);
    onChange(r.data.call);
    if (via === "link" || via === "notes") {
      if (r.data.call.shareUrl) window.open(via === "notes" ? `${r.data.call.shareUrl}/notes` : r.data.call.shareUrl, "_blank", "noopener");
      return;
    }
    setSent({ via, to: via === "email" ? email : (view.phone ?? "their phone") });
    setBurst((b) => b + 1);
  }
  async function copyLink() {
    const url = view.shareUrl;
    if (!url) return;
    await navigator.clipboard.writeText(url).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  if (sent) {
    return (
      <>
        <ConfettiBurst burst={burst} />
        <div className="lp-card mx-auto max-w-2xl rounded-3xl border border-emerald-400/30 bg-gradient-to-br from-emerald-500/10 via-white/[0.03] to-cyan-500/10 p-5 text-center shadow-2xl shadow-emerald-600/10 sm:p-8">
          <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-emerald-500/20 text-3xl text-emerald-200 ring-1 ring-emerald-400/40" style={{ animation: "lp-check-bounce 0.6s ease-out both" }}>
            ✓
          </span>
          <p className="mt-4 text-lg font-bold text-white" style={SYNE}>
            {first}&apos;s {view.analysis ? "Bottleneck Analysis is" : "call notes are"} on the way
          </p>
          <p className="mt-1 text-sm text-neutral-400">
            {sent.via === "email" ? "They'll get an email" : "They'll get a text"} with a link to {view.analysis ? "their analysis, with the call notes a tap away" : "their notes"}.
          </p>
          <div className="mt-5 flex flex-wrap items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.04] p-3 text-left">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-blue-500 to-cyan-400 text-sm font-black text-white">{view.name.charAt(0).toUpperCase()}</span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-semibold text-white">{view.name}</span>
              <span className="block truncate text-[11px] text-neutral-400">{sent.to}</span>
            </span>
            {view.shareUrl && (
              <button
                type="button"
                onClick={() => void copyLink()}
                className={`min-h-10 w-full shrink-0 rounded-full px-3 text-xs font-bold transition sm:min-h-0 sm:w-auto sm:py-1.5 sm:text-[11px] ${copied ? "bg-emerald-500/25 text-emerald-100" : "bg-white/10 text-white hover:bg-white/20"}`}
              >
                {copied ? "✓ Copied" : "Copy their link"}
              </button>
            )}
          </div>
          <div className="mt-6 flex flex-col justify-center gap-2 sm:flex-row sm:flex-wrap">
            {view.shareUrl && (
              <a href={view.shareUrl} target="_blank" rel="noopener noreferrer" className={CTA_CLASSES}>
                See what they see
              </a>
            )}
            <button type="button" onClick={() => setSent(null)} className={SECONDARY_BTN}>
              Send it another way
            </button>
            <Link href="/dashboard/sales-calls" className={SECONDARY_BTN}>
              All sales calls
            </Link>
          </div>
        </div>
      </>
    );
  }

  return (
    <div className="space-y-5">
      {error && <ErrorStrip onClose={() => setError(null)}>{error}</ErrorStrip>}
      <div className="grid gap-5 lg:grid-cols-[minmax(0,380px)_1fr]">
        <div className="space-y-4">
          <div className={lpCard}>
            <p className={lpLabel}>Sending</p>
            <p className="mt-2 text-sm text-neutral-300">
              {view.analysis ? (
                <>
                  <span className="font-semibold text-white">Two Nexli documents:</span> their Bottleneck Analysis, with your handwritten call notes a tap away.
                </>
              ) : (
                <>
                  <span className="font-semibold text-white">Your handwritten call notes</span> as a Nexli document.{" "}
                  <button type="button" onClick={onBack} className="font-semibold text-cyan-300 hover:text-white">
                    Write their analysis
                  </button>{" "}
                  to send that too.
                </>
              )}
            </p>
            {view.analysis && view.voice && (
              <p className="mt-2 flex items-start gap-1.5 text-xs text-cyan-200">
                <Headphones className="mt-0.5 h-3.5 w-3.5 shrink-0" /> Their page opens on Daniela&apos;s {minutesLabel(view.voice.seconds)} voice note, with the written analysis a tap away.
              </p>
            )}
            {staleVoice && (
              <p className="mt-2 flex items-start gap-1.5 rounded-xl border border-amber-400/30 bg-amber-500/[0.08] p-2.5 text-xs text-amber-100">
                <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-300" />
                <span>
                  Daniela&apos;s voice note was made before your last changes to the analysis.{" "}
                  <button type="button" onClick={onBack} className="font-bold text-white underline underline-offset-2">
                    Make it again
                  </button>{" "}
                  in step 2 so they match.
                </span>
              </p>
            )}
            <p className="mt-2 text-[11px] text-neutral-500">Your coaching notes, the tie-down and the offer line are never in them.</p>
          </div>

          <div className={lpCard}>
            <p className={lpLabel}>By email</p>
            <input value={email} onChange={(e) => setEmail(e.target.value)} inputMode="email" placeholder="their@email.com" aria-label="Their email" className={`${FIELD} mt-3`} />
            <button type="button" onClick={() => void send("email")} disabled={!email.trim() || Boolean(busy)} className={`${CTA_CLASSES} mt-3 w-full`}>
              <Mail className="h-4 w-4" /> {busy === "email" ? "Sending…" : `Email it to ${first}`}
            </button>
          </div>

          <div className={lpCard}>
            <p className={lpLabel}>By text</p>
            {view.ghlContactId ? (
              <>
                <p className="mt-2 rounded-2xl border border-white/10 bg-black/20 px-3.5 py-3 text-xs leading-relaxed text-neutral-300">
                  Hi {first}, it&apos;s Marcel from Nexli. Thanks for the call today. Here are your notes{view.analysis ? " and your plan of action" : ""} from our Bottleneck Analysis: <span className="text-cyan-300">their link</span>
                </p>
                <button type="button" onClick={() => void send("sms")} disabled={Boolean(busy)} className={`${SECONDARY_BTN} mt-3 inline-flex w-full items-center justify-center gap-2`}>
                  <MessageSquareText className="h-4 w-4" /> {busy === "sms" ? "Sending…" : `Text it to ${first}`}
                </button>
              </>
            ) : (
              <p className="mt-2 text-xs text-neutral-400">Texts go through GHL: start the notes from their Pipeline card so they&apos;re linked to their contact.</p>
            )}
          </div>

          {view.sent.length > 0 && (
            <div className={lpCard}>
              <p className={lpLabel}>Sent</p>
              <ul className="mt-2 space-y-1.5 text-xs text-neutral-300">
                {view.sent.map((s, i) => (
                  <li key={i} className="flex items-center justify-between gap-2">
                    <span className="truncate">
                      {s.via === "email" ? "Emailed" : "Texted"} {s.to}
                    </span>
                    <span className="shrink-0 text-neutral-500">{new Date(s.at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</span>
                  </li>
                ))}
              </ul>
              {view.shareUrl && (
                <button type="button" onClick={() => void copyLink()} className="mt-3 inline-flex min-h-9 items-center gap-1.5 text-[11px] font-semibold text-cyan-300 hover:text-white">
                  <Copy className="h-3.5 w-3.5" /> {copied ? "Copied" : "Copy their link"}
                </button>
              )}
            </div>
          )}
        </div>

        <div className="min-w-0">
          <div className="lg:sticky lg:top-4">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex rounded-full border border-white/10 bg-white/[0.04] p-1 text-xs font-bold">
                {(
                  [
                    ["analysis", "Bottleneck Analysis"],
                    ["notes", "Call notes"],
                  ] as const
                )
                  .filter(([k]) => k === "notes" || view.analysis)
                  .map(([k, label]) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => setTab(k)}
                      className={`min-h-9 rounded-full px-3.5 transition ${tab === k ? "bg-gradient-to-r from-blue-600 to-cyan-500 text-white shadow-lg shadow-blue-500/30" : "text-neutral-400 hover:text-white"}`}
                    >
                      {label}
                    </button>
                  ))}
              </div>
              <button type="button" onClick={() => void send(tab === "notes" ? "notes" : "link")} disabled={Boolean(busy)} className="inline-flex min-h-9 items-center gap-1.5 text-[11px] font-semibold text-neutral-400 hover:text-white">
                <ExternalLink className="h-3.5 w-3.5" /> Open their page
              </button>
            </div>
            <div className="cs-scroll lg:max-h-[calc(100dvh-3rem)] lg:overflow-y-auto lg:pr-1">
              {tab === "analysis" && view.analysis ? (
                <BottleneckDocument
                  embedded
                  name={view.name}
                  firm={view.firm}
                  date={view.createdAt || date}
                  analysis={view.analysis}
                  notesHref={null}
                  voice={playback(view)}
                  view={docView}
                  onView={setDocView}
                />
              ) : (
                <NotesDocument embedded name={view.name} firm={view.firm} date={view.createdAt || date} notes={notes} application={view.application} />
              )}
            </div>
          </div>
        </div>
      </div>
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
        <button type="button" onClick={onBack} className={`${SECONDARY_BTN} w-full sm:w-auto`}>
          ← Back to the analysis
        </button>
        <button type="button" onClick={onNotes} className={`${SECONDARY_BTN} w-full sm:w-auto`}>
          Back to the notes
        </button>
      </div>
    </div>
  );
}

/** The voice note as the document plays it. */
const playback = (v: SalesCallView): VoicePlayback | null => (v.voice ? { src: v.voice.src, seconds: v.voice.seconds, cues: v.voice.cues } : null);

/**
 * Daniela's voice note (Dec 8 2026): the simple version of their analysis,
 * one voice note of Daniela walking them through every point. The first one
 * learns her voice from her previous videos (Marcel: "just pull her voice
 * from the previous videos"); edit what she says and record again; a warning
 * when the analysis changed since.
 */
function VoiceNoteCard({
  view,
  draftKey,
  beforeMake,
  onChange,
  onMade,
}: {
  view: SalesCallView;
  /** analysisKey() of the analysis as it stands on the page (edits included). */
  draftKey: string;
  /** Saves Marcel's edits first (she reads the saved analysis). */
  beforeMake: () => Promise<boolean>;
  onChange: (v: SalesCallView) => void;
  onMade: () => void;
}) {
  // Her voice for voice notes (learned from her previous videos the first time one is made).
  const [voice, setVoice] = useState<{ id: string; name: string; kind?: "clone" | "pasted"; version?: number } | null | undefined>(undefined);
  const [setup, setSetup] = useState(false);
  const [pasted, setPasted] = useState("");
  const [busy, setBusy] = useState<"clone" | "paste" | "make" | "record" | "remove" | null>(null);
  const [started, setStarted] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [script, setScript] = useState(view.voice?.script ?? "");
  const note = view.voice;
  const stale = Boolean(note && note.analysisKey !== draftKey);
  const edited = Boolean(note && script.trim() && script.trim() !== note.script.trim());

  useEffect(() => {
    let live = true;
    void call<{ voice: { id: string; name: string } | null }>("/api/dashboard/sales-calls/voice", "GET").then((r) => {
      if (live) setVoice(r.ok ? r.data.voice : null);
    });
    return () => {
      live = false;
    };
  }, []);
  // A new recording brings its script (React's "adjust state when a prop changes").
  const [scriptOf, setScriptOf] = useState(view.voice?.madeAt ?? "");
  if ((view.voice?.madeAt ?? "") !== scriptOf) {
    setScriptOf(view.voice?.madeAt ?? "");
    setScript(view.voice?.script ?? "");
  }

  async function setUpVoice(body: { clone: true } | { voiceId: string }) {
    setError(null);
    setBusy("clone" in body ? "clone" : "paste");
    setStarted(performance.timeOrigin + performance.now());
    const r = await call<{ voice: { id: string; name: string } }>("/api/dashboard/sales-calls/voice", "POST", body);
    setBusy(null);
    if (!r.ok) return setError(r.error);
    setVoice(r.data.voice);
    setSetup(false);
    setPasted("");
  }
  async function make(action: "make" | "record") {
    if (action === "make" && note && !window.confirm("Have Claude write Daniela's voice note again from the analysis and record it? It replaces this one.")) return;
    setError(null);
    if (!(await beforeMake())) return;
    setBusy(action);
    setStarted(performance.timeOrigin + performance.now());
    const r = await call<{ call: SalesCallView; voice: { id: string; name: string } }>(api(view.id, "/voice"), "POST", action === "make" ? { action } : { action, script });
    setBusy(null);
    if (!r.ok) return setError(r.error);
    onChange(r.data.call);
    if (r.data.voice) setVoice(r.data.voice);
    onMade();
  }
  async function remove() {
    if (!window.confirm("Take Daniela's voice note off? Their page goes back to the written analysis only.")) return;
    setBusy("remove");
    const r = await call<{ call: SalesCallView }>(api(view.id, "/voice"), "DELETE");
    setBusy(null);
    if (!r.ok) return setError(r.error);
    onChange(r.data.call);
  }

  // No voice yet, or one learned the older way (learned again on this voice note).
  const firstTime = !voice || (voice.kind === "clone" && (voice.version ?? 1) < CLONE_VERSION);
  const working =
    busy === "make" || busy === "record" || busy === "clone" ? (
      <AiWorking
        title={
          busy === "clone"
            ? "Learning Daniela's voice from her previous videos…"
            : busy === "make"
              ? firstTime
                ? "Learning Daniela's voice from her previous videos, then Claude writes what she says and she records it…"
                : "Claude is writing what Daniela says, then she records it…"
              : "Daniela is recording your edits…"
        }
        startedAt={started}
        note={busy === "clone" ? "About a minute." : busy === "make" && firstTime ? "The first one takes two or three minutes. After that, about a minute." : "Usually about a minute for a four-minute voice note."}
      />
    ) : null;

  const setupPanel = (
    <div className="mt-3 space-y-3">
      <p className="text-xs leading-relaxed text-neutral-400">
        {voice ? `Her voice for voice notes: ${voice.name}.` : "Her voice for voice notes is learned from her previous videos in Creative Studio."}
      </p>
      <Button onClick={() => void setUpVoice({ clone: true })} disabled={Boolean(busy)} busy={busy === "clone"}>
        <AudioLines className="h-4 w-4" /> {voice ? "Learn it again from her videos" : "Learn it from her videos"}
      </Button>
      <div className="flex gap-2">
        <input value={pasted} onChange={(e) => setPasted(e.target.value)} placeholder="Or paste an ElevenLabs voice ID" aria-label="ElevenLabs voice ID" className={`${FIELD} min-w-0 flex-1`} />
        <Button variant="secondary" onClick={() => void setUpVoice({ voiceId: pasted.trim() })} disabled={!pasted.trim() || Boolean(busy)} busy={busy === "paste"}>
          Use it
        </Button>
      </div>
      <button type="button" onClick={() => setSetup(false)} className="block text-[11px] font-semibold text-neutral-400 hover:text-white">
        Done
      </button>
    </div>
  );

  return (
    <div className="rounded-3xl border border-cyan-400/25 bg-gradient-to-br from-blue-600/[0.12] via-white/[0.03] to-cyan-500/[0.08] p-5">
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-cyan-500/15 ring-1 ring-cyan-400/30">
          <Headphones className="h-5 w-5 text-cyan-200" />
        </span>
        <div className="min-w-0">
          <p className="text-sm font-bold text-white">Daniela&apos;s voice note</p>
          <p className="mt-0.5 text-xs leading-relaxed text-neutral-400">
            The simple version: Daniela walks them through every point of the analysis, then how everything below it solves those problems, and says your personal number out loud. Their page opens on it, with the written analysis a tap away.
          </p>
        </div>
      </div>
      {error && (
        <div className="mt-3">
          <ErrorStrip onClose={() => setError(null)}>{error}</ErrorStrip>
        </div>
      )}
      {error && /voice slots/i.test(error) && !working && (
        <SlotsPanel
          onRetry={() => {
            setError(null);
            void make("make");
          }}
        />
      )}
      {working ? (
        <div className="mt-4">{working}</div>
      ) : voice === undefined ? (
        <p className="mt-4 text-xs text-neutral-500">Loading…</p>
      ) : setup ? (
        setupPanel
      ) : !note ? (
        <div className="mt-4 space-y-2">
          <button type="button" onClick={() => void make("make")} className={`${CTA_CLASSES} w-full`}>
            <Mic className="h-4 w-4" /> Make Daniela&apos;s voice note
          </button>
          <p className="text-[11px] text-neutral-500">
            Claude writes what she says from the analysis as it is now, then ElevenLabs records it in her voice
            {voice ? ", learned from her previous videos." : ". The first time, it learns her voice from her previous videos in Creative Studio."}{" "}
            {voice && (
              <button type="button" onClick={() => setSetup(true)} className="font-semibold text-neutral-400 underline-offset-2 hover:text-white hover:underline">
                Change voice
              </button>
            )}
          </p>
        </div>
      ) : (
        <div className="mt-4 space-y-3">
          {stale && (
            <div className="flex items-start gap-2 rounded-2xl border border-amber-400/30 bg-amber-500/[0.08] p-3 text-xs text-amber-100">
              <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
              <span className="min-w-0">
                The analysis changed since she recorded this.{" "}
                <button type="button" onClick={() => void make("make")} className="font-bold text-white underline underline-offset-2">
                  Make it again
                </button>{" "}
                so what she says matches.
              </span>
            </div>
          )}
          <audio
            key={note.madeAt}
            controls
            preload="metadata"
            src={note.src}
            className="w-full"
            // At 1.25×, the speed their page plays it at (Dec 10 2026).
            ref={(el) => {
              if (el) el.defaultPlaybackRate = el.playbackRate = VOICE_DEFAULT_SPEED;
            }}
          />
          <p className="text-[11px] text-neutral-500">
            {minutesLabel(note.seconds)} at {VOICE_DEFAULT_SPEED}× · made {new Date(note.madeAt).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })} ·{" "}
            <button type="button" onClick={() => setSetup(true)} className="font-semibold text-neutral-400 underline-offset-2 hover:text-white hover:underline">
              Change voice
            </button>
          </p>
          <label className="block space-y-1.5">
            <span className="text-xs font-semibold text-neutral-400">What she says (edit it, then record your edits)</span>
            <textarea value={script} onChange={(e) => setScript(e.target.value)} rows={8} className={`${FIELD} resize-y text-[13px] leading-relaxed`} />
            <span className="block text-right text-[10px] tabular-nums text-neutral-500">{script.length.toLocaleString()} characters</span>
          </label>
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => void make("record")} disabled={!edited || Boolean(busy)}>
              <Mic className="h-4 w-4" /> Record my edits
            </Button>
            <Button variant="secondary" onClick={() => void make("make")} disabled={Boolean(busy)}>
              <Sparkles className="h-4 w-4" /> Write it again
            </Button>
            <button type="button" onClick={() => void remove()} disabled={Boolean(busy)} className="inline-flex min-h-9 items-center gap-1 rounded-full px-2.5 text-[11px] font-semibold text-neutral-400 hover:text-rose-300">
              <Trash2 className="h-3.5 w-3.5" /> Take it off
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

type SlotKind = "daniela" | "avatar" | "portal" | "leftover" | "other" | "library";
interface SlotRow {
  id: string;
  name: string;
  category: string;
  createdAt: string | null;
  kind: SlotKind;
  avatar: string | null;
  slot: boolean;
}
interface SlotsData {
  used: number | null;
  limit: number | null;
  voices: SlotRow[];
}

/**
 * What fills the ElevenLabs voice slots (Dec 8 2026, Marcel: "I deleted a
 * couple of voices but it still says I have 30 out of 30", then "Keep all of
 * the voices for all of the AI avatars but if there are any that are extra
 * … get rid of them. If there is a way to add a slot or two, let me know").
 * AI avatar voices, Daniela's and the portal's are kept (the server refuses
 * them); the leftovers the portal made go with one tap; voices made in
 * ElevenLabs outside the portal go one at a time. Shown when ElevenLabs says
 * it's full.
 */
function SlotsPanel({ onRetry }: { onRetry: () => void }) {
  const [data, setData] = useState<SlotsData | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    void call<SlotsData>("/api/dashboard/sales-calls/voice/slots", "GET").then((r) => {
      if (!live) return;
      if (r.ok) setData(r.data);
      else setErr(r.error);
    });
    return () => {
      live = false;
    };
  }, []);

  async function remove(ids: string[], what: string) {
    if (!window.confirm(`Delete ${what} from your ElevenLabs? It can't be undone.`)) return;
    setErr(null);
    setDeleting(ids.length > 1 ? "all" : ids[0]);
    const r = await call<SlotsData>("/api/dashboard/sales-calls/voice/slots", "DELETE", { voiceIds: ids });
    setDeleting(null);
    if (r.ok) setData(r.data);
    else setErr(r.error);
  }

  const of = (k: SlotKind) => data?.voices.filter((v) => v.kind === k) ?? [];
  const leftovers = of("leftover");
  const others = of("other");
  const kept = data?.voices.filter((v) => v.slot && (v.kind === "avatar" || v.kind === "daniela" || v.kind === "portal")) ?? [];
  const free = data && data.limit !== null && data.used !== null ? data.limit - data.used : null;
  const date = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" }) : "");
  const row = (v: SlotRow, action: React.ReactNode) => (
    <li key={v.id} className="flex items-center justify-between gap-2 rounded-xl border border-white/[0.06] bg-white/[0.03] px-3 py-2">
      <span className="min-w-0">
        <span className="block truncate text-xs font-semibold text-white">{v.name}</span>
        <span className="block truncate text-[10px] text-neutral-500">
          {v.category === "generated" ? "Voice Design" : v.category === "cloned" ? "Cloned" : v.category}
          {v.createdAt ? ` · ${date(v.createdAt)}` : ""}
        </span>
      </span>
      {action}
    </li>
  );

  return (
    <div className="mt-3 space-y-3 rounded-2xl border border-white/10 bg-black/25 p-3">
      <div>
        <p className="text-xs font-bold text-white">
          {data ? (data.limit !== null ? `ElevenLabs voice slots: ${data.used} of ${data.limit} used` : `ElevenLabs voices: ${data.voices.length}`) : "Checking your ElevenLabs voices…"}
        </p>
        <p className="mt-1 text-[11px] leading-relaxed text-neutral-400">
          Only voices made in your account (cloned or Voice Design) take a slot. Voices from the Voice Library and ElevenLabs&apos; own voices don&apos;t.
        </p>
      </div>
      {err && <p className="text-xs text-rose-300">{err}</p>}
      {free !== null && free > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-emerald-400/30 bg-emerald-500/[0.08] p-2.5 text-xs text-emerald-100">
          <Check className="h-4 w-4 text-emerald-300" /> {free === 1 ? "A slot is free." : `${free} slots are free.`}
          <Button onClick={onRetry}>
            <Mic className="h-4 w-4" /> Make Daniela&apos;s voice note
          </Button>
        </div>
      )}
      {data && (
        <>
          <div>
            <p className="text-[10px] font-black uppercase tracking-[0.16em] text-amber-200/90">Extra: made by the portal, used by nothing ({leftovers.length})</p>
            {leftovers.length ? (
              <>
                <ul className="mt-1.5 space-y-1">{leftovers.map((v) => row(v, null))}</ul>
                <Button className="mt-2" onClick={() => void remove(leftovers.map((v) => v.id), `these ${leftovers.length} extra voice${leftovers.length === 1 ? "" : "s"}`)} disabled={Boolean(deleting)} busy={deleting === "all"}>
                  <Trash2 className="h-4 w-4" /> Delete the {leftovers.length} extra voice{leftovers.length === 1 ? "" : "s"}
                </Button>
              </>
            ) : (
              <p className="mt-1 text-[11px] text-neutral-500">None. Every voice the portal made belongs to an AI avatar.</p>
            )}
          </div>
          {others.length > 0 && (
            <div>
              <p className="text-[10px] font-black uppercase tracking-[0.16em] text-neutral-400">Made in ElevenLabs, not by the portal ({others.length})</p>
              <ul className="mt-1.5 space-y-1">
                {others.map((v) =>
                  row(
                    v,
                    <button
                      type="button"
                      onClick={() => void remove([v.id], `"${v.name}"`)}
                      disabled={Boolean(deleting)}
                      className="inline-flex min-h-9 shrink-0 items-center gap-1 rounded-full px-2.5 text-[11px] font-semibold text-neutral-400 hover:text-rose-300 disabled:opacity-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" /> {deleting === v.id ? "Deleting…" : "Delete"}
                    </button>
                  )
                )}
              </ul>
            </div>
          )}
          <details>
            <summary className="cursor-pointer list-none text-[10px] font-black uppercase tracking-[0.16em] text-emerald-300/90 [&::-webkit-details-marker]:hidden">
              Kept: AI avatar voices and the portal&apos;s own ({kept.length}) ▾
            </summary>
            <ul className="mt-1.5 max-h-60 space-y-1 overflow-y-auto pr-1" style={{ scrollbarWidth: "thin" }}>
              {kept.map((v) => row(v, <span className="shrink-0 text-[10px] font-bold uppercase tracking-wider text-emerald-300">{v.kind === "avatar" ? `Avatar · ${v.avatar}` : v.kind === "daniela" ? "Daniela" : "Portal"}</span>))}
            </ul>
          </details>
          {free !== null && free <= 0 && leftovers.length === 0 && (
            <p className="rounded-xl border border-white/10 bg-white/[0.03] p-2.5 text-[11px] leading-relaxed text-neutral-300">
              Every slot holds a voice you&apos;re keeping. ElevenLabs doesn&apos;t sell single slots: the plan above yours (Pro) has 160. Or delete one of the voices made outside the portal.
            </p>
          )}
        </>
      )}
    </div>
  );
}

/**
 * The funnel we recommend (Dec 11 2026): each funnel's fit for their team, one
 * starred, and why. On their page under the plan (and under Daniela's voice
 * note), never in what she says.
 */
function FunnelEditor({
  picks,
  busy,
  onPicks,
  onPick,
}: {
  picks: FunnelPick[] | null | undefined;
  busy: string | null;
  onPicks: (p: FunnelPick[] | null) => void;
  onPick: () => void;
}) {
  const working = busy === "funnels";
  const head = (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <span className="text-xs font-semibold text-neutral-400">The funnel we recommend</span>
      {picks && (
        <div className="flex gap-1">
          <button type="button" onClick={() => onPicks(null)} disabled={Boolean(busy)} className="inline-flex min-h-9 items-center gap-1 rounded-full px-2.5 text-[11px] font-semibold text-neutral-400 hover:text-rose-300">
            <Trash2 className="h-3.5 w-3.5" /> Take it off
          </button>
          <button type="button" onClick={onPick} disabled={Boolean(busy)} className="inline-flex min-h-9 items-center gap-1 rounded-full px-2.5 text-[11px] font-semibold text-cyan-300 hover:text-white">
            <Sparkles className="h-3.5 w-3.5" /> Pick again
          </button>
        </div>
      )}
    </div>
  );
  if (working) {
    return (
      <div className="space-y-2">
        {head}
        <p className="flex items-center gap-2 rounded-xl border border-violet-400/25 bg-violet-500/[0.06] p-3 text-xs text-violet-100">
          <Sparkles className="h-4 w-4 animate-pulse text-violet-300" /> Claude is reading your notes for who&apos;s on camera and how busy their team is…
        </p>
      </div>
    );
  }
  if (!picks) {
    return (
      <div className="space-y-2">
        {head}
        <div className="rounded-xl border border-dashed border-violet-400/30 bg-violet-500/[0.05] p-3">
          <p className="text-xs leading-relaxed text-neutral-300">Not on this analysis. Claude reads your notes and stars the funnel that fits their team: the call funnel unless someone is good on camera and already makes content (then a webinar), never a lead magnet when the team is tied up.</p>
          <div className="mt-2.5 flex flex-wrap gap-2">
            <button type="button" onClick={onPick} disabled={Boolean(busy)} className="inline-flex min-h-9 items-center gap-1.5 rounded-full bg-violet-500/20 px-3 text-xs font-bold text-violet-100 ring-1 ring-violet-400/30 hover:bg-violet-500/30">
              <Sparkles className="h-3.5 w-3.5" /> Recommend their funnel
            </button>
            <button
              type="button"
              onClick={() => onPicks(cleanFunnels([{ id: "call", fit: "best", why: "" }]) ?? null)}
              disabled={Boolean(busy)}
              className="inline-flex min-h-9 items-center gap-1 rounded-full px-3 text-xs font-semibold text-neutral-300 hover:text-white"
            >
              <Plus className="h-3.5 w-3.5" /> Add it myself
            </button>
          </div>
        </div>
      </div>
    );
  }
  const setFit = (id: string, fit: FunnelFit) =>
    onPicks(picks.map((p) => (p.id === id ? { ...p, fit } : fit === "best" && p.fit === "best" ? { ...p, fit: "test" } : p)));
  const setWhy = (id: string, why: string) => onPicks(picks.map((p) => (p.id === id ? { ...p, why } : p)));
  return (
    <div className="space-y-2">
      {head}
      <p className="text-[11px] leading-snug text-neutral-500">One is starred on their page. &ldquo;Not for now&rdquo; shows only with a reason. Daniela never says this part.</p>
      {FUNNELS.map((f) => {
        const p = picks.find((x) => x.id === f.id) ?? { id: f.id, fit: "skip" as const, why: "" };
        return (
          <div key={f.id} className={`space-y-2 rounded-xl border p-3 ${p.fit === "best" ? "border-amber-400/35 bg-amber-500/[0.06]" : "border-white/10 bg-white/[0.02]"}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-bold text-white">{f.name}</span>
              <div className="flex rounded-full border border-white/10 bg-black/20 p-0.5" role="radiogroup" aria-label={`${f.name}: how it fits`}>
                {(["best", "test", "skip"] as FunnelFit[]).map((fit) => (
                  <button
                    key={fit}
                    type="button"
                    role="radio"
                    aria-checked={p.fit === fit}
                    onClick={() => setFit(f.id, fit)}
                    // The starred one can't be un-starred by tapping it: star another instead.
                    disabled={p.fit === "best" && fit !== "best"}
                    className={`min-h-8 rounded-full px-2.5 text-[11px] font-bold transition ${
                      p.fit === fit ? (fit === "best" ? "bg-amber-400/25 text-amber-100" : "bg-white/15 text-white") : "text-neutral-400 hover:text-white disabled:opacity-40 disabled:hover:text-neutral-400"
                    }`}
                  >
                    {FIT_LABEL[fit]}
                  </button>
                ))}
              </div>
            </div>
            <textarea
              value={p.why}
              onChange={(e) => setWhy(f.id, e.target.value)}
              rows={3}
              aria-label={`${f.name}: why`}
              placeholder={p.fit === "skip" ? "Why not for now (leave empty to keep it off their page)" : "Why it fits their team"}
              className={`${FIELD} resize-y`}
            />
          </div>
        );
      })}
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
