import { NextRequest, NextResponse } from "next/server";
import { carryDecor, TITLE_MAX } from "@/lib/creative-studio/edit-text";
import { db } from "@/db";
import { creativeEdits } from "@/lib/creative-studio/tables";
import { loadProject, notFound, requireStudioAdmin } from "@/lib/creative-studio/access";
import { projectDetail } from "@/lib/creative-studio/service";
import { claudeError } from "@/lib/creative-studio/script";
import { proposeLayout } from "@/lib/creative-studio/edit";
import { isCreatorStyle, isEditStyle } from "@/lib/creative-studio/edit-styles";
import { keepToAnswers, proposeCreatorPlan, titleAskOf, withDisplay } from "@/lib/creative-studio/creator-edit";
import { withAvatarBroll } from "@/lib/creative-studio/avatar-broll";
import { clearOfCta, ctaStartOf, onscreenOf } from "@/lib/creative-studio/avatar-broll-plan";
import { captionWords, durationOf, editContext, finalCutFor, latestEdit, ownFit, reactionTrack, mediaTrack } from "@/lib/creative-studio/edit-service";
import { ownEditBasis, rememberLength } from "@/lib/creative-studio/own-cut-service";
import { sameCut as sameOwnCut } from "@/lib/creative-studio/own-cut";
import { EMPTY_OVERLAYS, type CaptionWord, type EditOverlays } from "@/remotion/types";
import { firmBrief, studioById } from "@/lib/creative-studio/studios";
import { screenChoiceOf, screenOf, screenTrackFor } from "@/lib/creative-studio/screen-service";
import { boardOnCut, settleScreen } from "@/lib/creative-studio/screen-edit";
import type { StoredScreen } from "@/lib/creative-studio/tables";
import { trainingPartOf } from "@/lib/youtube-studio/training-part";
import { logosForWords } from "@/lib/creative-studio/brand-logos";
import { trainingCreatorNote } from "@/lib/youtube-studio/shared";

// A long VSL is planned in ad-sized parts, eight at a time (a cut-off part is asked once more).
export const maxDuration = 800;

type Ctx = { params: Promise<{ projectId: string }> };

/**
 * Start (or restyle) the edit: caption words on the final cut's timeline,
 * then Claude lays out the chosen style's graphics — or, for "custom", the
 * edit the user described in their own words. Every call is a new version;
 * caption fixes carry over while the final cut stays the same.
 * POST { style, instruction?, finalCutId?, durationS? }
 *
 * The new way (cinematic / keynote / mix, Dec 4 2026): Claude plans the edit
 * beat by beat instead (creator-edit.ts) — on vertical ads, and since Dec 6
 * on 16:9 VSLs too (planned in parts when long). POST { style,
 * title: { mode: "none" | "write" | "text", text? } } — the Instagram-style
 * title: none, written by Claude, or the user's exact words.
 *
 * Your own video (the Remotion tab) can also start with no Claude at all:
 * POST { style: "custom", quick: { title, captions } } = the captions Scribe
 * hears and that exact title on for the whole video, nothing else.
 *
 * Your own video with a screen recording (Dec 7 2026), any of the above:
 * screen: { layout: "corner" | "side" | "screen", when: "all" | "writing" }
 * puts it beside you, in sync (null = none; absent = as the last edit had it).
 * captions: false = no captions in a new-way edit; graphics: "none" = no
 * cards or slides; cta: false = no closing call to action (kept to in code).
 */
export async function POST(req: NextRequest, { params }: Ctx) {
  const access = await requireStudioAdmin();
  if (!access.ok) return access.response;
  const project = await loadProject(access.ownerId, (await params).projectId);
  if (!project) return notFound();
  const body = (await req.json().catch(() => null)) as {
    style?: unknown;
    instruction?: unknown;
    finalCutId?: unknown;
    durationS?: unknown;
    keepLook?: unknown;
    quick?: unknown;
    title?: unknown;
    screen?: unknown;
    captions?: unknown;
    graphics?: unknown;
    cta?: unknown;
  } | null;
  if (!isEditStyle(body?.style)) return NextResponse.json({ error: "Pick a style or describe the edit" }, { status: 400 });
  const style = body.style;
  const quick = project.ownVideo && style === "custom" ? quickOf(body.quick) : null;
  const instruction = typeof body.instruction === "string" ? body.instruction.trim().slice(0, 4000) : "";
  if (style === "custom" && !instruction && !quick) return NextResponse.json({ error: "Describe how you want it edited" }, { status: 400 });

  const finalCut = await finalCutFor(project.id, body.finalCutId);
  if (!finalCut) return NextResponse.json({ error: "Approve the auto-cut or upload your final cut first." }, { status: 400 });
  const prev = await latestEdit(project.id);
  if (prev?.status === "rendering") return NextResponse.json({ error: "Wait for the current render to finish." }, { status: 409 });

  // Your screen recording beside you: as asked, or as the last edit on this video had it.
  const screenAsk = project.ownVideo && body.screen !== undefined ? (body.screen === null ? null : screenChoiceOf(body.screen)) : undefined;
  if (project.ownVideo && body.screen !== undefined && body.screen !== null && !screenAsk) {
    return NextResponse.json({ error: "Pick how your screen recording shows." }, { status: 400 });
  }
  const screenFor = async (sourceS: number): Promise<{ track?: StoredScreen; note: string }> => {
    if (screenAsk === null) return { note: "" };
    // As the last edit had it: on the same video, or when the same edit is put on a new one (a render copy has the same timeline).
    if (screenAsk === undefined) return { track: prev && (prev.finalCutAssetId === finalCut.id || body.keepLook === true) ? prev.props.screen : undefined, note: "" };
    const screen = await screenOf(project.id);
    if (!screen) throw new ScreenAskError("Upload your screen recording first, or pick “No screen recording”.");
    try {
      return screenTrackFor(screen, sourceS, screenAsk);
    } catch (err) {
      throw new ScreenAskError(err instanceof Error ? err.message : "Your screen recording isn't ready.");
    }
  };

  if (quick) {
    try {
      return NextResponse.json(await quickStart(project, finalCut, prev, quick, body.durationS, screenFor));
    } catch (err) {
      if (err instanceof ScreenAskError) return NextResponse.json({ error: err.message }, { status: 400 });
      console.error("[creative-studio] quick edit start failed:", err instanceof Error ? err.message : err);
      return NextResponse.json({ error: err instanceof Error ? err.message : "Making the edit failed" }, { status: 500 });
    }
  }

  try {
    // Your own video: its auto-cut (fillers out, pauses tightened, 1.2×) with the caption words and length on it.
    // It may have no talking at all (it still gets its title).
    if (project.ownVideo) await rememberLength(finalCut, body.durationS);
    const own = project.ownVideo ? await ownEditBasis(finalCut, { hear: true }) : null;
    // Your screen recording beside you (your own video only).
    let screenTrack: StoredScreen | undefined;
    let screenNote = "";
    if (own) {
      try {
        const s = await screenFor(own.sourceS);
        screenTrack = s.track;
        screenNote = s.note;
      } catch (err) {
        if (err instanceof ScreenAskError) return NextResponse.json({ error: err.message }, { status: 400 });
        throw err;
      }
    }
    const built = own ? { words: own.words, lines: [], unaligned: [] as number[] } : await captionWords(project, finalCut);
    const sameCut = prev && prev.finalCutAssetId === finalCut.id;
    // Caption fixes carry over on the same cut (and, for your own video, the same auto-cut); an edit left with no words gets the fresh ones.
    const words = sameCut && (!own || sameOwnCut(prev.props.cut, own.cut)) && prev.props.words.length > 0 ? prev.props.words : built.words;
    // Spots placed by hand (title clear of her face…) carry over to a new style on the same cut,
    // and to a new cut when asked ("put this edit on the new cut": same frame, same spots).
    // A video made from a hook test has no edit of its own yet: "keep the look" then means the original's.
    const seed = !prev && body?.keepLook === true ? project.hookOf?.look ?? null : null;
    const from = prev ? prev.props : seed ? { overlays: seed.overlays, pip: undefined, media: undefined } : null;
    const keep = from && (sameCut || body?.keepLook === true) ? from : null;
    const layout = keep ? keep.overlays.layout : undefined;
    const captionStyle = keep ? keep.overlays.captionStyle : undefined;
    const sizes = keep ? keep.overlays.sizes : undefined;
    const durationS = own ? own.durationS : await durationOf(finalCut, body.durationS, words);
    // A reaction video: the video she reacts to, in the corner (its size and captions carry over on the same cut).
    const reaction = await reactionTrack(project, built.lines, keep ? keep.pip : undefined);
    // Clips on screen: shown over their lines (how a cue shows, and a window's spot and size, carry over on the same cut).
    // A YouTube chapter: its stock B-roll shots, full screen over her voice (youtube-studio/broll.ts).
    const onscreen = project.youtubeVideoId
      ? await (await import("@/lib/youtube-studio/broll")).brollTrack(project.id, finalCut.id)
      : await mediaTrack(project, built.lines);
    if (onscreen.media && keep && keep.media) {
      const before = keep.media;
      onscreen.media.cues = onscreen.media.cues.map((c) => {
        const id = onscreen.media!.clips[c.clip]?.mediaId;
        const old = before.cues.find((o) => Math.abs(o.start - c.start) < 0.05 && before.clips[o.clip]?.mediaId === id);
        return old ? { ...c, layout: old.layout, ...(old.box ? { box: old.box } : {}), ...(old.fit ? { fit: old.fit } : {}) } : c;
      });
    }
    const unalignedNote = built.unaligned.length
      ? ` Captions for clip ${built.unaligned.join(", ")} use what Scribe heard rather than the script's spelling, so give them a read.`
      : "";
    const firm = firmBrief(await studioById(access.ownerId, project.studioId));

    // The new way: Claude plans the camera, captions and cards or slides beat by beat.
    if (isCreatorStyle(style)) {
      if (reaction.pip) return NextResponse.json({ error: "Reaction videos use the old way for now." }, { status: 400 });
      const lines = built.lines.map((l) => ({ line: l.line, start: l.start, end: l.end }));
      // The title: as asked; with no ask (the same edit on a new cut, a hook test's original), the one it had.
      const before = keep?.overlays.title;
      const titleAsk = body?.title !== undefined ? titleAskOf(body.title) : before ? ({ mode: "text", text: before.text } as const) : ({ mode: "none" } as const);
      // The captions read the way the script writes them ("You're flatlining,").
      const shown = withDisplay(words, lines.map((l) => l.line));
      // Daniela's own video: an AI avatar pops up wherever she mentions AI avatars (avatar-broll.ts).
      const avatars = await withAvatarBroll(project, shown, durationS, onscreen.media, keep?.media);
      // Brand logos in the captions (brand-logos.ts), found beside the plan; the same as before on the same cut.
      const keptLogos = keep && "logos" in keep ? keep.logos : undefined;
      const logosP = keptLogos
        ? Promise.resolve(keptLogos)
        : logosForWords(access.ownerId, shown, { vertical: project.format !== "vsl_16x9", prev: prev?.props.logos }).catch((err) => {
            console.error("[creative-studio] brand logos failed:", err instanceof Error ? err.message : err);
            return null;
          });
      // A free training's part (Dec 7 2026): Claude is told where it sits, and only the last part has the booking CTA.
      const part = await trainingPartOf(project);
      const planned = await proposeCreatorPlan(
        {
          style,
          durationS,
          words: shown,
          lines,
          direction: [project.brief?.direction ?? "", part ? trainingCreatorNote(part.index, part.count, part.title) : ""].filter(Boolean).join("\n\n"),
          firm,
          format: project.format,
          ...(avatars.media?.cues.length ? { onscreen: onscreenOf(avatars.media) } : {}),
          ...(screenTrack ? { board: boardOnCut(screenTrack, own?.cut, durationS) } : {}),
          ...(instruction ? { instruction } : {}),
        },
        titleAsk
      );
      // Your own video's answers: no graphics, or no closing call to action, whatever the plan says.
      const asked = project.ownVideo ? keepToAnswers(planned.plan, { graphics: body.graphics !== "none", cta: body.cta !== false }) : planned.plan;
      const answered = part && part.index < part.count - 1 ? keepToAnswers(asked, { graphics: true, cta: false }) : asked;
      // Your screen recording gives way to the closing call to action; nothing sits under it.
      const settled = settleScreen({ creator: answered, cut: own?.cut ?? undefined, durationS }, screenTrack);
      // The closing call to action wins over an avatar popping up under it.
      const media = clearOfCta(avatars.media, ctaStartOf(answered));
      const logos = await logosP;
      const title = planned.title
        ? {
            text: planned.title,
            start: 0,
            end: Math.round(durationS * 100) / 100,
            // The same title on the same cut keeps the colours and icons picked for it.
            ...(before && before.text === planned.title ? { ...(before.colors ? { colors: before.colors } : {}), ...(before.fx ? { fx: before.fx } : {}) } : {}),
          }
        : null;
      await db.insert(creativeEdits).values({
        projectId: project.id,
        version: (prev?.version ?? 0) + 1,
        style,
        finalCutAssetId: finalCut.id,
        props: {
          format: project.format,
          durationS,
          words: shown,
          overlays: {
            ...EMPTY_OVERLAYS,
            title,
            // Your own video can have the new way without captions (asked, or as the edit put on a new video had it).
            captions: !(project.ownVideo && (body.captions === false || (body.captions === undefined && keep?.overlays.captions === false))),
            // The title, the captions and the cards can be placed by hand in the new way (and sized).
            ...(layout?.title || layout?.captions || layout?.cards
              ? {
                  layout: {
                    ...(layout.title ? { title: layout.title } : {}),
                    ...(layout.captions ? { captions: layout.captions } : {}),
                    ...(layout.cards ? { cards: layout.cards } : {}),
                  },
                }
              : {}),
            ...(sizes?.title || sizes?.cards ? { sizes: { ...(sizes.title ? { title: sizes.title } : {}), ...(sizes.cards ? { cards: sizes.cards } : {}) } } : {}),
            ...(captionStyle?.scale ? { captionStyle: { scale: captionStyle.scale } } : {}),
          },
          creator: settled.creator ?? answered,
          ...(instruction ? { instruction } : {}),
          ...(media ? { media } : {}),
          ...(settled.screen ? { screen: settled.screen } : {}),
          ...(logos ? { logos } : {}),
          ...((sameCut && prev.props.format === project.format ? prev.props.fit : ownFit(project, finalCut)) ? { fit: "contain" as const } : {}),
          ...(own?.cut ? { cut: own.cut } : {}),
        },
        notes: `${planned.notes}${unalignedNote}${onscreen.note}${avatars.noteFor(media)}${screenNote}`.trim() || null,
        note: instruction || null,
      });
      return NextResponse.json(await projectDetail(project));
    }

    const result = await proposeLayout({
      ...editContext(project, style, durationS, words, built.lines, reaction.pip, onscreen.media),
      instruction: instruction || undefined,
      firm,
      ...(screenTrack ? { board: boardOnCut(screenTrack, own?.cut, durationS) } : {}),
    });
    const unaligned = unalignedNote;
    await db.insert(creativeEdits).values({
      projectId: project.id,
      version: (prev?.version ?? 0) + 1,
      style,
      finalCutAssetId: finalCut.id,
      props: {
        format: project.format,
        durationS,
        words,
        overlays: {
          // Hand-picked colours and icons carry over like the spots: the title, qualifier and CTA, and cards or stickers that say the same thing.
          ...(keep ? carryDecor(keep.overlays, result.overlays, false) : result.overlays),
          ...(layout ? { layout } : {}),
          ...(captionStyle ? { captionStyle } : {}),
          ...(sizes ? { sizes } : {}),
        },
        ...(instruction ? { instruction } : {}),
        ...(reaction.pip ? { pip: reaction.pip } : {}),
        ...(onscreen.media ? { media: onscreen.media } : {}),
        // Your own video: all of it when its shape isn't the frame's (or as last picked on the same video).
        ...((sameCut && prev.props.format === project.format ? prev.props.fit : ownFit(project, finalCut)) ? { fit: "contain" as const } : {}),
        ...(own?.cut ? { cut: own.cut } : {}),
        ...(screenTrack ? { screen: screenTrack } : {}),
      },
      notes: `${result.notes}${unaligned}${reaction.note}${onscreen.note}${screenNote}`.trim() || null,
      note: instruction || null,
    });
    return NextResponse.json(await projectDetail(project));
  } catch (err) {
    console.error("[creative-studio] edit start failed:", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: claudeError(err, "Building the edit failed") }, { status: 500 });
  }
}

type Project = NonNullable<Awaited<ReturnType<typeof loadProject>>>;
type Cut = NonNullable<Awaited<ReturnType<typeof finalCutFor>>>;
type Prev = Awaited<ReturnType<typeof latestEdit>>;
interface Quick {
  title: string;
  captions: boolean;
}

function quickOf(v: unknown): Quick | null {
  if (!v || typeof v !== "object") return null;
  const q = v as { title?: unknown; captions?: unknown };
  const title = typeof q.title === "string" ? q.title.replace(/\s+/g, " ").trim().slice(0, TITLE_MAX) : "";
  const captions = q.captions !== false;
  return title || captions ? { title, captions } : null;
}

/**
 * Your own video, captions and a title (Claude isn't asked): the words Scribe
 * hears, the title on for the whole video, the whole video shown when its
 * shape isn't the frame's. Spots, caption look and sizes set by hand on the
 * same video carry over, like any new start. Later typed changes go through
 * Claude as usual, with this written down as the instruction.
 */
async function quickStart(
  project: Project,
  finalCut: Cut,
  prev: Prev,
  quick: Quick,
  hint: unknown,
  screenFor: (sourceS: number) => Promise<{ track?: StoredScreen; note: string }>
) {
  const sameCut = prev && prev.finalCutAssetId === finalCut.id;
  await rememberLength(finalCut, hint);
  // The auto-cut (fillers out, pauses tightened, 1.2×) once it's ready; until then the whole video.
  const own = await ownEditBasis(finalCut, { hear: quick.captions });
  // Your screen recording beside you.
  const screen = await screenFor(own.sourceS);
  let words: CaptionWord[] = [];
  let heardNote = "";
  if (quick.captions) {
    // Caption fixes carry over on the same video and the same cut.
    if (sameCut && sameOwnCut(prev.props.cut, own.cut) && prev.props.words.length > 0) words = prev.props.words;
    else words = own.words;
    // A video with no talking still gets its title.
    if (words.length === 0) heardNote = " I didn't hear anyone talking, so there are no captions.";
  }
  const captions = quick.captions && words.length > 0;
  const durationS = own.durationS;
  // Same video in the same frame: what was set by hand carries over (another frame shape starts clean).
  const sameFrame = sameCut && prev.props.format === project.format;
  const keep = sameFrame ? prev.props.overlays : null;
  const fresh: EditOverlays = {
    ...EMPTY_OVERLAYS,
    title: quick.title ? { text: quick.title, start: 0, end: Math.round(durationS * 100) / 100 } : null,
    captions,
    zooms: [],
  };
  const overlays: EditOverlays = {
    ...(keep ? carryDecor(keep, fresh, false) : fresh),
    ...(keep?.layout ? { layout: keep.layout } : {}),
    ...(keep?.captionStyle ? { captionStyle: keep.captionStyle } : {}),
    ...(keep?.sizes ? { sizes: keep.sizes } : {}),
  };
  const instruction = `${quick.captions ? "Captions on" : "No captions"}${quick.title ? `, and the title “${quick.title}” on for the whole video` : ", and no title"}. Nothing else.`;
  // All of the video when its shape isn't the frame's; on the same video, as last picked (“Fill the frame”).
  const fit = sameFrame ? prev.props.fit : ownFit(project, finalCut);
  await db.insert(creativeEdits).values({
    projectId: project.id,
    version: (prev?.version ?? 0) + 1,
    style: "custom",
    finalCutAssetId: finalCut.id,
    props: {
      format: project.format,
      durationS,
      words,
      overlays,
      instruction,
      ...(fit ? { fit } : {}),
      ...(own.cut ? { cut: own.cut } : {}),
      ...(screen.track ? { screen: screen.track } : {}),
    },
    notes:
      `${captions ? "Captions are what Scribe heard, so give them a read before you render (tap a line under Captions to fix a word)." : ""}${heardNote}${
        fit ? " Your video isn't the frame's shape, so all of it shows with black bars. Tap “Fill the frame” to crop it instead." : ""
      }${screen.note}`.trim() || null,
    note: [quick.title ? `Title “${quick.title}”` : "", quick.captions ? "captions" : "no captions"].filter(Boolean).join(" · "),
  });
  return projectDetail(project);
}

/** Your screen recording isn't ready for what was asked (a 400 with what to do). */
class ScreenAskError extends Error {}
