"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { FileText, Search } from "lucide-react";
import { Button, Chip, EmptyState, FIELD, Notice, PageColumn, PageHero, RainmakerCanvas, Skeleton, Surface } from "@/components/rainmaker";
import type { SalesCallSummary } from "@/lib/sales-calls/types";
import { SECTIONS } from "@/lib/sales-calls/template";
import type { Lead, PipelineResponse } from "@/app/dashboard/pipeline/pipeline-types";

/**
 * Sales calls (Dec 8 2026): start a prospect's call notes from the Pipeline
 * (their application comes along) or with a typed name, and find past ones.
 */
export function SalesCallsClient() {
  const router = useRouter();
  const [calls, setCalls] = useState<SalesCallSummary[] | null>(null);
  const [leads, setLeads] = useState<Lead[]>([]);
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void fetch("/api/dashboard/sales-calls")
      .then((r) => r.json())
      .then((d: { calls?: SalesCallSummary[]; error?: string }) => (d.calls ? setCalls(d.calls) : setError(d.error ?? "Couldn't load the calls.")))
      .catch(() => setError("Couldn't load the calls."));
    void fetch("/api/dashboard/pipeline")
      .then((r) => r.json())
      .then((d: PipelineResponse) => setLeads((d.leads ?? []).filter((l) => l.stage === "open")))
      .catch(() => {});
  }, []);

  const matches = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = q ? leads.filter((l) => [l.name, l.company, l.email].some((v) => v?.toLowerCase().includes(q))) : leads;
    return list.slice(0, 8);
  }, [leads, search]);

  async function start(body: { leadId: string } | { name: string }, key: string) {
    setBusy(key);
    setError(null);
    const r = await fetch("/api/dashboard/sales-calls", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const d = (await r.json().catch(() => ({}))) as { call?: { id: string }; error?: string };
    setBusy(null);
    if (d.call) router.push(`/dashboard/sales-calls/${d.call.id}`);
    else setError(d.error ?? "Couldn't start the notes.");
  }

  return (
    <RainmakerCanvas>
      <PageColumn width="form" className="pb-20">
        <PageHero
          pill={{ icon: <FileText className="h-3.5 w-3.5" />, label: "Sales calls" }}
          title="Call notes"
          sub="Your questions, a page to write on with the Apple Pencil, and their Bottleneck Analysis to send after the call."
        />
        {error && (
          <Notice tone="error" className="mb-4" onClose={() => setError(null)}>
            {error}
          </Notice>
        )}

        <Surface className="p-4 sm:p-5">
          <p className="text-sm font-bold text-white">Start a call&apos;s notes</p>
          <div className="relative mt-3">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-500" />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Find them in your Pipeline, or type a new name" className={`${FIELD} pl-9`} />
          </div>
          <div className="mt-3 space-y-1.5">
            {matches.map((l) => (
              <button
                key={l.id}
                type="button"
                onClick={() => void start({ leadId: l.id }, l.id)}
                disabled={Boolean(busy)}
                className="flex w-full items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-2.5 text-left hover:border-cyan-400/40 hover:bg-white/[0.06] disabled:opacity-50"
              >
                <span className="min-w-0">
                  <span className="block truncate text-sm font-semibold text-white">{l.name}</span>
                  <span className="block truncate text-xs text-neutral-400">{[l.company, l.email].filter(Boolean).join(" · ")}</span>
                </span>
                <span className="shrink-0 text-xs font-semibold text-cyan-300">{busy === l.id ? "Opening…" : "Start notes"}</span>
              </button>
            ))}
            {search.trim() && (
              <Button variant="secondary" size="sm" onClick={() => void start({ name: search.trim() }, "new")} busy={busy === "new"}>
                Start notes for “{search.trim()}” (not in the Pipeline)
              </Button>
            )}
          </div>
        </Surface>

        <div className="mt-6 space-y-2">
          {calls === null ? (
            <Skeleton className="h-40" />
          ) : calls.length === 0 ? (
            <EmptyState title="No call notes yet" icon={<FileText className="h-5 w-5" />} body="Start one above before your next sales call." />
          ) : (
            calls.map((c) => (
              <Link
                key={c.id}
                href={`/dashboard/sales-calls/${c.id}`}
                className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 bg-white/[0.03] px-4 py-3 hover:border-cyan-400/40 hover:bg-white/[0.05]"
              >
                <span className="min-w-0">
                  <span className="block truncate font-semibold text-white">{c.name}</span>
                  <span className="block truncate text-xs text-neutral-400">
                    {c.firm ? `${c.firm} · ` : ""}
                    {new Date(c.updatedAt).toLocaleDateString("en-US", { month: "short", day: "numeric" })}
                  </span>
                </span>
                <span className="flex flex-wrap gap-1.5">
                  <Chip tone="neutral">{c.written} of {SECTIONS.length} written</Chip>
                  {c.analysis && <Chip tone="cyan">Analysis</Chip>}
                  {c.sentAt && <Chip tone="green">Sent</Chip>}
                </span>
              </Link>
            ))
          )}
        </div>
      </PageColumn>
    </RainmakerCanvas>
  );
}
