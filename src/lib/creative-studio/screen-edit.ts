import type { EditPropsStored, StoredScreen } from "@/lib/creative-studio/tables";
import type { CreatorPlan } from "@/remotion/creator/plan";
import { cutToSrc, type PlateCut } from "@/remotion/cut";
import { screenSpansOnCut, type ScreenLayout } from "@/remotion/screen";
import { planClearOfBoard, trimSpansAt } from "@/lib/creative-studio/screen-sync";
import { ctaStartOf } from "@/lib/creative-studio/avatar-broll-plan";

/**
 * Your screen recording in an edit (screen-service.ts makes the track): where
 * it is on the edit's cut, for the planners to keep graphics clear of, and
 * settling it into a new-way plan.
 */

/** The screen's spans on the edit's cut (seconds of the cut), with how each shows. */
export function boardOnCut(screen: StoredScreen | undefined, cut: PlateCut | undefined | null, durationS: number): { start: number; end: number; layout: ScreenLayout }[] {
  if (!screen) return [];
  return screenSpansOnCut(screen.spans, cut ?? undefined, durationS).map((s) => ({
    start: Math.round(s.start * 100) / 100,
    end: Math.round(s.end * 100) / 100,
    layout: s.layout,
  }));
}

/**
 * A screen track settled into an edit. In a new-way edit the closing call to
 * action wins (the screen gives way to you there), and cards and slides that
 * would sit under the screen come off; the camera doesn't whip in there.
 */
export function settleScreen(
  props: Pick<EditPropsStored, "creator" | "cut" | "durationS">,
  screen: StoredScreen | undefined
): { screen?: StoredScreen; creator?: CreatorPlan; removed: number } {
  if (!screen || !props.creator) return { screen, creator: props.creator, removed: 0 };
  const cta = ctaStartOf(props.creator);
  const ctaOnCamera = cta === null ? null : props.cut ? cutToSrc(cta, props.cut) : cta;
  const trimmed: StoredScreen = { ...screen, spans: trimSpansAt(screen.spans, ctaOnCamera) };
  const cleared = planClearOfBoard(props.creator, boardOnCut(trimmed, props.cut, props.durationS));
  return { screen: trimmed, creator: cleared.plan, removed: cleared.removed };
}
