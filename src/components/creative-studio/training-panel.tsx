"use client";

import { useEffect, useRef, useState } from "react";
import { NUM_FONT } from "@/components/engagement-launch-pad/styles";
import { AssistantCard, Chip, ErrorStrip } from "@/components/creative-studio/canvas";
import { ChapterBoard } from "@/components/youtube-studio/board";
import { ytApi, ytSend } from "@/components/youtube-studio/ui";
import type { YoutubeVideoView } from "@/lib/youtube-studio/view";
import { VSL_AUDIENCES } from "@/lib/creative-studio/vsl-shared";

/**
 * A free training around one of its parts (Dec 7 2026, Marcel: "show just
 * the same way … as if we're building in a regular Creative Studio … let's
 * not create it in the YouTube Studio"). Each part is an ordinary Creative
 * Studio VSL page; this card on top shows the whole training: its modules
 * and where each part is, the bulk steps (scripts, one approval, Kling,
 * cuts, edits, renders), and at the end the parts joined into one video.
 * Only one open tab moves the training along at a time (a lock in this
 * browser's storage, renewed while the tab is open).
 */

const LOCK_MS = 20_000;
const tabId = typeof window !== "undefined" ? `${Date.now()}-${Math.random().toString(36).slice(2)}` : "server";

/** Whether this tab drives the training (claims the lock when it's free or stale, and keeps renewing it). */
function useDriverLock(videoId: string): boolean {
  const [mine, setMine] = useState(false);
  useEffect(() => {
    const key = `training-driver:${videoId}`;
    const claim = () => {
      try {
        const raw = localStorage.getItem(key);
        const held = raw ? (JSON.parse(raw) as { tab: string; at: number }) : null;
        if (!held || held.tab === tabId || Date.now() - held.at > LOCK_MS) {
          localStorage.setItem(key, JSON.stringify({ tab: tabId, at: Date.now() }));
          setMine(true);
        } else setMine(false);
      } catch {
        // No storage (private mode): drive anyway.
        setMine(true);
      }
    };
    claim();
    const t = setInterval(claim, 5_000);
    const release = () => {
      try {
        const raw = localStorage.getItem(key);
        if (raw && (JSON.parse(raw) as { tab: string }).tab === tabId) localStorage.removeItem(key);
      } catch {
        /* nothing to release */
      }
    };
    window.addEventListener("pagehide", release);
    return () => {
      clearInterval(t);
      window.removeEventListener("pagehide", release);
      release();
    };
  }, [videoId]);
  return mine;
}

export function TrainingPanel({ videoId, projectId }: { videoId: string; projectId: string }) {
  const [video, setVideo] = useState<YoutubeVideoView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(true);
  const drive = useDriverLock(videoId);
  const loaded = useRef(false);

  useEffect(() => {
    if (loaded.current) return;
    loaded.current = true;
    void ytSend<YoutubeVideoView>(ytApi(videoId), "GET").then((r) => {
      if (r.ok) setVideo(r.data);
      else setError(r.error);
    });
  }, [videoId]);

  if (!video) return error ? <ErrorStrip onClose={() => setError(null)}>{error}</ErrorStrip> : <div className="h-24 animate-pulse rounded-3xl bg-white/5" />;

  const me = video.chapters.find((c) => c.id === projectId);
  const audience = VSL_AUDIENCES.find((a) => a.id === video.vslAudience)?.label;
  return (
    <AssistantCard
      accent="cyan"
      icon={
        <>
          <path d="M4 5h16v11H4z" />
          <path d="M9 9l5 2.5L9 14z" />
          <path d="M8 20h8" />
        </>
      }
      title={video.title}
      right={
        <span className="flex flex-wrap items-center gap-1.5" style={NUM_FONT}>
          <Chip tone="blue">Free training</Chip>
          <Chip>{video.targetMinutes} min</Chip>
          {me && (
            <Chip>
              Part {me.index + 1} of {video.chapters.length}
            </Chip>
          )}
        </span>
      }
    >
      <p className="text-xs leading-relaxed text-neutral-400">
        A VSL in training style{audience ? ` for “${audience}”` : ""}, made in {video.chapters.length} parts: each part is a VSL page like this one, and they&apos;re joined into one video at the end.{" "}
        <button type="button" onClick={() => setOpen((o) => !o)} className="font-semibold text-cyan-200 hover:text-white">
          {open ? "Hide the parts" : "Show the parts"}
        </button>
      </p>
      {error && (
        <div className="mt-2">
          <ErrorStrip onClose={() => setError(null)}>{error}</ErrorStrip>
        </div>
      )}
      {/* Kept mounted when folded, so the training keeps moving along while you work on this part. */}
      <div className={open ? "mt-3" : "hidden"}>
        <ChapterBoard video={video} onVideo={setVideo} onError={setError} drive={drive} currentId={projectId} />
      </div>
    </AssistantCard>
  );
}
