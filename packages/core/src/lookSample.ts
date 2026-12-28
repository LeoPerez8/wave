import { mix } from "./colour.ts";
import type { GlassSettings } from "./glassSettings.ts";
import type { PageGradientMode } from "./pageGradient.ts";
import { contrastRatio } from "./palette.ts";
import type { ThemeColors } from "./theme.ts";

/**
 * The fixed sample cover every Look's card draws (#2376): the same picture on every card, never
 * the song playing, so the cards compare only their Looks. A diagonal of [stops], a [sun] glow
 * and a dark [hill] at its foot.
 */
export const LOOK_SAMPLE_COVER = {
  stops: ["#392139", "#e1778e", "#483246"],
  sun: "#f2b8a2",
  hill: "#241b29",
} as const;

/** What a Look's sample song is drawn in, each colour solid (`#rrggbb`) unless noted. */
export interface LookSample {
  /** The card's ground: the Look's background. */
  readonly ground: string;
  /** Colour at the Top over the ground's upper part, or null when it is off. */
  readonly top: string | null;
  /** Left and right colours behind the sample cover, fading out above the title. */
  readonly playerCorners: readonly [string, string] | null;
  /** The sample title's ink, 4.5:1 on the ground. */
  readonly title: string;
  /** The star, from the Look's secondary (highlight), 3:1 on the ground. */
  readonly star: string;
  /** The controls' pill: the surface at the Look's glass tint over the ground (also the progress track). */
  readonly panel: string;
  /** The controls and the progress, from the Look's primary (accent), 3:1 on the pill. */
  readonly controls: string;
  /** The pill's rim hairline opacity in the title's ink, 0 while Rim is off. */
  readonly rim: number;
}

/** WCAG AA: 4.5:1 for text, 3:1 for marks (1.4.11). */
const TEXT = 4.5;
const MARK = 3;

/** How far each step pushes a colour that falls short toward black or white. */
const STEP = 0.05;

/**
 * [ink] as it is when it reaches [minimum] against [ground]; else moved step by step toward
 * whichever of white or black stands further off the ground, so the Look's colour stays
 * recognisable while it reads.
 */
const legible = (ink: string, ground: string, minimum: number): string => {
  if (contrastRatio(ink, ground) >= minimum) return ink;
  const pole =
    contrastRatio("#ffffff", ground) >= contrastRatio("#000000", ground) ? "#ffffff" : "#000000";
  for (let amount = STEP; amount < 1; amount += STEP) {
    const moved = mix(ink, pole, amount);
    if (contrastRatio(moved, ground) >= minimum) return moved;
  }
  return pole;
};

/**
 * How a Look's card draws the fixed sample song (#2376, spec › Looks › The mini screen): its
 * ground with Colour at the Top, the title in its ink, the star in its secondary, and the controls
 * and progress in its primary on a pill of its surface at its glass tint (no live glass in a
 * list). A colour that falls short of its contrast is pushed toward black or white until it reads.
 */
export const lookSample = ({
  colours,
  gradient,
  nowPlayingColours,
  topColour,
  glass,
}: {
  colours: ThemeColors;
  /** The Look's Colour at the Top of Pages. */
  gradient: PageGradientMode;
  nowPlayingColours: boolean;
  /** Its custom colour for the top, if the theme has one in this scheme. */
  topColour: string | null;
  glass: GlassSettings;
}): LookSample => {
  const ground = colours.background;
  const panel = mix(ground, colours.surface, Math.min(100, Math.max(0, glass.tint)) / 100);
  return {
    ground,
    playerCorners: nowPlayingColours ? [LOOK_SAMPLE_COVER.stops[1], LOOK_SAMPLE_COVER.sun] : null,
    // Cover colours come from the song playing: drawn as the highlight.
    top:
      gradient === "off"
        ? null
        : gradient === "cover"
          ? colours.highlight
          : (topColour ?? colours.accent),
    title: legible(colours.foreground, ground, TEXT),
    star: legible(colours.highlight, ground, MARK),
    panel,
    controls: legible(colours.accent, panel, MARK),
    rim: Math.min(1, Math.max(0, glass.rim) / 200) * 0.6,
  };
};
