/**
 * Props for the Nexli edit compositions. Shared by the portal (live preview
 * with @remotion/player, building props on the server) and Remotion Lambda
 * (rendering). Relative imports only in src/remotion — the Remotion bundler
 * doesn't know the "@/" alias.
 *
 * All times are seconds on the final cut's timeline.
 */
/**
 * The old way's four rulebook styles and "your way", plus the new way's
 * creator styles (creator/plan.ts): cinematic, keynote and mix.
 */
export type EditStyle = "solo" | "pov" | "vsl" | "ladder" | "custom" | "cinematic" | "keynote" | "mix" | "comparison";
export type EditFormat = "ad_9x16" | "vsl_16x9";

export interface CaptionWord {
  /** ALL CAPS, trailing punctuation stripped, money/compounds merged (see words.ts). */
  word: string;
  start: number;
  end: number;
  /**
   * The new way's captions: the word as the script writes it, with its
   * punctuation ("You're", "flatlining,"). Absence = derived from `word`
   * (every old-way edit ignores it).
   */
  display?: string;
}

/**
 * Hand-picked colours for one text box, as #RRGGBB: the box (card) and its
 * words. Absence of a field = the rulebook's colour, so untouched edits
 * render exactly as before.
 */
export interface BoxColors {
  bg?: string;
  text?: string;
}

/** Animated icons a text box can carry (drawn as SVG, so preview and render match). */
export const ICON_KINDS = ["stars", "sparkles", "dollars", "coins", "hearts", "lightning", "checks", "fire"] as const;
export type IconKind = (typeof ICON_KINDS)[number];

/**
 * around = they pop out of the card and twinkle around its edges;
 * rain = they fall over the whole video. Either way only while the card shows.
 */
export const ICON_MOTIONS = ["around", "rain"] as const;
export type IconMotion = (typeof ICON_MOTIONS)[number];

export interface IconFx {
  icon: IconKind;
  motion: IconMotion;
}

export interface TimedText {
  text: string;
  start: number;
  end: number;
  /** Hand-picked colours (title, qualifier, CTA, stickers, cards). Absence = the rulebook's. */
  colors?: BoxColors;
  /** Animated icons with this text box. Absence = none (every edit before them). */
  fx?: IconFx;
}

export interface LadderRung {
  position: "LEFT" | "CENTER" | "RIGHT";
  /** Price / outcome pill, e.g. "$250K". */
  pill: string;
  /** Client-type tag, e.g. "SHOEBOX CLIENTS". */
  tag: string;
  start: number;
  end: number;
  /** Optional horizontal nudge in px (absence = the default slot). */
  nudgeX?: number;
  /** Placed by hand (✥ Move things): where the pill's / tag's centre sits. Absence = over the person, as before. */
  pillAt?: Anchor;
  tagAt?: Anchor;
  /** Hand-picked colours for the pill and the tag. Absence = the rulebook's. */
  pillColors?: BoxColors;
  tagColors?: BoxColors;
}

export interface VslCard extends TimedText {
  kind: "point" | "stat" | "qualifier" | "cta";
  /** Optional second line (never a repeat of the caption). */
  sub?: string | null;
}

/** Custom style: a punch-in on the plate (scale eases in, holds, eases out). */
export interface Zoom {
  start: number;
  end: number;
  /** 1.05–1.3 */
  scale: number;
}

/** A spot on the frame as fractions of width and height — where the element's centre sits. */
export interface Anchor {
  x: number;
  y: number;
}

/** What can be moved by tapping on the preview (ladder pills and tags are placed one by one: LadderRung.pillAt / tagAt). */
export type MovableSlot = "title" | "qualifier" | "cta" | "captions" | "stickers" | "cards" | "pip";

export type EditLayout = Partial<Record<MovableSlot, Anchor>>;

/** Text overlays whose size can be set by hand (the whole box scales, like Instagram's text size). */
export type SizeSlot = "title" | "qualifier" | "cta" | "stickers" | "cards";

/** Bounds for a hand-set text size (1 = the rulebook size). */
export const SIZE_MIN = 0.5;
export const SIZE_MAX = 1.6;

/** How the captions look. Absence of a field = the rulebook's captions. */
export interface CaptionStyle {
  /** Words per caption line (rulebook: 3). */
  perLine?: 1 | 2 | 3 | 4;
  /** Size multiplier on the rig's caption size. */
  scale?: number;
  /** caps = ALL CAPS (rulebook), title = Title Case, lower = lowercase; acronyms and figures stay as they are. */
  case?: "caps" | "title" | "lower";
  /** The active word's colour (rulebook: the brand gradient). none = no karaoke highlight. */
  highlight?: "gradient" | "green" | "yellow" | "none";
  /** A dark box behind the words instead of the scrim. */
  box?: boolean;
  font?: "outfit" | "jakarta";
}

export interface EditOverlays {
  /** Solo + ladder: the one title banner (a distillation, never a quote of the caption). */
  title: TimedText | null;
  /** Ladder (and VSL early): the red qualifier band. */
  qualifier: TimedText | null;
  /** Ladder: the CTA in the bottom chrome slot, sequenced after the qualifier. */
  cta: TimedText | null;
  /** Ladder: one rung per person. */
  rungs: LadderRung[];
  /** POV: Instagram-style white stickers. */
  stickers: TimedText[];
  /** VSL: left-column cards, one slot, sequenced. */
  cards: VslCard[];
  /** Custom only — absence means the style's default (captions on, except POV). */
  captions?: boolean;
  /** Custom only — absence means no zooms. */
  zooms?: Zoom[];
  /** Hand-placed positions. Absence of a slot = the rig's measured default geometry. */
  layout?: EditLayout;
  /** Hand-set caption look. Absence = the rulebook's captions. */
  captionStyle?: CaptionStyle;
  /** Hand-set text sizes per element (1 = rulebook). Absence of a slot = the rulebook size. */
  sizes?: Partial<Record<SizeSlot, number>>;
}

/** A reaction video: one part of the video in the corner that plays, placed on the cut. */
export interface PipWindow {
  /** When it plays, on the cut's timeline. */
  start: number;
  end: number;
  /** The part of the video (seconds on its own timeline): it plays from `from` and holds on `to` if the window runs longer. */
  from: number;
  to: number;
}

export type PipSize = "s" | "m" | "l";

/**
 * A reaction video: the video the presenter reacts to, in the top-right
 * corner. It plays with its own sound inside its windows (her track goes
 * quiet, her captions pause and its own words are captioned) and is paused
 * on a frame everywhere else. Absence = no corner video (every other edit).
 */
export interface PipTrack {
  /** The light copy of the video (signed when the edit is previewed or rendered). */
  src: string;
  /** Width ÷ height. */
  aspect: number;
  /** In order, never overlapping. */
  windows: PipWindow[];
  /** Absence = m. */
  size?: PipSize;
  /** Caption its own words while it plays. Absence = on. */
  captions?: boolean;
  /** Its words on the cut's timeline (inside the windows only). */
  words?: CaptionWord[];
}

/** How an uploaded clip shows while the presenter talks ("window" = a 9:16 frame over the presenter). */
export type MediaLayout = "window" | "full" | "split" | "corner";

/** Where a "window" cue's 9:16 frame sits: its centre (fractions of the frame) and its height (fraction of the frame's height). */
export interface MediaBox {
  x: number;
  y: number;
  h: number;
}

/** One clip on screen, placed on the cut: it plays from `from` and holds its last frame if the line runs past `to`. */
export interface MediaCue {
  /** Index into MediaTrack.clips. */
  clip: number;
  /** When it shows, on the cut's timeline. */
  start: number;
  end: number;
  /** The part shown (seconds on the clip's own timeline). */
  from: number;
  to: number;
  layout: MediaLayout;
  /** "window" only: where the frame sits and how big (absence = the default spot). */
  box?: MediaBox;
  /** "window" only: "fill" crops the clip to fill the 9:16 frame (default); "fit" shows the whole clip inside it. */
  fit?: "fill" | "fit";
}

/**
 * Clips shown on screen while the presenter talks (full screen, split, or
 * the presenter in a corner bubble). Muted: the presenter is heard
 * throughout. Absence = no clips (every other edit).
 */
export interface MediaTrack {
  /** Light copies of the clips (signed when previewed or rendered), with width ÷ height. */
  clips: { src: string; aspect: number }[];
  /** In order, never overlapping. */
  cues: MediaCue[];
}

// A type alias (not an interface) so it satisfies Remotion's Record<string, unknown> props constraint.
export type EditProps = {
  style: EditStyle;
  format: EditFormat;
  videoUrl: string;
  durationS: number;
  words: CaptionWord[];
  overlays: EditOverlays;
  /** A reaction video's corner video. Absence = every rig renders exactly as before. */
  pip?: PipTrack;
  /** Clips on screen. Absence = every rig renders exactly as before. */
  media?: MediaTrack;
  /**
   * Your own video (the Remotion tab), auto-cut: only these parts of the
   * upload, back to back at this speed (cut.ts). Custom rig only. Absence =
   * the whole video as it is, exactly as before.
   */
  cut?: import("./cut").PlateCut;
  /**
   * Your own video (the Remotion tab) whose shape isn't the frame's: "contain"
   * shows all of it, with black bars, instead of cropping it to fill the frame.
   * Custom rig only. Absence = fill the frame, exactly as before.
   */
  fit?: "contain";
  /**
   * The feed version (stage.tsx): the same vertical edit as a 1080×1350 (4:5)
   * video for Meta's feed. Absence = the edit's own frame, exactly as before.
   */
  feed?: boolean;
  /**
   * The new way (creator/plan.ts): Claude's beat-by-beat plan for the
   * cinematic or keynote style. Only those two rigs read it; absence = every
   * other rig, exactly as before.
   */
  creator?: import("./creator/plan").CreatorPlan;
  /**
   * Your own video with your screen recording beside you (screen.ts): it
   * plays in sync while its spans are on, and you move into a corner or a
   * column. Custom and new-way rigs. Absence = exactly as before.
   */
  screen?: import("./screen").ScreenTrack;
  /**
   * Brand logos that pop up in the new way's captions where the brand is
   * said (logos.ts). Absence = exactly as before.
   */
  logos?: import("./logos").BrandLogo[];
};

export const FPS = 60;

/** The feed version's frame (stage.tsx): 4:5, the middle of the 9:16. */
export const FEED_WIDTH = 1080;
export const FEED_HEIGHT = 1350;

export const EMPTY_OVERLAYS: EditOverlays = {
  title: null,
  qualifier: null,
  cta: null,
  rungs: [],
  stickers: [],
  cards: [],
};

export const COMPOSITION_ID: Record<EditStyle, string> = {
  solo: "NexliSolo",
  pov: "NexliPov",
  vsl: "NexliVsl",
  ladder: "NexliLadder",
  custom: "NexliCustom",
  cinematic: "NexliCinematic",
  keynote: "NexliKeynote",
  mix: "NexliMix",
  comparison: "NexliComparison",
};
