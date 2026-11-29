"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ThumbConcept, ThumbView } from "@/lib/youtube-studio/thumbnails";
import { uploadToTarget } from "@/components/creative-studio/upload";
import { SYNE } from "@/components/launch-pad";
import { Chip } from "@/components/creative-studio/canvas";
import { YT_CTA_CLASSES, YT_GHOST, ytApi, ytSend } from "@/components/youtube-studio/ui";

type State = { concepts: ThumbConcept[]; thumbs: ThumbView[] };
const REFS = "/api/dashboard/youtube-studio/thumb-refs";
const ACTIVE = ["queued", "starting", "running", "waiting", "saving"];

/**
 * Thumbnails (Nov 29 2026): his reference thumbnails (kept for every video),
 * Claude's three concepts (editable), then one Manus thumbnail per concept,
 * recreating his references' style with the presenter. 1280×720 JPEG.
 */
export function ThumbnailCard({ videoId }: { videoId: string }) {
  const [state, setState] = useState<State | null>(null);
  const [refs, setRefs] = useState<{ id: string; url: string | null }[]>([]);
  const [draft, setDraft] = useState<ThumbConcept[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [replies, setReplies] = useState<Record<string, string>>({});
  const input = useRef<HTMLInputElement>(null);
  const checking = useRef(false);

  const apply = useCallback((s: State) => {
    setState(s);
    setDraft(s.concepts);
  }, []);

  useEffect(() => {
    let off = false;
    void ytSend<State>(ytApi(`${videoId}/thumbnails`), "GET").then((r) => !off && r.ok && apply(r.data));
    void ytSend<{ refs: { id: string; url: string | null }[] }>(REFS, "GET").then((r) => !off && r.ok && setRefs(r.data.refs));
    return () => {
      off = true;
    };
  }, [videoId, apply]);

  // Manus at work: check every 8 s.
  const active = Boolean(state?.thumbs.some((t) => ACTIVE.includes(t.status)));
  useEffect(() => {
    if (!active) return;
    const t = setInterval(async () => {
      if (checking.current) return;
      checking.current = true;
      const r = await ytSend<State>(ytApi(`${videoId}/thumbnails`), "POST", { action: "advance" });
      checking.current = false;
      if (r.ok) setState(r.data);
    }, 8000);
    return () => clearInterval(t);
  }, [active, videoId]);

  async function call(body: Record<string, unknown>, label: string) {
    setBusy(label);
    setError(null);
    const r = await ytSend<State>(ytApi(`${videoId}/thumbnails`), "POST", body);
    setBusy(null);
    if (r.ok) apply(r.data);
    else setError(r.error);
  }

  async function addRef(file: File | undefined) {
    if (!file) return;
    setBusy("Uploading…");
    try {
      const mime = file.type || "image/png";
      const sign = await ytSend<{ path: string; token: string }>(REFS, "POST", { action: "sign", mime });
      if (!sign.ok) throw new Error(sign.error);
      await uploadToTarget(sign.data, file, mime);
      const reg = await ytSend<{ refs: { id: string; url: string | null }[] }>(REFS, "POST", { action: "register", path: sign.data.path, mime });
      if (!reg.ok) throw new Error(reg.error);
      setRefs(reg.data.refs);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't upload it");
    } finally {
      setBusy(null);
      if (input.current) input.current.value = "";
    }
  }

  async function dropRef(id: string) {
    const r = await ytSend<{ refs: { id: string; url: string | null }[] }>(`${REFS}?id=${id}`, "DELETE");
    if (r.ok) setRefs(r.data.refs);
  }

  const set = (i: number, patch: Partial<ThumbConcept>) => setDraft((d) => d.map((c, j) => (j === i ? { ...c, ...patch } : c)));

  return (
    <section className="rounded-3xl border border-white/10 bg-white/[0.04] p-4 backdrop-blur-sm sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[15px] font-bold text-white" style={SYNE}>
          Thumbnail
        </p>
        {busy && <Chip tone="blue">{busy}</Chip>}
      </div>

      <div className="mt-3">
        <p className="text-[11px] font-bold uppercase tracking-[0.15em] text-neutral-400">Your reference thumbnails (kept for every video)</p>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          {refs.map((r) => (
            <div key={r.id} className="group relative h-16 w-28 overflow-hidden rounded-lg border border-white/10 bg-black">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {r.url && <img src={r.url} alt="Reference thumbnail" className="h-full w-full object-cover" />}
              <button type="button" onClick={() => void dropRef(r.id)} className="absolute right-1 top-1 hidden h-6 w-6 rounded-full bg-black/80 text-xs text-white group-hover:block" aria-label="Remove reference">
                ✕
              </button>
            </div>
          ))}
          <button type="button" onClick={() => input.current?.click()} className={YT_GHOST}>
            + Add a reference
          </button>
          <input ref={input} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => void addRef(e.target.files?.[0])} />
        </div>
        {refs.length === 0 && <p className="mt-1 text-[11px] text-neutral-500">Add a couple of thumbnails you like: Manus recreates their style with the presenter.</p>}
      </div>

      <div className="mt-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-[11px] font-bold uppercase tracking-[0.15em] text-neutral-400">Concepts</p>
          <button type="button" disabled={Boolean(busy)} onClick={() => void call({ action: "concepts" }, "Claude is writing concepts…")} className={YT_GHOST}>
            {draft.length ? "New concepts" : "Write three concepts"}
          </button>
        </div>
        <div className="mt-2 space-y-2">
          {draft.map((c, i) => (
            <div key={i} className="grid gap-2 rounded-2xl border border-white/10 bg-black/20 p-2.5 sm:grid-cols-[1fr_2fr]">
              <input value={c.text} onChange={(e) => set(i, { text: e.target.value })} placeholder="Words on it" className="lp-input text-sm font-bold" aria-label={`Concept ${i + 1} words`} />
              <input value={c.scene} onChange={(e) => set(i, { scene: e.target.value })} placeholder="Scene" className="lp-input text-xs" aria-label={`Concept ${i + 1} scene`} />
            </div>
          ))}
        </div>
        {draft.length > 0 && (
          <button type="button" disabled={Boolean(busy)} onClick={() => void call({ action: "make", concepts: draft }, "Starting Manus…")} className={`${YT_CTA_CLASSES} mt-3 !inline-flex !min-h-10 !px-4 !py-2 !text-xs`}>
            Make {draft.length} thumbnail{draft.length === 1 ? "" : "s"} with Manus
          </button>
        )}
      </div>

      {state && state.thumbs.length > 0 && (
        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          {state.thumbs.map((t) => (
            <div key={t.id} className="overflow-hidden rounded-2xl border border-white/10 bg-black/30">
              <div className="relative aspect-video bg-black">
                {t.url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={t.url} alt={t.concept.text} className="h-full w-full object-cover" />
                ) : (
                  <span className="flex h-full items-center justify-center px-2 text-center text-[11px] text-neutral-400">
                    {t.status === "failed" ? t.error ?? "Failed" : t.status === "waiting" ? "Manus has a question" : "Manus is making it…"}
                  </span>
                )}
              </div>
              <div className="space-y-1.5 p-2">
                <p className="truncate text-xs font-bold text-white">{t.concept.text}</p>
                {t.waiting && (
                  <div className="space-y-1">
                    <p className="line-clamp-4 text-[11px] text-amber-100">{t.waiting.prompt}</p>
                    {t.waiting.kind === "question" ? (
                      <div className="flex gap-1">
                        <input value={replies[t.id] ?? ""} onChange={(e) => setReplies((r) => ({ ...r, [t.id]: e.target.value }))} className="lp-input min-w-0 flex-1 !py-1 text-[11px]" aria-label="Answer Manus" />
                        <button type="button" onClick={() => void call({ action: "reply", id: t.id, text: replies[t.id] ?? "" }, "Answering…")} className={YT_GHOST}>
                          Send
                        </button>
                      </div>
                    ) : (
                      <button type="button" onClick={() => void call({ action: "allow", id: t.id }, "Allowing…")} className={YT_GHOST}>
                        Allow
                      </button>
                    )}
                  </div>
                )}
                <div className="flex flex-wrap gap-1">
                  {t.url && (
                    <a href={t.url} download className="rounded-full bg-white/5 px-2 py-0.5 text-[10px] font-semibold text-neutral-300 hover:text-white">
                      Download
                    </a>
                  )}
                  {!ACTIVE.includes(t.status) || t.status === "waiting" ? (
                    <button type="button" onClick={() => void call({ action: "redo", id: t.id, note: prompt("What should change? (leave empty to just try again)") ?? "" }, "Redoing…")} className="rounded-full bg-white/5 px-2 py-0.5 text-[10px] font-semibold text-neutral-300 hover:text-white">
                      Redo
                    </button>
                  ) : (
                    <button type="button" onClick={() => void call({ action: "stop", id: t.id }, "Stopping…")} className="rounded-full bg-white/5 px-2 py-0.5 text-[10px] font-semibold text-neutral-400 hover:text-rose-200">
                      Stop
                    </button>
                  )}
                  {t.taskUrl && (
                    <a href={t.taskUrl} target="_blank" rel="noreferrer" className="rounded-full bg-white/5 px-2 py-0.5 text-[10px] font-semibold text-neutral-400 hover:text-white">
                      Manus
                    </a>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
      {error && <p className="mt-2 text-xs text-rose-200">{error}</p>}
    </section>
  );
}
