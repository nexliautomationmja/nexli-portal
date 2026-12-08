"use client";

import type { ProjectDetail } from "@/lib/creative-studio/service";
import { api, send } from "@/components/creative-studio/client";

/**
 * Pipeline steps the browser drives, shared by a video's own page and the
 * batch page so both run exactly the same calls.
 */

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Resolves once the tab is in front again (a phone pauses background tabs mid-request). */
function visible(): Promise<void> {
  if (typeof document === "undefined" || !document.hidden) return Promise.resolve();
  return new Promise((resolve) => {
    const on = () => {
      if (document.hidden) return;
      document.removeEventListener("visibilitychange", on);
      resolve();
    };
    document.addEventListener("visibilitychange", on);
  });
}

/** Stop waiting on a cut after this long (it keeps going on the server). */
const WAIT_LIMIT_MS = 60 * 60_000;

/**
 * The whole auto-cut for a video whose clips are all rendered. The server
 * cuts it (Dec 8 2026, cut-runner.ts: page open or not, several videos at
 * once); this starts it (or makes sure workers are on a running one) and
 * waits for the rough cut.
 */
export async function runCut(projectId: string): Promise<ProjectDetail> {
  const got = await send(api(projectId), "GET");
  if (!got.ok) throw new Error(got.error);
  let detail = got.data;
  const first = detail.cuts[detail.cuts.length - 1];
  const r = await send(api(`${projectId}/cut/start`), "POST", first?.status === "cutting" ? { resume: true } : first ? { note: "Retry" } : {});
  if (!r.ok) throw new Error(r.error);
  detail = r.data;
  const started = Date.now();
  for (;;) {
    const cut = detail.cuts[detail.cuts.length - 1];
    if (!cut) throw new Error("The cut didn't start");
    if (cut.status === "ready" || cut.status === "approved") return detail;
    if (cut.status === "failed") throw new Error(`Auto-cut stopped: ${cut.error ?? "the cut didn't finish."}`);
    if (Date.now() - started > WAIT_LIMIT_MS) throw new Error("The auto-cut is taking over an hour. It keeps going on the server; check back later.");
    await sleep(6000);
    await visible();
    const next = await send(api(projectId), "GET");
    if (next.ok) detail = next.data;
  }
}

/** Approve the script and send every clip to Kling (the same two calls as the script card). */
export async function approveAndRender(projectId: string): Promise<ProjectDetail> {
  const a = await send(api(`${projectId}/approve`), "POST");
  if (!a.ok) throw new Error(a.error);
  const r = await send(api(`${projectId}/render`), "POST", {});
  if (!r.ok) throw new Error(r.error);
  return r.data;
}
