"use client";

import { useRef, useState } from "react";
import type { ProjectDetail } from "@/lib/creative-studio/service";
import type { BrandLogo } from "@/remotion/logos";
import { api, send } from "@/components/creative-studio/client";

/**
 * Brand logos in a new-way edit's captions (Dec 7 2026, Marcel: "when a brand
 * is mentioned … their logo pulls up … with the captions"): each brand Claude
 * found, its logo, on or off; upload your own where none was found (or the
 * one found isn't right). Uploads are kept for every video.
 */
export function LogosRow({
  projectId,
  logos,
  vertical,
  disabled,
  onChange,
  onError,
}: {
  projectId: string;
  logos: BrandLogo[] | undefined;
  vertical: boolean;
  disabled: boolean;
  onChange: (d: ProjectDetail) => void;
  onError: (m: string) => void;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const uploadFor = useRef<string | null>(null);
  const off = disabled || Boolean(busy);

  async function call(label: string, body: Record<string, unknown>) {
    setBusy(label);
    const r = await send(api(`${projectId}/edit/logos`), "POST", body);
    setBusy(null);
    if (r.ok) onChange(r.data);
    else onError(r.error);
  }
  function pick(name: string) {
    uploadFor.current = name;
    file.current?.click();
  }
  function upload(f: File | undefined) {
    const name = uploadFor.current;
    if (!f || !name) return;
    if (f.size > 3_000_000) return onError("That image is too big (3 MB at most).");
    const reader = new FileReader();
    reader.onload = () => void call(`Saving ${name}'s logo…`, { action: "upload", name, dataUrl: String(reader.result) });
    reader.onerror = () => onError("That file couldn't be read.");
    reader.readAsDataURL(f);
  }

  const hasMeta = (logos ?? []).some((l) => l.meta);
  return (
    <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-3">
      <input
        ref={file}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/svg+xml"
        className="hidden"
        onChange={(e) => {
          upload(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-neutral-400">Brand logos</p>
        {busy && <span className="text-xs text-cyan-200">{busy}</span>}
        <button
          type="button"
          onClick={() => void call("Claude is finding the brands…", { action: "find" })}
          disabled={off}
          className="ml-auto min-h-9 rounded-full border border-white/15 bg-white/5 px-3.5 text-xs font-bold text-white hover:border-cyan-400/40 disabled:opacity-50"
        >
          {logos === undefined ? "Find brand logos" : "Look again"}
        </button>
      </div>
      {logos === undefined ? (
        <p className="mt-1 text-xs leading-relaxed text-neutral-400">When she names a brand (Meta, Instagram, Panda Express…), its logo pops up in the captions with the word. This edit was made before logos: find them.</p>
      ) : logos.length === 0 ? (
        <p className="mt-1 text-xs text-neutral-400">No brands named in this video.</p>
      ) : (
        <>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {logos.map((l) => {
              const on = Boolean(l.src) && !l.off;
              return (
                <span
                  key={l.name}
                  className={`inline-flex items-center gap-1.5 rounded-full border py-1 pl-1 pr-1.5 text-xs ${
                    on ? "border-cyan-400/50 bg-cyan-500/10 text-white" : "border-white/10 bg-white/[0.03] text-neutral-400"
                  }`}
                >
                  {l.src ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={l.src} alt="" className={`h-6 w-6 rounded-md object-contain ${on ? "" : "opacity-40 grayscale"}`} />
                  ) : (
                    <span className="flex h-6 w-6 items-center justify-center rounded-md border border-dashed border-white/20 text-[10px]">?</span>
                  )}
                  {l.src ? (
                    <button
                      type="button"
                      onClick={() => void call(`${on ? "Leaving out" : "Showing"} ${l.name}…`, { action: "toggle", name: l.name, on: !on })}
                      disabled={off}
                      aria-pressed={on}
                      title={on ? "Shown: tap to leave it out" : "Left out: tap to show it"}
                      className="min-h-7 font-semibold disabled:opacity-50"
                    >
                      {l.name}
                      {l.meta && l.name.trim().toLowerCase() !== "meta" ? " · Meta" : ""}
                      {on ? " ✓" : ""}
                    </button>
                  ) : (
                    <span className="font-semibold">{l.name}</span>
                  )}
                  <button
                    type="button"
                    onClick={() => pick(l.name)}
                    disabled={off}
                    title={l.src ? "Use your own logo" : "No logo found: upload one"}
                    className={`min-h-7 rounded-full px-2 text-[11px] font-bold disabled:opacity-50 ${l.src ? "text-neutral-400 hover:text-white" : "bg-amber-500/20 text-amber-100 hover:bg-amber-500/30"}`}
                  >
                    {l.src ? "↑" : "Upload"}
                  </button>
                </span>
              );
            })}
          </div>
          <p className="mt-2 text-[11px] leading-relaxed text-neutral-400">
            Each logo pops up just before the word that names it. Tap a name to leave it out; ↑ uses your own logo (kept for every video).
            {hasMeta &&
              (vertical
                ? " Meta's own logos (Meta, Facebook, Instagram…) start off in an ad: Meta's ad rules need its approval to use them, so an ad showing them can be rejected."
                : " Meta's own logos are on in a VSL (a landing page); if this runs as a Meta ad, Meta's rules need its approval to use them.")}
          </p>
        </>
      )}
    </div>
  );
}
