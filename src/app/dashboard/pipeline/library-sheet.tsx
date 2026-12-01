"use client";

import { useEffect, useState } from "react";
import { BookOpen, CheckCircle2, CircleHelp, MessageSquareText, PlayCircle } from "lucide-react";
import { Button, Chip, EmptyState, List, ListRow, MiniStat, Notice, Sheet, Skeleton, Surface, NUM_FONT, type Tone } from "@/components/rainmaker";
import { eventText, type CallPrep, type LibraryDetail } from "@/lib/library/shared";
import type { AlertsPreview } from "@/lib/library/alerts";
import type { Lead } from "./pipeline-types";

/**
 * The educational library on the Pipeline (Dec 1 2026): each booked lead's
 * call prep chip, the Library sheet behind it, and "Library texts" (the alert
 * settings and what would be texted now). The activity comes from
 * nexli.net/educational-library (the site's library_progress / library_events).
 */

export function prepTone(prep: CallPrep): Tone {
  if (!prep.opened) return "neutral";
  if (prep.progress >= 100) return "green";
  if (prep.progress >= 50) return "cyan";
  return "amber";
}

const BAR: Record<Tone, string> = {
  neutral: "bg-neutral-500",
  blue: "bg-blue-400",
  cyan: "bg-cyan-400",
  violet: "bg-violet-400",
  green: "bg-emerald-400",
  amber: "bg-amber-400",
  red: "bg-rose-400",
  lime: "bg-lime-400",
};

/** The card's chip: "Call prep 67%" with a thin bar, or "Call prep · Not opened". Opens the sheet. */
export function CallPrepChip({ prep, onOpen }: { prep: CallPrep; onOpen: () => void }) {
  const tone = prepTone(prep);
  return (
    <button
      type="button"
      onClick={onOpen}
      className="group inline-flex min-h-9 items-center gap-2 rounded-full border border-white/10 bg-white/[0.04] py-1 pl-2.5 pr-3 text-xs font-semibold text-neutral-200 transition-colors hover:border-white/25 hover:text-white"
      aria-label={prep.opened ? `Call prep ${prep.progress}%. Open the library activity.` : "Call prep: not opened. Open the library activity."}
    >
      <BookOpen className="h-3.5 w-3.5 text-cyan-300" aria-hidden="true" />
      <span>Call prep</span>
      {prep.opened ? (
        <>
          <span className="h-1.5 w-12 overflow-hidden rounded-full bg-white/10" aria-hidden="true">
            <span className={`block h-full rounded-full ${BAR[tone]}`} style={{ width: `${Math.max(4, prep.progress)}%` }} />
          </span>
          <span style={NUM_FONT}>{prep.progress}%</span>
        </>
      ) : (
        <span className="text-neutral-400">Not opened</span>
      )}
    </button>
  );
}

const when = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "—";

/** One lead's library activity. */
export function LibrarySheet({ lead, onClose }: { lead: Lead | null; onClose: () => void }) {
  const [detail, setDetail] = useState<{ id: string; data: LibraryDetail | null; error: string | null } | null>(null);
  const id = lead?.id ?? null;

  useEffect(() => {
    if (!id) return;
    let off = false;
    fetch(`/api/dashboard/pipeline/${id}/library`)
      .then(async (r) => {
        const d = await r.json().catch(() => null);
        if (!off) setDetail({ id, data: r.ok ? (d as LibraryDetail) : null, error: r.ok ? null : d?.error || "Couldn't load the library activity." });
      })
      .catch(() => {
        if (!off) setDetail({ id, data: null, error: "Couldn't load the library activity." });
      });
    return () => {
      off = true;
    };
  }, [id]);

  const current = detail && detail.id === id ? detail : null;
  const d = current?.data ?? null;
  const tone = d ? prepTone({ opened: d.found, progress: d.progress, lastSeenAt: d.lastSeenAt }) : "neutral";

  return (
    <Sheet open={Boolean(lead)} onClose={onClose} title={lead ? `${lead.name}: library` : ""} sub={lead?.company ?? lead?.email ?? undefined} size="md">
      {!current ? (
        <div className="space-y-3">
          <Skeleton className="h-24" />
          <Skeleton className="h-40" />
        </div>
      ) : current.error ? (
        <Notice tone="error" title="Couldn't load it">
          {current.error}
        </Notice>
      ) : !d || !d.found ? (
        <EmptyState
          icon={<BookOpen className="h-5 w-5" aria-hidden="true" />}
          title="No library activity yet"
          body={
            !lead?.email && !lead?.ghlContactId
              ? "This lead has no email or GoHighLevel contact to match their library visits to."
              : "They haven't opened nexli.net/educational-library yet, from the links in your booking emails and texts."
          }
        />
      ) : (
        <div className="space-y-5">
          {d.fixture && (
            <Chip tone="amber" size="xs">
              Sample data · local dev server only
            </Chip>
          )}

          <Surface className="space-y-3 p-4">
            <div className="flex items-end justify-between gap-3">
              <div>
                <div className="text-[10px] font-bold uppercase tracking-wider text-neutral-400">Call prep</div>
                <div className="text-3xl font-extrabold text-white" style={NUM_FONT}>
                  {d.progress}%
                </div>
              </div>
              <div className="text-right text-sm text-neutral-300">
                Answered <b className="text-white">{d.answered}</b> of <b className="text-white">{d.total}</b>
              </div>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-white/10" aria-hidden="true">
              <div className={`h-full rounded-full ${BAR[tone]}`} style={{ width: `${Math.max(2, d.progress)}%` }} />
            </div>
            <div className="grid grid-cols-2 gap-3 pt-1">
              <MiniStat label="First opened" value={when(d.firstOpenedAt)} />
              <MiniStat label="Last visit" value={when(d.lastSeenAt)} />
            </div>
          </Surface>

          <div>
            <h3 className="mb-2 text-sm font-bold text-white">Still open{d.openQuestions.length ? ` (${d.openQuestions.length})` : ""}</h3>
            {d.openQuestions.length ? (
              <List>
                {d.openQuestions.map((q) => (
                  <ListRow key={q.id || q.title} icon={<CircleHelp className="h-4 w-4" aria-hidden="true" />} tone="amber" title={q.title} />
                ))}
              </List>
            ) : (
              <p className="text-sm text-emerald-300">
                <CheckCircle2 className="mr-1 inline h-4 w-4" aria-hidden="true" />
                Every question on the checklist is answered.
              </p>
            )}
          </div>

          <div>
            <h3 className="mb-2 text-sm font-bold text-white">Videos watched{d.videos.length ? ` (${d.videos.length})` : ""}</h3>
            {d.videos.length ? (
              <List>
                {d.videos.map((v, i) => (
                  <ListRow
                    key={`${v.label}-${i}`}
                    icon={<PlayCircle className="h-4 w-4" aria-hidden="true" />}
                    tone={v.topic === "price" ? "green" : "cyan"}
                    title={v.label}
                    sub={v.topic === "price" ? "The price video" : undefined}
                    right={<span className="text-xs text-neutral-400">{when(v.at)}</span>}
                  />
                ))}
              </List>
            ) : (
              <p className="text-sm text-neutral-400">None yet.</p>
            )}
          </div>

          <div>
            <h3 className="mb-2 text-sm font-bold text-white">Timeline</h3>
            <ol className="space-y-2 border-l border-white/10 pl-4">
              {d.events.map((e, i) => (
                <li key={`${e.at}-${i}`} className="relative text-sm">
                  <span className={`absolute -left-[21px] top-1.5 h-2 w-2 rounded-full ${e.type === "ready" ? "bg-emerald-400" : e.type === "video_seen" ? "bg-cyan-400" : e.type === "opened" ? "bg-blue-400" : "bg-neutral-500"}`} aria-hidden="true" />
                  <span className="text-neutral-200">{eventText(e)}</span>
                  {typeof e.value === "number" && e.type !== "ready" && <span className="text-neutral-500"> · {e.value}%</span>}
                  <div className="text-xs text-neutral-500">{when(e.at)}</div>
                </li>
              ))}
            </ol>
          </div>
        </div>
      )}
    </Sheet>
  );
}

const KIND_LABEL: Record<string, string> = {
  first_open: "First open",
  price: "Price video",
  ready: "100% call prep",
  no_show: "Not opened, call soon",
  digest: "7 am digest",
  test: "Test text",
};

const STATUS: Record<string, { label: string; tone: Tone }> = {
  sent: { label: "Texted", tone: "green" },
  dry_run: { label: "Dry run: logged, not sent", tone: "amber" },
  held: { label: "Held for the 7 am digest", tone: "violet" },
  folded: { label: "Went out in the digest", tone: "violet" },
  sending: { label: "Sending", tone: "blue" },
  failed: { label: "Didn't send", tone: "red" },
  skipped: { label: "Nothing to send", tone: "neutral" },
};

function recentTitle(r: AlertsPreview["recent"][number]) {
  if (r.message) return r.message;
  if (r.kind === "digest") return "No digest: no calls with booked leads that day.";
  return KIND_LABEL[r.kind] ?? r.kind;
}

/** Pipeline → "Library texts": how the alerts are set up, and what would be texted now. */
export function LibraryTextsSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [data, setData] = useState<{ preview: AlertsPreview | null; error: string | null } | null>(null);
  const [reload, setReload] = useState(0);
  const [test, setTest] = useState<{ busy: boolean; ok?: boolean; error?: string } | null>(null);

  const sendTest = async () => {
    setTest({ busy: true });
    try {
      const r = await fetch("/api/dashboard/library/test-text", { method: "POST" });
      const d = await r.json().catch(() => null);
      setTest({ busy: false, ok: Boolean(r.ok && d?.ok), error: r.ok ? undefined : d?.error || "Couldn't send the test text." });
    } catch {
      setTest({ busy: false, ok: false, error: "Couldn't reach the portal." });
    }
    setReload((n) => n + 1);
  };

  useEffect(() => {
    if (!open) return;
    let off = false;
    fetch("/api/dashboard/library/alerts-preview")
      .then(async (r) => {
        const d = await r.json().catch(() => null);
        if (!off) setData({ preview: r.ok ? (d as AlertsPreview) : null, error: r.ok ? null : d?.error || "Couldn't load the preview." });
      })
      .catch(() => {
        if (!off) setData({ preview: null, error: "Couldn't load the preview." });
      });
    return () => {
      off = true;
    };
  }, [open, reload]);

  const p = data?.preview ?? null;
  return (
    <Sheet open={open} onClose={onClose} title="Library texts" sub="Texts to you about leads' educational-library activity" size="md">
      {!data ? (
        <Skeleton className="h-48" />
      ) : data.error || !p ? (
        <Notice tone="error" title="Couldn't load it">
          {data.error}
        </Notice>
      ) : (
        <div className="space-y-5">
          <Surface className="space-y-2 p-4 text-sm text-neutral-300">
            <div className="flex flex-wrap gap-2">
              {p.dryRun ? (
                <Chip tone="amber" size="xs">
                  Dry run: logged, not sent
                </Chip>
              ) : p.contactSet ? (
                <Chip tone="green" size="xs">
                  Live: texting your Nexli Alerts contact
                </Chip>
              ) : (
                <Chip tone="neutral" size="xs">
                  Off: no alerts contact set
                </Chip>
              )}
              {p.quietNow && (
                <Chip tone="violet" size="xs">
                  Quiet hours now: held for the 7 am digest
                </Chip>
              )}
              {p.siteTracking ? (
                <Chip tone="green" size="xs">
                  Site tracking: live
                </Chip>
              ) : (
                <Chip tone="neutral" size="xs">
                  Site tracking: not live yet
                </Chip>
              )}
              {p.fixture && (
                <Chip tone="amber" size="xs">
                  Sample data · local dev server only
                </Chip>
              )}
            </div>
            {!p.siteTracking && (
              <p className="text-xs text-neutral-400">
                nexli.net hasn&apos;t started recording library visits yet, so there&apos;s nothing to text about until it does.
              </p>
            )}
            <p>
              Texts go to the GoHighLevel contact in <code className="text-cyan-200">LIBRARY_ALERT_CONTACT_ID</code>, from {p.fromNumber ? "LIBRARY_ALERT_FROM_NUMBER" : "your business number"}. Each alert goes out once per
              lead. 9 pm–7 am Eastern they wait for the 7 am digest.
            </p>
            {p.startedAt && <p className="text-xs text-neutral-400">Checking every 5 minutes since {when(p.startedAt)}.</p>}
            {p.notes.map((n) => (
              <p key={n} className="text-xs text-neutral-400">
                {n}
              </p>
            ))}
            <div className="flex flex-wrap items-center gap-3 border-t border-white/10 pt-3">
              <Button variant="secondary" size="sm" busy={Boolean(test?.busy)} disabled={!p.contactSet} onClick={sendTest}>
                <MessageSquareText className="h-4 w-4" aria-hidden="true" />
                Send me a test text
              </Button>
              <span className="text-xs text-neutral-400">
                {p.contactSet ? "One real text to your Nexli Alerts contact, even in dry run." : "Add LIBRARY_ALERT_CONTACT_ID in Vercel first."}
              </span>
            </div>
            {test && !test.busy && test.ok && (
              <Notice tone="success" title="Sent to GoHighLevel">
                It should reach your phone within a minute. If it doesn&apos;t, open the Nexli Alerts contact&apos;s conversation in GoHighLevel to see the delivery error.
              </Notice>
            )}
            {test && !test.busy && test.ok === false && (
              <Notice tone="error" title="The test text didn't send">
                {test.error}
              </Notice>
            )}
          </Surface>

          <div>
            <h3 className="mb-2 text-sm font-bold text-white">Recent texts</h3>
            {p.recent.length ? (
              <List>
                {p.recent.map((r, i) => {
                  const s = STATUS[r.status] ?? { label: r.status, tone: "neutral" as Tone };
                  return (
                    <ListRow
                      key={`${r.at}-${i}`}
                      icon={<MessageSquareText className="h-4 w-4" aria-hidden="true" />}
                      tone={s.tone}
                      title={recentTitle(r)}
                      sub={[s.label, KIND_LABEL[r.kind] ?? r.kind, r.error].filter(Boolean).join(" · ")}
                      right={<span className="text-xs text-neutral-400">{when(r.at)}</span>}
                    />
                  );
                })}
              </List>
            ) : (
              <p className="text-sm text-neutral-400">{p.startedAt ? "None yet." : "None yet: alerts start on the first run after the settings are in Vercel."}</p>
            )}
          </div>

          <div>
            <h3 className="mb-2 text-sm font-bold text-white">What would text you now{p.alerts.length ? ` (${p.alerts.length})` : ""}</h3>
            {p.alerts.length ? (
              <List>
                {p.alerts.map((a, i) => (
                  <ListRow key={i} icon={<MessageSquareText className="h-4 w-4" aria-hidden="true" />} tone="cyan" title={a.message} sub={KIND_LABEL[a.kind] ?? a.kind} />
                ))}
              </List>
            ) : (
              <p className="text-sm text-neutral-400">Nothing new right now.</p>
            )}
          </div>

          <div>
            <h3 className="mb-2 text-sm font-bold text-white">The 7 am digest, as it would read now</h3>
            {p.digest ? (
              <pre className="whitespace-pre-wrap rounded-2xl border border-white/10 bg-white/[0.03] p-4 font-sans text-sm leading-relaxed text-neutral-200">{p.digest}</pre>
            ) : (
              <p className="text-sm text-neutral-400">No calls with booked leads today, so no digest would go out.</p>
            )}
          </div>
        </div>
      )}
    </Sheet>
  );
}
