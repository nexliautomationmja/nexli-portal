"use client";

/** YouTube Studio's red versions of the Launch Pad buttons. */
export const YT_CTA_CLASSES =
  "flex items-center justify-center gap-2 min-h-11 bg-red-600 text-white px-6 py-3 rounded-full text-sm font-bold hover:bg-red-500 hover:scale-[1.02] active:scale-[0.98] transition-all shadow-xl shadow-red-600/20 disabled:opacity-50 disabled:hover:scale-100";

export const YT_GHOST =
  "inline-flex min-h-9 items-center gap-1.5 rounded-full border border-white/10 bg-white/5 px-3.5 text-xs font-semibold text-neutral-300 hover:bg-white/10 hover:text-white disabled:opacity-50";

export const ytApi = (path = "") => `/api/dashboard/youtube-studio/videos${path ? `/${path}` : ""}`;
export const ytHref = (id?: string) => `/dashboard/youtube-studio${id ? `/${id}` : ""}`;

/** JSON fetch that returns { ok, data } or { ok: false, error }. */
export async function ytSend<T>(url: string, method: string, body?: unknown): Promise<{ ok: true; data: T } | { ok: false; error: string; data?: T }> {
  try {
    const r = await fetch(url, {
      method,
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const data = await r.json().catch(() => null);
    if (!r.ok) return { ok: false, error: data?.error || `Request failed (${r.status})`, data: data ?? undefined };
    return { ok: true, data };
  } catch {
    return { ok: false, error: "Network error. Check your connection and try again." };
  }
}
