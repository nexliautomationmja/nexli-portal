import type { CallPrep, LibraryDetail, LibraryEventView } from "@/lib/library/shared";

/**
 * Made-up library activity for the LOCAL dev server only (LIBRARY_FIXTURES=1,
 * never in production), so the Pipeline chips, the Library sheet and the
 * alert texts can be seen before the site's tables have real rows. Nothing
 * here is written to any database.
 */
export const fixturesOn = () => process.env.LIBRARY_FIXTURES === "1" && process.env.NODE_ENV !== "production";

const QUESTIONS = [
  { id: "downside", title: "What happens if results disappoint?" },
  { id: "ten-percent", title: "How is the 10% calculated?" },
  { id: "filming", title: "Do we need to film anything?" },
  { id: "ad-budget", title: "How much should we spend on Meta ads?" },
  { id: "first-month", title: "What does the first month look like?" },
  { id: "ownership", title: "Who owns the ad account and the data?" },
];

const bucket = (id: string) => [...id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % 4;
const ago = (h: number) => new Date(Date.now() - h * 3600_000).toISOString();

const SHAPES = [
  null,
  { progress: 33, answered: 2, opened: 30, last: 20, price: false },
  { progress: 67, answered: 4, opened: 50, last: 3, price: true },
  { progress: 100, answered: 6, opened: 70, last: 1, price: true },
] as const;

export function fixtureCallPrep(id: string): CallPrep {
  const s = SHAPES[bucket(id)];
  return s ? { opened: true, progress: s.progress, lastSeenAt: ago(s.last) } : { opened: false, progress: 0, lastSeenAt: null };
}

export function fixtureDetail(id: string): LibraryDetail {
  const s = SHAPES[bucket(id)];
  if (!s) return { available: true, found: false, progress: 0, answered: 0, total: 6, openQuestions: [], angle: null, firstOpenedAt: null, lastSeenAt: null, videos: [], events: [], fixture: true };
  const events: LibraryEventView[] = [{ type: "opened", label: null, topic: null, value: 0, at: ago(s.opened) }];
  const videos = [
    { label: "Why a boring ad attracts boring clients", topic: "messaging", at: ago(s.opened - 0.2) },
    ...(s.price ? [{ label: "What it costs, said plainly", topic: "price", at: ago(s.opened - 1) }] : []),
  ];
  videos.forEach((v) => events.push({ type: "video_seen", label: v.label, topic: v.topic, value: null, at: v.at }));
  QUESTIONS.slice(0, s.answered).forEach((q, i) => events.push({ type: "question_answered", label: q.title, topic: null, value: Math.round(((i + 1) / 6) * 100), at: ago(s.opened - 1.5 - i) }));
  if (s.last < s.opened - 6) events.push({ type: "opened", label: null, topic: null, value: s.progress, at: ago(s.last) });
  if (s.progress === 100) events.push({ type: "ready", label: null, topic: null, value: 100, at: ago(s.last) });
  events.sort((a, b) => b.at.localeCompare(a.at));
  return {
    available: true,
    found: true,
    progress: s.progress,
    answered: s.answered,
    total: 6,
    openQuestions: QUESTIONS.slice(s.answered),
    angle: "agency",
    firstOpenedAt: ago(s.opened),
    lastSeenAt: ago(s.last),
    videos,
    events,
    fixture: true,
  };
}
