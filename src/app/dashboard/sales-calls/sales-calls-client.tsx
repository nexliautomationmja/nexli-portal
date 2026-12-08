"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { NotebookPen, Plus, Search } from "lucide-react";
import {
  Button,
  Chip,
  DataTable,
  EmptyState,
  GradientText,
  KpiGrid,
  KpiTile,
  Notice,
  PageColumn,
  PageHero,
  RainmakerCanvas,
  Section,
  Sheet,
  type Column,
  type Tone,
} from "@/components/rainmaker";
import { NexliMark } from "@/components/sales-calls/nexli-mark";
import { dateOrDash } from "@/lib/format";
import { SECTIONS } from "@/lib/sales-calls/template";
import type { SalesCallSummary } from "@/lib/sales-calls/types";
import type { Lead, PipelineResponse } from "@/app/dashboard/pipeline/pipeline-types";

/**
 * Sales calls (Dec 8 2026), laid out like Engagements and Invoices: the hero,
 * where every call stands, the list, and "New call notes" from the Pipeline
 * (their application comes along) or for someone new.
 */

const inputCls =
  "w-full rounded-xl border border-white/10 bg-white/[0.04] px-3.5 py-2.5 text-[16px] text-white placeholder:text-neutral-500 outline-none transition focus:border-cyan-400/60 focus:bg-white/[0.06] sm:text-sm";

function stage(c: SalesCallSummary): { tone: Tone; label: string } {
  if (c.sentAt) return { tone: "green", label: "Sent" };
  if (c.analysis) return { tone: "cyan", label: "Analysis written" };
  if (c.written > 0) return { tone: "blue", label: "Notes taken" };
  return { tone: "neutral", label: "Not started" };
}

function Progress({ written }: { written: number }) {
  const total = SECTIONS.length;
  return (
    <div className="min-w-[120px]">
      <div className="h-1.5 overflow-hidden rounded-full bg-white/10">
        <div className="h-full rounded-full bg-gradient-to-r from-blue-500 to-cyan-400" style={{ width: `${Math.round((written / total) * 100)}%` }} />
      </div>
      <div className="mt-1 text-[11px] text-neutral-400">
        {written} of {total} sections
      </div>
    </div>
  );
}

export function SalesCallsClient() {
  const router = useRouter();
  const [calls, setCalls] = useState<SalesCallSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);

  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let stop = false;
    void fetch("/api/dashboard/sales-calls")
      .then((r) => r.json())
      .then((d: { calls?: SalesCallSummary[]; error?: string }) => {
        if (stop) return;
        if (d.calls) {
          setCalls(d.calls);
          setError(null);
        } else setError(d.error ?? "Couldn't load the calls.");
      })
      .catch(() => !stop && setError("Couldn't load the calls."));
    return () => {
      stop = true;
    };
  }, [attempt]);
  const load = () => {
    setError(null);
    setAttempt((n) => n + 1);
  };

  const loading = calls === null && !error;
  const list = calls ?? [];
  const stats = {
    total: list.length,
    written: list.filter((c) => c.written > 0).length,
    analyses: list.filter((c) => c.analysis).length,
    sent: list.filter((c) => c.sentAt).length,
  };
  const open = (c: SalesCallSummary) => router.push(`/dashboard/sales-calls/${c.id}`);

  const columns: Column<SalesCallSummary>[] = [
    {
      key: "who",
      header: "Prospect",
      sticky: true,
      className: "max-w-[260px]",
      cell: (c) => (
        <span className="block max-w-full">
          <span className="block truncate font-semibold text-white">{c.name}</span>
          <span className="block truncate text-[11px] text-neutral-400">{c.firm ?? "—"}</span>
        </span>
      ),
    },
    { key: "notes", header: "Call notes", cell: (c) => <Progress written={c.written} /> },
    {
      key: "status",
      header: "Status",
      cell: (c) => {
        const st = stage(c);
        return (
          <Chip tone={st.tone} size="xs" dot>
            {st.label}
          </Chip>
        );
      },
    },
    { key: "updated", header: "Last worked on", className: "whitespace-nowrap", cell: (c) => <span className="text-neutral-300">{dateOrDash(c.updatedAt)}</span> },
  ];

  return (
    <RainmakerCanvas>
      <PageColumn>
        <PageHero
          pill={{ icon: <NexliMark className="h-3 w-auto" />, label: "Sales calls" }}
          title={
            <>
              Calls that <GradientText>close.</GradientText>
            </>
          }
          sub="Write your notes on the iPad during the call, then send the prospect their call notes and Bottleneck Analysis as Nexli documents."
          actions={
            <Button onClick={() => setStarting(true)}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              New call notes
            </Button>
          }
        />

        <Section id="calls" eyebrow="Sales calls" title="Where every call stands">
          <KpiGrid className="mb-4">
            <KpiTile label="Calls" value={stats.total} loading={loading} />
            <KpiTile label="Notes taken" value={stats.written} tone={stats.written > 0 ? "blue" : "neutral"} loading={loading} />
            <KpiTile label="Analyses written" value={stats.analyses} tone={stats.analyses > 0 ? "cyan" : "neutral"} loading={loading} />
            <KpiTile label="Sent" value={stats.sent} tone={stats.sent > 0 ? "green" : "neutral"} loading={loading} sub="notes or analysis" />
          </KpiGrid>

          {error ? (
            <Notice tone="error" title="Couldn't load your calls" action={<Button size="sm" onClick={load}>Try again</Button>}>
              The connection may have dropped. Your notes are safe.
            </Notice>
          ) : (
            <DataTable
              caption="Sales calls"
              breakpoint="md"
              columns={columns}
              rows={list}
              rowKey={(c) => c.id}
              loading={loading}
              onRowClick={open}
              card={(c) => {
                const st = stage(c);
                return (
                  <button type="button" onClick={() => open(c)} className="block w-full text-left">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="truncate font-semibold text-white">{c.name}</div>
                        <div className="truncate text-xs text-neutral-400">{c.firm ?? "—"}</div>
                      </div>
                      <Chip tone={st.tone} size="xs" dot>
                        {st.label}
                      </Chip>
                    </div>
                    <div className="mt-3">
                      <Progress written={c.written} />
                    </div>
                    <div className="mt-1.5 text-xs text-neutral-400">Last worked on {dateOrDash(c.updatedAt)}</div>
                  </button>
                );
              }}
              empty={
                <EmptyState
                  icon={<NotebookPen className="h-5 w-5" aria-hidden="true" />}
                  title="No call notes yet"
                  body="Start notes before your next sales call: pick them from your Pipeline and their application comes with them."
                  action={
                    <Button onClick={() => setStarting(true)}>
                      <Plus className="h-4 w-4" aria-hidden="true" />
                      New call notes
                    </Button>
                  }
                />
              }
            />
          )}
        </Section>
      </PageColumn>

      {starting && <StartSheet onClose={() => setStarting(false)} onStarted={(id) => router.push(`/dashboard/sales-calls/${id}`)} />}
    </RainmakerCanvas>
  );
}

/** New call notes: from the Pipeline (open leads) or someone new, the composer's way. */
function StartSheet({ onClose, onStarted }: { onClose: () => void; onStarted: (id: string) => void }) {
  const [tab, setTab] = useState<"pipeline" | "new">("pipeline");
  const [leads, setLeads] = useState<Lead[] | null>(null);
  const [query, setQuery] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void fetch("/api/dashboard/pipeline")
      .then((r) => r.json())
      .then((d: PipelineResponse) => setLeads((d.leads ?? []).filter((l) => l.stage === "open")))
      .catch(() => setLeads([]));
  }, []);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    const all = leads ?? [];
    return (q ? all.filter((l) => [l.name, l.company, l.email].some((v) => v?.toLowerCase().includes(q))) : all).slice(0, 30);
  }, [leads, query]);

  async function start(body: { leadId: string } | { name: string }, key: string) {
    setBusy(key);
    setError(null);
    const r = await fetch("/api/dashboard/sales-calls", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
    const d = (await r?.json().catch(() => ({}))) as { call?: { id: string }; error?: string } | undefined;
    if (d?.call) return onStarted(d.call.id);
    setBusy(null);
    setError(d?.error ?? "Couldn't start the notes. Try again.");
  }

  return (
    <Sheet open onClose={onClose} size="md" fullOnPhone title="New call notes" sub="Pick who the call is with. One set of notes per prospect: opening them again carries on where you left off.">
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-1 rounded-2xl border border-white/10 bg-white/[0.04] p-1 text-xs font-bold">
          {(
            [
              ["pipeline", `From your pipeline${leads?.length ? ` · ${leads.length}` : ""}`],
              ["new", "Someone new"],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setTab(key)}
              className={`min-h-11 rounded-xl px-2 transition ${tab === key ? "bg-gradient-to-r from-blue-600 to-cyan-500 text-white shadow-lg shadow-blue-500/30" : "text-neutral-400 hover:text-white"}`}
            >
              {label}
            </button>
          ))}
        </div>

        {error && <p className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">{error}</p>}

        {tab === "pipeline" ? (
          <div className="space-y-3">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-500" />
              <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search name, firm or email" className={`${inputCls} pl-10`} />
            </div>
            {leads === null ? (
              <div className="h-40 animate-pulse rounded-2xl bg-white/5" />
            ) : shown.length === 0 ? (
              <div className="py-8 text-center">
                <p className="text-sm font-semibold text-white">{leads.length ? "No open lead matches that." : "No open leads in your pipeline yet."}</p>
                <button type="button" onClick={() => setTab("new")} className="mt-1 text-xs font-semibold text-cyan-300 hover:text-white">
                  Start notes for someone new
                </button>
              </div>
            ) : (
              <div className="grid gap-2">
                {shown.map((l) => (
                  <button
                    key={l.id}
                    type="button"
                    onClick={() => void start({ leadId: l.id }, l.id)}
                    disabled={Boolean(busy)}
                    className="flex items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.03] p-3 text-left transition hover:border-cyan-400/40 hover:bg-white/[0.06] disabled:opacity-50"
                  >
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-blue-500 to-cyan-400 text-sm font-black text-white">
                      {l.name.charAt(0).toUpperCase()}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold text-white">{l.name}</span>
                      <span className="block truncate text-[11px] text-neutral-400">{[l.company, l.email].filter(Boolean).join(" · ") || "No details"}</span>
                    </span>
                    <span className="shrink-0 text-xs font-bold text-cyan-300">{busy === l.id ? "Opening…" : "Start →"}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Their name" aria-label="Their name" className={inputCls} autoFocus />
            <p className="text-xs text-neutral-400">Not in your Pipeline, so there&apos;s no application to show and texts can&apos;t go through GHL. You can add their email on the notes.</p>
            <Button onClick={() => void start({ name: name.trim() }, "new")} disabled={!name.trim()} busy={busy === "new"}>
              Start notes
            </Button>
          </div>
        )}
      </div>
    </Sheet>
  );
}
