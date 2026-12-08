"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import type { ChapterVideo } from "@/lib/youtube-studio/chapters";
import type { YoutubeVideoView } from "@/lib/youtube-studio/view";
import { FIT_OFF, chapterEditInstruction, chapterSize, fitNote, minutesOfWords, type TrainingEditStyle } from "@/lib/youtube-studio/shared";
import { NUM_FONT } from "@/components/engagement-launch-pad/styles";
import { SYNE } from "@/components/launch-pad";
import { api, send } from "@/components/creative-studio/client";
import { cutsInTab, runCut } from "@/components/creative-studio/pipeline";
import { AwsLimitNote } from "@/components/creative-studio/aws-limit-note";
import { Chip } from "@/components/creative-studio/canvas";
import { YT_CTA_CLASSES, YT_GHOST, ytApi, ytSend } from "@/components/youtube-studio/ui";
import { CTA_CLASSES } from "@/components/launch-pad";
import { PackageCard } from "@/components/youtube-studio/package-card";
import { TrainingEditPicker, trainingEditLabel } from "@/components/youtube-studio/training-edit-picker";

type Tone = "neutral" | "blue" | "red" | "amber" | "green";
type Kind = "manus" | "pick" | "poll" | "script" | "cut" | "edit" | "kling" | "fit" | "broll";

/** How many of each automatic step run at once across the video's chapters. */
const LIMIT = { manus: 1, script: 3, cut: 1, edit: 2, fit: 3, broll: 1 };

const chapterHref = (videoId: string, id: string) => `/dashboard/youtube-studio/${videoId}/chapters/${id}`;

/**
 * YouTube Studio's red, or Creative Studio's blue for a free training (Dec 7
 * 2026, Marcel: "let's not make this a YouTube thing"): its parts open as
 * ordinary Creative Studio VSL pages, and the words say parts.
 */
function toneOf(video: Pick<YoutubeVideoView, "kind" | "id">) {
  const training = video.kind === "training";
  return {
    training,
    cta: training ? CTA_CLASSES : YT_CTA_CLASSES,
    box: training ? "border-cyan-500/25 bg-cyan-500/[0.05]" : "border-red-500/25 bg-red-500/[0.05]",
    badge: training ? "bg-cyan-500/15 text-cyan-200" : "bg-red-500/15 text-red-200",
    link: training ? "text-cyan-200" : "text-red-200",
    hover: training ? "hover:text-cyan-100" : "hover:text-red-100",
    action: training ? "!border-blue-500/40 !bg-blue-600 !text-white hover:!bg-blue-500" : "!border-red-500/40 !bg-red-600 !text-white hover:!bg-red-500",
    final: training ? "border-cyan-500/30 bg-cyan-500/[0.06]" : "border-red-500/30 bg-red-500/[0.06]",
    part: training ? "part" : "chapter",
    Part: training ? "Part" : "Chapter",
    href: (id: string) => (training ? `/dashboard/creative-studio/${id}` : chapterHref(video.id, id)),
  };
}
const brollApi = (id: string) => `/api/dashboard/youtube-studio/chapters/${id}/broll`;

/** Where a chapter is, in words. */
function stageOf(v: ChapterVideo, firstScripted: boolean, first = "chapter 1"): { label: string; tone: Tone } {
  if (!v.hasFrame) {
    if (v.index > 0) return { label: "Waiting for the look", tone: "neutral" };
    if (v.manus?.waiting) return { label: "Manus has a question", tone: "amber" };
    if (v.manus?.status === "failed") return { label: "The look failed", tone: "red" };
    return { label: "Making the look", tone: "blue" };
  }
  if (v.clips.total === 0) return { label: v.index > 0 && !firstScripted ? `Waiting for ${first}` : "Writing the script", tone: "blue" };
  if (v.status === "scripted") return { label: `Script · ${minutesOfWords(v.words)} min`, tone: "amber" };
  if (v.status === "approved" || v.status === "rendering") {
    return { label: `Kling ${v.clips.done}/${v.clips.total}${v.clips.failed ? ` · ${v.clips.failed} failed` : ""}`, tone: v.clips.failed ? "red" : "blue" };
  }
  if (!v.finalCut) {
    if (v.cut?.status === "ready") return { label: "Cut ready", tone: "amber" };
    if (v.cut?.status === "failed") return { label: "Cut failed", tone: "red" };
    return { label: "Auto-cutting", tone: "blue" };
  }
  if (!v.edit && v.broll && !v.broll.planned) return { label: "Picking B-roll", tone: "blue" };
  if (!v.edit && v.broll && v.broll.pending > 0) return { label: `Cutting B-roll ${v.broll.ready}/${v.broll.ready + v.broll.pending}`, tone: "blue" };
  if (!v.edit) return { label: "Editing", tone: "blue" };
  if (v.edit.status === "rendering") return { label: v.edit.waiting ? "Render · in line" : `Render ${v.edit.progress}%`, tone: "blue" };
  if (v.edit.status === "done") return { label: "Done", tone: "green" };
  if (v.edit.status === "failed") return { label: "Render failed", tone: "red" };
  return { label: "Edit ready", tone: "amber" };
}

/**
 * The chapters of a YouTube video, made and moved along like a Creative
 * Studio batch: the look (chapter 1's frame, then the same frame for every
 * chapter), the scripts (chapter 1 first, so every chapter shares its
 * description of the frame), fit to length, one approval for all, then Kling
 * (kept fed a few clips at a time), auto-cuts, edits and renders. It runs
 * while the page is open; Kling and renders also carry on with it closed.
 */
export function ChapterBoard({
  video,
  onVideo,
  onError,
  drive = true,
  currentId,
}: {
  video: YoutubeVideoView;
  onVideo: (v: YoutubeVideoView) => void;
  onError: (m: string) => void;
  /** Moves the chapters along (false = only shows them: another tab is driving). */
  drive?: boolean;
  /** The part whose page this is (a training's parts show the board at the top). */
  currentId?: string;
}) {
  const [making, setMaking] = useState(false);
  if (video.chapters.length > 0) return <Board video={video} onVideo={onVideo} drive={drive} currentId={currentId} />;
  const n = video.outline?.chapters.length ?? 0;

  async function make() {
    setMaking(true);
    const r = await ytSend<YoutubeVideoView>(ytApi(`${video.id}/chapters`), "POST");
    setMaking(false);
    if (r.ok) onVideo(r.data);
    else onError(r.error);
  }

  return (
    <section className="rounded-3xl border border-red-500/25 bg-red-500/[0.05] p-4 sm:p-5">
      <p className="text-[15px] font-bold text-white" style={SYNE}>
        Make the {n} chapters
      </p>
      <p className="mt-1 text-xs leading-relaxed text-neutral-300">
        Each chapter becomes its own video: {video.frameUrl ? "every one starts from your frame" : "Manus makes the look on chapter 1 and you pick it for all of them"}, Claude writes its script with the {video.kind === "training" ? "free-training" : "YouTube"} rules (chapter 1 first), and you
        approve them all at once before anything goes to Kling. Save any outline changes first: the chapters are made from it as it is.
      </p>
      <button type="button" onClick={() => void make()} disabled={making || n < 3} className={`${YT_CTA_CLASSES} mt-3 !inline-flex`}>
        {making ? "Making the chapters…" : `Make the ${n} chapters`}
      </button>
    </section>
  );
}

function Board({ video, onVideo, drive, currentId }: { video: YoutubeVideoView; onVideo: (v: YoutubeVideoView) => void; drive: boolean; currentId?: string }) {
  const tone = toneOf(video);
  const driveRef = useRef(drive);
  driveRef.current = drive;
  const currentRef = useRef(currentId);
  currentRef.current = currentId;
  const [chapters, setChapters] = useState<ChapterVideo[] | null>(null);
  const [working, setWorking] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [bulk, setBulk] = useState<string | null>(null);
  const [feedNote, setFeedNote] = useState<string | null>(null);
  const [credits, setCredits] = useState<number | null>(null);
  const chaptersRef = useRef<ChapterVideo[] | null>(null);
  const errorsRef = useRef<Record<string, string>>({});
  const inflight = useRef(new Map<string, Kind>());
  const lastPoll = useRef(new Map<string, number>());
  const outline = video.outline;

  const refresh = useCallback(async () => {
    const r = await ytSend<{ chapters: ChapterVideo[] }>(ytApi(`${video.id}/board`), "GET");
    if (r.ok) {
      chaptersRef.current = r.data.chapters;
      setChapters(r.data.chapters);
    }
  }, [video.id]);

  useEffect(() => {
    let off = false;
    fetch("/api/dashboard/creative-studio/kling/status")
      .then((r) => r.json())
      .then((b) => !off && setCredits(typeof b?.credits === "number" ? b.credits : null))
      .catch(() => {});
    return () => {
      off = true;
    };
  }, []);

  const fail = useCallback((id: string, msg: string) => {
    errorsRef.current = { ...errorsRef.current, [id]: msg };
    setErrors(errorsRef.current);
  }, []);
  const clearError = (id: string) => {
    const next = { ...errorsRef.current };
    delete next[id];
    errorsRef.current = next;
    setErrors(next);
  };

  /** One step for one chapter (one at a time per chapter), then refresh. */
  const run = useCallback(
    (id: string, kind: Kind, label: string, fn: () => Promise<{ ok: boolean; error?: string } | unknown>) => {
      if (inflight.current.has(id)) return;
      inflight.current.set(id, kind);
      setWorking((w) => ({ ...w, [id]: label }));
      void (async () => {
        try {
          const r = (await fn()) as { ok?: boolean; error?: string } | undefined;
          if (r && r.ok === false) fail(id, r.error || "That step failed");
        } catch (err) {
          fail(id, err instanceof Error ? err.message : "That step failed");
        } finally {
          inflight.current.delete(id);
          setWorking((w) => {
            const next = { ...w };
            delete next[id];
            return next;
          });
          void refresh();
        }
      })();
    },
    [fail, refresh]
  );

  /** What starts a part's edit in `style`: the new way's style as it is, or the rulebook edit written for its place. */
  const editBody = useCallback(
    (v: ChapterVideo, style: TrainingEditStyle, count: number) =>
      style === "custom"
        ? { style: "custom", instruction: chapterEditInstruction(video.kind, v.index, count, outline?.chapters[v.index]?.title ?? "") }
        : { style },
    [video.kind, outline]
  );

  // The driver: every few seconds, refresh and move each chapter along.
  useEffect(() => {
    let stopped = false;
    const count = (k: Kind) => [...inflight.current.values()].filter((x) => x === k).length;
    const due = (id: string, every: number) => {
      const last = lastPoll.current.get(id) ?? 0;
      if (Date.now() - last < every) return false;
      lastPoll.current.set(id, Date.now());
      return true;
    };
    const tick = async () => {
      await refresh();
      const list = chaptersRef.current;
      // Another tab is moving this one along: just show it.
      if (!list || stopped || !outline || !driveRef.current) return;
      const first = list.find((v) => v.index === 0);
      const allFrames = list.every((v) => v.hasFrame);
      const firstScripted = Boolean(first && first.clips.total > 0);

      // Kling for the whole video: check, save finished clips, send the next drafts.
      if (list.some((v) => v.status === "approved" || v.status === "rendering") && !inflight.current.has("video") && due("video", 25_000)) {
        run("video", "kling", "Checking Kling…", async () => {
          const r = await ytSend<{ feed?: { note: string | null } }>(ytApi(`${video.id}/kling`), "POST");
          if (r.ok) setFeedNote(r.data.feed?.note ?? null);
          return r.ok ? { ok: true } : r;
        });
      }

      // A free training: Part 1's frame (picked on its page, like any VSL) goes to every part by itself.
      if (video.kind === "training" && first?.hasFrame && list.some((v) => !v.hasFrame) && !inflight.current.has("spread") && !errorsRef.current.spread) {
        run("spread", "pick", "Copying Part 1's look to every part…", () => ytSend(ytApi(`${video.id}/spread`), "POST"));
      }

      for (const v of list) {
        if (inflight.current.has(v.id) || errorsRef.current[v.id]) continue;
        const p = v.id;
        // The look: Manus makes chapter 1's frame from the outline's shot (the others wait for "use it for all").
        // A training's Part 1 is picked on its own page (Daniela's frames, or Manus there), like any VSL.
        if (!v.hasFrame) {
          if (v.index !== 0 || video.kind === "training") continue;
          if (v.firstOptionId) run(p, "pick", "Using Manus's frame…", () => send(api(`${p}/frame/pick`), "POST", { assetId: v.firstOptionId }));
          else if (v.manus && (v.manus.status === "running" || v.manus.status === "waiting")) {
            if (due(p, 8000)) run(p, "poll", "Manus is working…", () => send(api(`${p}/frame/poll`), "POST"));
          } else if (!v.manus && outline.shot && count("manus") < LIMIT.manus) {
            run(p, "manus", "Starting Manus…", () => send(api(`${p}/frame/generate`), "POST", { shot: outline.shot, count: 1 }));
          }
          continue;
        }
        // Scripts once every chapter has the look: chapter 1 first (it pins the frame's description), then three at a time.
        if (v.clips.total === 0) {
          if (allFrames && (v.index === 0 || firstScripted) && count("script") < LIMIT.script) {
            run(p, "script", "Claude is writing the script…", () => send(api(`${p}/script`), "POST", {}));
          }
          continue;
        }
        if (v.status === "clips_ready" && !v.finalCut && (!v.cut || v.cut.status === "cutting")) {
          // The part open on this page is cut by its own cut card, like any VSL page. And one cut at a
          // time in this tab, whoever runs it: two at once ran the server out of memory (Dec 7 2026).
          if (p !== currentRef.current && count("cut") < LIMIT.cut && cutsInTab() === 0) run(p, "cut", "Auto-cutting…", () => runCut(p));
          continue;
        }
        // Stock B-roll (when it's on): planned on the approved cut, then each shot cut, before the edit lays out around it.
        if (v.finalCut && !v.edit && v.broll && !v.broll.planned) {
          if (count("broll") < LIMIT.broll) run(p, "broll", "Claude is picking B-roll…", () => ytSend(brollApi(p), "POST", { action: "plan" }));
          continue;
        }
        if (v.finalCut && !v.edit && v.broll && v.broll.pending > 0) {
          if (count("broll") < LIMIT.broll) run(p, "broll", "Cutting the B-roll shots…", () => ytSend(brollApi(p), "POST", { action: "fetch" }));
          continue;
        }
        if (v.finalCut && !v.edit && count("edit") < LIMIT.edit) {
          // A training's parts are edited the way picked on its card (none until it's picked); a YouTube video's the rulebook way.
          const style: TrainingEditStyle | null = video.kind === "training" ? video.editStyle : "custom";
          if (!style) continue;
          run(p, "edit", style === "custom" ? "Claude is laying out the edit…" : `Claude is planning the ${trainingEditLabel(style)} edit…`, () =>
            send(api(`${p}/edit/start`), "POST", editBody(v, style, list.length))
          );
          continue;
        }
        if (v.edit?.status === "rendering" && due(p, 10_000)) run(p, "poll", "Checking the render…", () => send(api(`${p}/edit/poll`), "POST"));
      }
    };
    void tick();
    const t = setInterval(() => void tick(), 6000);
    return () => {
      stopped = true;
      clearInterval(t);
    };
  }, [refresh, run, outline, video.id, video.kind, video.editStyle, editBody]);

  if (!chapters || !outline) return <div className="h-32 animate-pulse rounded-3xl bg-white/5" />;

  const first = chapters.find((v) => v.index === 0);
  const firstScripted = Boolean(first && first.clips.total > 0);
  // A training copies Part 1's look by itself (the driver), so there's nothing to press.
  const lookPending = !tone.training && Boolean(first?.hasFrame && chapters.some((v) => !v.hasFrame));
  const needsLook = tone.training && first && !first.hasFrame;
  const target = (v: ChapterVideo) => outline.chapters[v.index]?.minutes ?? 0;
  const scripted = chapters.filter((v) => v.status === "scripted" && v.clips.total > 0);
  const allScripted = scripted.length === chapters.length;
  const offLength = scripted.filter((v) => Math.abs(v.words - chapterSize(target(v)).words) > FIT_OFF * chapterSize(target(v)).words);
  const onKling = chapters.filter((v) => v.status === "approved" || v.status === "rendering");
  const cutsReady = chapters.filter((v) => !v.finalCut && v.cut?.status === "ready");
  const toRender = chapters.filter((v) => v.edit && (v.edit.status === "draft" || v.edit.status === "failed"));
  const done = chapters.filter((v) => v.edit?.status === "done").length;
  const scriptedMinutes = Math.round(chapters.reduce((t, v) => t + minutesOfWords(v.words), 0) * 10) / 10;
  const clipsTotal = chapters.reduce((t, v) => t + v.clips.total, 0);
  const clipsDone = chapters.reduce((t, v) => t + v.clips.done, 0);

  /** A bulk action over chapters, `limit` at a time. */
  async function each(list: ChapterVideo[], label: string, limit: number, fn: (v: ChapterVideo) => Promise<unknown>) {
    const queue = [...list];
    let n = 0;
    setBulk(`${label} · 0 of ${list.length}`);
    const worker = async () => {
      while (queue.length) {
        const v = queue.shift()!;
        try {
          const r = (await fn(v)) as { ok?: boolean; error?: string } | undefined;
          if (r && r.ok === false) fail(v.id, r.error || "That step failed");
        } catch (err) {
          fail(v.id, err instanceof Error ? err.message : "That step failed");
        }
        n++;
        setBulk(`${label} · ${n} of ${list.length}`);
      }
    };
    await Promise.all(Array.from({ length: Math.min(limit, list.length) }, worker));
    setBulk(null);
    void refresh();
  }

  /** Swap, remove or skip a chapter's B-roll; a chapter already edited gets a new edit version with the shots as they are now. */
  async function brollAction(v: ChapterVideo, action: "swap" | "remove" | "skip", assetId?: string) {
    if (action === "remove" && !confirm("Drop this B-roll shot? Her face stays on screen there instead.")) return;
    clearError(v.id);
    run(v.id, "broll", action === "swap" ? "Swapping the shot…" : action === "remove" ? "Dropping the shot…" : "Skipping B-roll…", async () => {
      const r = await ytSend(brollApi(v.id), "POST", { action, assetId });
      if (!r.ok) return r;
      if (v.edit && action !== "skip") return ytSend(brollApi(v.id), "POST", { action: "apply" });
      return r;
    });
  }

  async function spread() {
    setBulk("Copying the look to every chapter…");
    const r = await ytSend<YoutubeVideoView>(ytApi(`${video.id}/spread`), "POST");
    setBulk(null);
    if (r.ok) onVideo(r.data);
    else if (first) fail(first.id, r.error);
    void refresh();
  }

  /** A training's edit for every part; parts already edited another way can be re-edited in it. */
  async function pickEditStyle(style: TrainingEditStyle) {
    if (!chapters || style === video.editStyle) return;
    const r = await ytSend<YoutubeVideoView>(ytApi(video.id), "PATCH", { editStyle: style });
    if (!r.ok) {
      fail("video", r.error);
      return;
    }
    onVideo(r.data);
    const edited = chapters.filter((v) => v.edit && v.edit.status !== "rendering" && v.edit.style !== style);
    if (edited.length === 0) return;
    const rendered = edited.filter((v) => v.edit?.status === "done").length;
    const label = trainingEditLabel(style);
    if (
      !confirm(
        `Re-edit the ${edited.length} ${tone.part}${edited.length > 1 ? "s" : ""} already edited another way in ${label}?${
          rendered ? ` ${rendered} of them ${rendered > 1 ? "are" : "is"} rendered and will need rendering again.` : ""
        } Cancel keeps ${edited.length > 1 ? "them" : "it"} as ${edited.length > 1 ? "they are" : "it is"}; the parts not edited yet are edited in ${label} either way.`
      )
    )
      return;
    void each(edited, `Re-editing in ${label}`, LIMIT.edit, (v) => send(api(`${v.id}/edit/start`), "POST", editBody(v, style, chapters.length)));
  }

  function approveAll() {
    const credits$ = scripted.reduce((t, v) => t + v.clips.credits, 0);
    const clips = scripted.reduce((t, v) => t + v.clips.total, 0);
    const short = credits !== null && credits < credits$ ? ` Your balance (${credits.toLocaleString("en-US")}) covers part of it: the rest waits for a top-up.` : "";
    if (!confirm(`Approve all ${scripted.length} ${tone.part}s and send ${clips} clips to Kling? About ${credits$.toLocaleString("en-US")} credits from your kling.ai plan.${short} Clips go a few at a time while this page (or the background job) runs.`)) return;
    void each(scripted, "Approving", 1, (v) => send(api(`${v.id}/approve`), "POST"));
  }

  return (
    <section className="space-y-4">
      <div className="rounded-3xl border border-white/10 bg-white/[0.04] p-4 backdrop-blur-sm sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-[15px] font-bold text-white" style={SYNE}>
            {tone.training ? "Parts" : "Chapters"}
          </h2>
          <div className="flex flex-wrap gap-1.5">
            {bulk && <Chip tone="blue">{bulk}</Chip>}
            {clipsTotal > 0 && <Chip tone="neutral">{scriptedMinutes} min scripted</Chip>}
            {onKling.length > 0 && (
              <Chip tone="blue">
                Kling {clipsDone}/{clipsTotal}
              </Chip>
            )}
            <Chip tone={done === chapters.length ? "green" : "neutral"}>
              {done}/{chapters.length} done
            </Chip>
          </div>
        </div>
        <p className="mt-1 text-xs leading-relaxed text-neutral-400">
          The look, scripts, Kling, auto-cuts and edits move along by themselves while this page is open; Kling and renders also carry on when it&apos;s closed. Open a {tone.part} to fix anything by hand.
          {!drive && " (Another tab of this training is moving it along.)"}
        </p>

        <div className="mt-3 space-y-2.5">
          {needsLook && first && (
            <div className={`rounded-2xl border p-3 text-sm text-neutral-200 ${tone.box}`}>
              <b className="text-white">First, the look.</b> Pick Daniela&apos;s frame on{" "}
              {currentId === first.id ? (
                "this page (Part 1), below"
              ) : (
                <Link href={tone.href(first.id)} className={`font-semibold underline underline-offset-2 ${tone.link}`}>
                  Part 1
                </Link>
              )}
              , like any VSL. Every part gets the same frame, then the scripts are written (Part 1 first).
            </div>
          )}
          {lookPending && first && (
            <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-red-500/25 bg-red-500/[0.06] p-3">
              {first.frameUrl && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={first.frameUrl} alt="Chapter 1's frame" className="h-20 w-36 rounded-xl border border-white/10 object-cover" />
              )}
              <div className="min-w-0 flex-1 text-sm text-neutral-200">
                <b className="text-white">The look.</b> Use chapter 1&apos;s frame for every chapter, so the whole video looks like one shoot. To change it first, open{" "}
                <Link href={chapterHref(video.id, first.id)} className="font-semibold text-red-200 underline underline-offset-2">
                  chapter 1
                </Link>
                .
              </div>
              <button type="button" onClick={() => void spread()} disabled={Boolean(bulk)} className={`${YT_CTA_CLASSES} !inline-flex !min-h-10 !px-4 !py-2 !text-xs`}>
                Use it for all {chapters.length}
              </button>
            </div>
          )}
          {offLength.length > 0 && (
            <Action
              tone={tone.action}
              text={`${offLength.length} ${tone.part}${offLength.length > 1 ? "s are" : " is"} more than ${Math.round(FIT_OFF * 100)}% off ${offLength.length > 1 ? "their" : "its"} length. Claude can fit ${offLength.length > 1 ? "them" : "it"} (every beat kept).`}
              button={`Fit ${offLength.length} to length`}
              onClick={() => void each(offLength, "Fitting", LIMIT.fit, (v) => send(api(`${v.id}/script/revise`), "POST", { note: fitNote(target(v), v.words) }))}
              disabled={Boolean(bulk)}
            />
          )}
          {allScripted && (
            <Action
              tone={tone.action}
              text={`All ${chapters.length} scripts are written (${scriptedMinutes} of ${video.targetMinutes} min). Read any of them on its ${tone.part} page, then send them all to Kling.`}
              button={`Approve all ${chapters.length} ${tone.part}s`}
              sub={`≈ ${scripted.reduce((t, v) => t + v.clips.credits, 0).toLocaleString("en-US")} credits${credits !== null ? ` · you have ${credits.toLocaleString("en-US")}` : ""}`}
              onClick={approveAll}
              disabled={Boolean(bulk)}
            />
          )}
          {feedNote && onKling.length > 0 && <p className="rounded-xl border border-amber-400/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-100">Kling: {feedNote}</p>}
          {tone.training && (
            <TrainingEditPicker
              current={video.editStyle}
              needed={!video.editStyle && chapters.some((v) => v.finalCut && !v.edit)}
              disabled={Boolean(bulk)}
              onPick={(s) => void pickEditStyle(s)}
            />
          )}
          {cutsReady.length > 0 && (
            <Action
              tone={tone.action}
              text={`${cutsReady.length} auto-cut${cutsReady.length > 1 ? "s" : ""} ready to watch (open a ${tone.part} to fix a cut in plain words).`}
              button={`Approve ${cutsReady.length} cut${cutsReady.length > 1 ? "s" : ""}`}
              onClick={() => void each(cutsReady, "Approving cuts", 3, (v) => send(api(`${v.id}/cut/approve`), "POST"))}
              disabled={Boolean(bulk)}
            />
          )}
          {toRender.length > 0 && (
            <Action
              tone={tone.action}
              text={`${toRender.length} ${tone.part} edit${toRender.length > 1 ? "s" : ""} ready. Watch them on their pages, then render.`}
              button={`Render ${toRender.length} ${tone.part}${toRender.length > 1 ? "s" : ""}`}
              onClick={() => void each(toRender, "Starting renders", 2, (v) => send(api(`${v.id}/edit/render`), "POST"))}
              disabled={Boolean(bulk)}
            />
          )}
          {/* While parts are ready or rendering: the AWS limit behind how many render at once (hidden once it's high). */}
          {(toRender.length > 0 || chapters.some((v) => v.edit?.status === "rendering")) && <AwsLimitNote />}
        </div>
      </div>

      {(done === chapters.length || video.stitch) && <FinalCard video={video} ready={done === chapters.length} onVideo={onVideo} />}
      {/* A free training goes on a landing page: no YouTube title, description, tags or captions file. */}
      {video.kind !== "training" && chapters.every((v) => v.finalCut) && <PackageCard key={video.package?.at ?? "none"} video={video} onVideo={onVideo} />}

      <ol className="space-y-2">
        {chapters.map((v) => {
          // A training's Part 1 waits for you to pick the frame on its page (no Manus on its own).
          const st =
            tone.training && v.index === 0 && !v.hasFrame
              ? { label: "Pick the frame", tone: "amber" as Tone }
              : tone.training && v.finalCut && !v.edit && !video.editStyle && !v.broll?.pending && (!v.broll || v.broll.planned)
                ? { label: "Pick the edit style", tone: "amber" as Tone }
                : stageOf(v, firstScripted, tone.training ? "Part 1" : "chapter 1");
          const goal = target(v);
          const size = chapterSize(goal);
          const off = v.clips.total > 0 && Math.abs(v.words - size.words) > FIT_OFF * size.words;
          return (
            <li key={v.id} className={`flex flex-wrap items-center gap-3 rounded-2xl border p-3 ${v.id === currentId ? "border-cyan-400/50 bg-cyan-500/[0.08]" : "border-white/10 bg-white/[0.03]"}`}>
              <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold ${tone.badge}`} style={NUM_FONT}>
                {v.index + 1}
              </span>
              <div className="min-w-0 flex-1">
                <Link href={tone.href(v.id)} className={`block truncate text-sm font-bold text-white ${tone.hover}`}>
                  {v.id === currentId ? "▸ " : ""}
                  {outline.chapters[v.index]?.title ?? v.title}
                </Link>
                <p className="text-[11px] text-neutral-400" style={NUM_FONT}>
                  {v.clips.total > 0 ? `${minutesOfWords(v.words)} of ${goal} min · ${v.clips.total} clips` : `${goal} min · ${size.clips[0]}–${size.clips[1]} clips planned`}
                  {off ? " · off length" : ""}
                </p>
                {errors[v.id] && (
                  <p className="mt-1 text-[11px] text-rose-300">
                    {errors[v.id]}{" "}
                    <button type="button" onClick={() => clearError(v.id)} className="font-bold text-white underline underline-offset-2">
                      Retry
                    </button>
                    {v.broll && !v.broll.planned && v.finalCut && (
                      <>
                        {" · "}
                        <button type="button" onClick={() => void brollAction(v, "skip")} className="font-bold text-white underline underline-offset-2">
                          No B-roll on this chapter
                        </button>
                      </>
                    )}
                  </p>
                )}
              </div>
              <span className="flex shrink-0 flex-col items-end gap-1">
                <Chip tone={st.tone}>{working[v.id] ?? st.label}</Chip>
              </span>
              {v.broll && v.broll.shots.length > 0 && <BrollStrip v={v} busy={Boolean(working[v.id])} onAction={(action, id) => void brollAction(v, action, id)} />}
            </li>
          );
        })}
      </ol>
      {(errors.video || errors.spread) && (
        <p className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
          {errors.video ?? errors.spread}{" "}
          <button type="button" onClick={() => clearError(errors.video ? "video" : "spread")} className="font-bold text-white underline underline-offset-2">
            Retry
          </button>
        </p>
      )}
    </section>
  );
}

/** The whole video: join the rendered chapters into one MP4 (again when a chapter changes), watch it, download it. */
function FinalCard({ video, ready, onVideo }: { video: YoutubeVideoView; ready: boolean; onVideo: (v: YoutubeVideoView) => void }) {
  const [joining, setJoining] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const st = video.stitch;
  // A join older than its 6-minute claim belongs to a request that died.
  const [loadedAt] = useState(() => Date.now());
  const live = joining || (st?.status === "joining" && loadedAt - new Date(st.at).getTime() < 6 * 60_000);

  async function join() {
    setJoining(true);
    setError(null);
    const r = await ytSend<YoutubeVideoView>(ytApi(`${video.id}/stitch`), "POST");
    setJoining(false);
    if (r.ok) onVideo(r.data);
    else {
      setError(r.error);
      if (r.data) onVideo(r.data);
    }
  }

  // A join from before Dec 7 2026 is a fragmented MP4 (slow to start playing): make the fast-start copy once.
  const asked = useRef(false);
  const oldFormat = st?.status === "done" && !st.format;
  useEffect(() => {
    if (!oldFormat || asked.current) return;
    asked.current = true;
    void ytSend<YoutubeVideoView>(ytApi(`${video.id}/stitch`), "POST", { action: "faststart" }).then((r) => {
      if (r.data) onVideo(r.data);
      if (!r.ok) setError(r.error);
    });
  }, [oldFormat, video.id, onVideo]);

  const mb = st?.bytes ? Math.round(st.bytes / 1024 / 1024) : null;
  const length = st?.durationS ? `${Math.floor(st.durationS / 60)}:${String(Math.round(st.durationS % 60)).padStart(2, "0")}` : null;
  return (
    <div className={`rounded-3xl border p-4 sm:p-5 ${toneOf(video).final}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[15px] font-bold text-white" style={SYNE}>
          {video.kind === "training" ? "The training" : "The YouTube video"}
        </p>
        {st?.status === "done" && (
          <Chip tone={st.current ? "green" : "amber"}>
            {st.current ? "Up to date" : `A ${toneOf(video).part} changed since`} · {length}
            {mb ? ` · ${mb >= 1024 ? `${(mb / 1024).toFixed(1)} GB` : `${mb} MB`}` : ""}
          </Chip>
        )}
      </div>
      {st?.status === "done" && st.url ? (
        <div className="mt-3 space-y-3">
          <video src={st.url} controls playsInline preload="metadata" className="aspect-video w-full rounded-2xl border border-white/10 bg-black" />
          <div className="flex flex-wrap items-center gap-2">
            {/* A link S3 sends as a download (attachment): a plain link to another site opens instead of saving. */}
            <a href={st.downloadUrl ?? st.url} download className={`${toneOf(video).cta} !inline-flex !min-h-10 !px-4 !py-2 !text-xs`}>
              Download the MP4
            </a>
            {ready && !st.current && (
              <button type="button" onClick={() => void join()} disabled={live} className={YT_GHOST}>
                {live ? "Joining…" : "Join again with the new renders"}
              </button>
            )}
            <span className="text-[11px] text-neutral-500">The link lasts 6 hours (reload the page for a new one).</span>
          </div>
        </div>
      ) : (
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <p className="min-w-0 flex-1 text-sm text-neutral-200">
            {ready
              ? `Every chapter is rendered. Join them into one MP4 for ${video.kind === "training" ? "your landing page" : "YouTube"}: the video is copied as it is (no quality loss), only the sound is evened out at the joins.`
              : `Render every ${toneOf(video).part} first.`}
          </p>
          {ready && (
            <button type="button" onClick={() => void join()} disabled={live} className={`${toneOf(video).cta} !inline-flex !min-h-10 !px-4 !py-2 !text-xs`}>
              {live ? "Joining… (a few minutes)" : "Join into one video"}
            </button>
          )}
        </div>
      )}
      {oldFormat && !error && (
        <p className="mt-2 text-xs text-cyan-200">Making a copy that starts playing right away (about a minute; the download and preview switch to it by themselves)…</p>
      )}
      {st?.status === "done" && st.problem && <p className="mt-2 text-xs text-rose-200">{st.problem}</p>}
      {(error || st?.error) && <p className="mt-2 text-xs text-rose-200">{error ?? st?.error}</p>}
    </div>
  );
}

/** A chapter's stock B-roll shots: each with its time, what was searched, the credit, Swap and Remove. */
function BrollStrip({ v, busy, onAction }: { v: ChapterVideo; busy: boolean; onAction: (action: "swap" | "remove", id: string) => void }) {
  const shots = v.broll?.shots ?? [];
  return (
    <div className="w-full">
      <div className="cs-scroll -mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
        {shots.map((sh) => (
          <div key={sh.id} className="w-40 shrink-0 overflow-hidden rounded-xl border border-white/10 bg-black/30">
            <div className="relative aspect-video bg-black">
              {sh.url ? (
                <video src={sh.url} muted playsInline preload="metadata" controls className="h-full w-full object-cover" />
              ) : (
                <span className="flex h-full items-center justify-center text-[10px] text-neutral-500">{sh.status === "failed" ? "Failed" : "Cutting…"}</span>
              )}
              <span className="absolute left-1 top-1 rounded bg-black/75 px-1 text-[10px] font-bold text-white" style={NUM_FONT}>
                {sh.start.toFixed(1)}–{sh.end.toFixed(1)}s
              </span>
            </div>
            <div className="space-y-1 p-1.5">
              <p className="truncate text-[10px] text-neutral-300" title={sh.query}>
                {sh.query}
              </p>
              {sh.error && <p className="line-clamp-2 text-[10px] text-rose-300">{sh.error}</p>}
              <div className="flex gap-1">
                {sh.options > 1 && (
                  <button type="button" disabled={busy} onClick={() => onAction("swap", sh.id)} className="rounded-full bg-white/5 px-2 py-0.5 text-[10px] font-semibold text-neutral-300 hover:text-white disabled:opacity-40">
                    Swap
                  </button>
                )}
                <button type="button" disabled={busy} onClick={() => onAction("remove", sh.id)} className="rounded-full bg-white/5 px-2 py-0.5 text-[10px] font-semibold text-neutral-400 hover:text-rose-200 disabled:opacity-40">
                  Remove
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>
      <p className="mt-1 text-[10px] text-neutral-500">
        Stock footage from{" "}
        <a href="https://www.pexels.com" target="_blank" rel="noreferrer" className="underline underline-offset-2 hover:text-white">
          Pexels
        </a>
        , credited in the description. It plays full screen while she keeps talking.
      </p>
    </div>
  );
}

function Action({ text, button, sub, onClick, disabled, tone = "!border-red-500/40 !bg-red-600 !text-white hover:!bg-red-500" }: { text: string; button: string; sub?: string; onClick: () => void; disabled?: boolean; tone?: string }) {
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-white/10 bg-black/20 p-3">
      <p className="min-w-0 flex-1 text-sm text-neutral-200">{text}</p>
      <div className="flex flex-col items-end gap-0.5">
        <button type="button" onClick={onClick} disabled={disabled} className={`${YT_GHOST} ${tone}`}>
          {button}
        </button>
        {sub && (
          <span className="text-[10px] text-neutral-500" style={NUM_FONT}>
            {sub}
          </span>
        )}
      </div>
    </div>
  );
}
