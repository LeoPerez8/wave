/**
 * The Now Playing background: a gradient taken from the artwork's palette,
 * toned so the app's own text and controls stay readable on it.
 */

type Rgb = readonly [number, number, number];

const parseHex = (hex: string): Rgb => {
  const value = Number.parseInt(hex.slice(1, 7), 16);
  return [(value >> 16) & 0xff, (value >> 8) & 0xff, value & 0xff];
};

const linear = (channel: number): number => {
  const c = channel / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};

const luminance = (hex: string): number => {
  const [r, g, b] = parseHex(hex);
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
};

/** An artwork palette (Android Palette swatches) as `#rrggbb`; any may be missing. */
export interface ArtworkPalette {
  readonly dominant?: string | undefined;
  readonly vibrant?: string | undefined;
  readonly darkVibrant?: string | undefined;
  readonly lightVibrant?: string | undefined;
  readonly muted?: string | undefined;
  readonly darkMuted?: string | undefined;
  readonly lightMuted?: string | undefined;
}

/** The screen's ground and the colours set on the gradient, all `#rrggbb`. */
export interface GradientTheme {
  readonly scheme: "light" | "dark";
  readonly ground: string;
  /** Text and control colours that must stay readable on both stops. */
  readonly ink: readonly string[];
  /**
   * The theme's primary colour (links, buttons), when set apart from [ink]: a
   * ground's fade says how much contrast it keeps (`GroundFade.primaryContrast`).
   */
  readonly primary?: string | undefined;
}

export interface Gradient {
  readonly top: string;
  readonly bottom: string;
}

type Swatch = keyof ArtworkPalette;

const HEX = /^#[0-9a-f]{6}$/i;

/** Which swatches each stop prefers, best first, per theme. */
const PREFERENCE: Record<GradientTheme["scheme"], { top: Swatch[]; bottom: Swatch[] }> = {
  dark: {
    top: ["darkVibrant", "vibrant", "dominant", "muted", "darkMuted"],
    bottom: ["darkMuted", "muted", "dominant", "darkVibrant"],
  },
  light: {
    top: ["lightVibrant", "lightMuted", "vibrant", "dominant", "muted"],
    bottom: ["lightMuted", "muted", "dominant", "lightVibrant"],
  },
};

const pick = (
  palette: ArtworkPalette,
  order: readonly Swatch[],
  except?: string,
): string | undefined =>
  order
    .map((swatch) => palette[swatch])
    .find(
      (colour): colour is string =>
        typeof colour === "string" &&
        HEX.test(colour) &&
        colour.toLowerCase() !== except?.toLowerCase(),
    );

/** Text needs 4.5:1 (WCAG AA); controls get the same so the teal never fades out. */
const MIN_CONTRAST = 4.5;

/** How finely a swatch is toned toward the ground, as a fraction of the way. */
const TONE_STEPS = 20;

const toHex = (rgb: Rgb): string =>
  `#${rgb.map((c) => Math.round(c).toString(16).padStart(2, "0")).join("")}`;

const mix = (from: string, to: string, amount: number): string => {
  const [r1, g1, b1] = parseHex(from);
  const [r2, g2, b2] = parseHex(to);
  return toHex([r1 + (r2 - r1) * amount, g1 + (g2 - g1) * amount, b1 + (b2 - b1) * amount]);
};

/** The swatch moved the least way toward the ground that keeps every ink readable on it. */
const tone = (colour: string, theme: GradientTheme): string => {
  for (let step = 0; step < TONE_STEPS; step++) {
    const toned = mix(colour, theme.ground, step / TONE_STEPS);
    if (theme.ink.every((ink) => contrastRatio(ink, toned) >= MIN_CONTRAST)) return toned;
  }
  return theme.ground;
};

/** The two-stop background for the current artwork (the plain ground without a palette). */
export const paletteGradient = (palette: ArtworkPalette | null, theme: GradientTheme): Gradient => {
  const order = PREFERENCE[theme.scheme];
  const top = palette === null ? undefined : pick(palette, order.top);
  // A palette of one colour fades from it into the ground rather than lying flat.
  const bottom = palette === null ? undefined : pick(palette, order.bottom, top);
  return {
    top: top === undefined ? theme.ground : tone(top, theme),
    bottom: bottom === undefined ? theme.ground : tone(bottom, theme),
  };
};

/** WCAG contrast ratio between two `#rrggbb` colours, from 1 to 21. */
export const contrastRatio = (a: string, b: string): number => {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
};

/**
 * One colour of a ground gradient, at a fraction of its height: 0 is the top,
 * 1 the foot.
 */
export interface GroundStop {
  readonly color: string;
  readonly at: number;
}

/** A top-to-bottom ground gradient: its stops in order, from 0 to 1. */
export type GroundGradient = readonly GroundStop[];

/** An amount for each scheme, from 0 to 1. */
export interface SchemeAmount {
  readonly dark: number;
  readonly light: number;
}

/**
 * How a ground fades from the artwork's colour into the theme's ground.
 * Now Playing's is `NOW_PLAYING_FADE`; a shorter, subtler fade is the same
 * shape with other numbers.
 */
export interface GroundFade {
  /** How far the main colour is toned toward black in dark mode, white in light. */
  readonly tone: SchemeAmount;
  /** How far the toned main colour is then mixed toward the ground: 0 keeps it. */
  readonly soft: SchemeAmount;
  /** Where the fade starts: the main colour lies flat above it. */
  readonly hold: number;
  /** Where the fade reaches the ground, which lies flat below it. */
  readonly reach: number;
  /**
   * The artwork's second colour, passed through on the way down: toned like
   * the main one and blended in at most at [strength], halfway down the fade.
   * Null fades the main colour straight into the ground.
   */
  readonly second: { readonly tone: SchemeAmount; readonly strength: number } | null;
  /**
   * From here down every ink keeps 4.5:1 on the ground: where text sits.
   * Colour above it is toned only as much as needed, the top not at all.
   * 0 guards the whole height, 1 none of it.
   */
  readonly legibleFrom: number;
  /**
   * The contrast the theme's primary colour keeps from [legibleFrom] down,
   * where the inks keep 4.5:1.
   */
  readonly primaryContrast: number;
  /** How many eased steps the fade takes: enough that no band shows. */
  readonly steps: number;
}

/**
 * Now Playing's ground: the main colour lightly toned behind the cover,
 * through the second colour around the title, into the theme's ground three
 * quarters down, where the progress bar and controls sit.
 */
export const NOW_PLAYING_FADE: GroundFade = {
  tone: { dark: 0.15, light: 0.1 },
  soft: { dark: 0, light: 0 },
  hold: 0.02,
  reach: 0.75,
  second: { tone: { dark: 0.2, light: 0.15 }, strength: 0.35 },
  // The title's top on the shortest phones, with room to spare.
  legibleFrom: 0.45,
  primaryContrast: MIN_CONTRAST,
  steps: 12,
};

/**
 * The page-top gradient's look ("Curto bem sutil"), fading into the theme's
 * ground 42% of the screen down with no second colour. In dark mode the main
 * colour is toned a little, then taken 60% of the way into the ground. In light
 * mode it is toned 70% toward white and kept: the inks leave little room above
 * Fog, and mixing toward Fog's grey-blue greyed most covers out, where a pale
 * tint of their own colour still shows. Text sits all over a page, so the whole
 * height keeps the inks at 4.5:1 and the primary colour at 3:1, WCAG's floor for
 * large text and controls: a mid-tone primary colour has little room above
 * 4.5:1 on a light ground, and holding it there toned every tint into the ground.
 */
export const PAGE_TOP_FADE: GroundFade = {
  tone: { dark: 0.2, light: 0.7 },
  soft: { dark: 0.6, light: 0 },
  hold: 0,
  reach: 0.42,
  second: null,
  legibleFrom: 0,
  primaryContrast: 3,
  steps: 12,
};

/** Which swatch is the main colour, best first: the most vivid one there is. */
const MAIN: readonly Swatch[] = [
  "vibrant",
  "dominant",
  "darkVibrant",
  "lightVibrant",
  "muted",
  "darkMuted",
  "lightMuted",
];

/** Which swatch is the second colour, best first, per scheme. */
const SECOND: Record<GradientTheme["scheme"], readonly Swatch[]> = {
  dark: ["darkVibrant", "darkMuted", "muted", "dominant", "lightVibrant", "lightMuted", "vibrant"],
  light: ["lightVibrant", "lightMuted", "muted", "dominant", "darkVibrant", "darkMuted", "vibrant"],
};

const smoothstep = (t: number): number => t * t * (3 - 2 * t);

const toward = (colour: string, scheme: GradientTheme["scheme"], amount: SchemeAmount): string =>
  mix(colour, scheme === "dark" ? "#000000" : "#ffffff", amount[scheme]);

/** The colour [gradient] draws at [at], between the stops either side of it. */
const colourAt = (gradient: GroundGradient, at: number): string => {
  const after = gradient.findIndex((stop) => stop.at >= at);
  if (after === -1) return gradient[gradient.length - 1]!.color;
  if (after === 0) return gradient[0]!.color;
  const before = gradient[after - 1]!;
  const next = gradient[after]!;
  const span = next.at - before.at;
  return span === 0 ? next.color : mix(before.color, next.color, (at - before.at) / span);
};

/** The contrast each of [theme]'s colours keeps on [fade]: 4.5:1 for the inks, the fade's own for the primary colour. */
const contrastNeeds = (
  theme: GradientTheme,
  fade: GroundFade,
): readonly { readonly colour: string; readonly ratio: number }[] => [
  ...theme.ink.map((colour) => ({ colour, ratio: MIN_CONTRAST })),
  ...(theme.primary === undefined ? [] : [{ colour: theme.primary, ratio: fade.primaryContrast }]),
];

/** Every colour keeps its contrast need on [gradient] from [from] down. */
const legibleBelow = (
  gradient: GroundGradient,
  needs: readonly { readonly colour: string; readonly ratio: number }[],
  from: number,
): boolean =>
  [colourAt(gradient, from), ...gradient.filter((s) => s.at >= from).map((s) => s.color)].every(
    (stop) => needs.every(({ colour, ratio }) => contrastRatio(colour, stop) >= ratio),
  );

/**
 * The ground's stops for the current artwork: its main colour at the top,
 * eased (smoothstep) into the theme's ground, through its second colour on the
 * way when [fade] has one. Where text sits (`legibleFrom` down) the colours are
 * moved toward the ground the least way that keeps every ink at 4.5:1, easing
 * in from the top so no edge shows. One colour fades into the ground; no
 * palette gives the plain ground, at the same stops.
 */
export const groundGradient = (
  palette: ArtworkPalette | null,
  theme: GradientTheme,
  fade: GroundFade,
): GroundGradient => {
  const main = palette === null ? undefined : pick(palette, MAIN);
  const second =
    palette === null || main === undefined || fade.second === null
      ? undefined
      : pick(palette, SECOND[theme.scheme], main);
  const top =
    main === undefined
      ? theme.ground
      : mix(toward(main, theme.scheme, fade.tone), theme.ground, fade.soft[theme.scheme]);
  const middle =
    second === undefined || fade.second === null
      ? undefined
      : { colour: toward(second, theme.scheme, fade.second.tone), strength: fade.second.strength };

  const raw: GroundStop[] = fade.hold > 0 ? [{ color: top, at: 0 }] : [];
  for (let step = 0; step <= fade.steps; step++) {
    const t = step / fade.steps;
    const eased = mix(top, theme.ground, smoothstep(t));
    const color =
      middle === undefined || t === 0 || t === 1
        ? eased
        : mix(eased, middle.colour, middle.strength * Math.sin(Math.PI * t));
    raw.push({ color, at: fade.hold + (fade.reach - fade.hold) * t });
  }
  if (fade.reach < 1) raw.push({ color: theme.ground, at: 1 });

  if (main === undefined || fade.legibleFrom >= 1) return raw;
  // How much of the toning each stop takes: none at the top, all of it where text sits.
  const weight = (at: number): number =>
    fade.legibleFrom <= 0 || at >= fade.legibleFrom ? 1 : smoothstep(at / fade.legibleFrom);
  const needs = contrastNeeds(theme, fade);
  for (let step = 0; step <= TONE_STEPS; step++) {
    const amount = step / TONE_STEPS;
    const toned = raw.map((stop) => ({
      color: mix(stop.color, theme.ground, amount * weight(stop.at)),
      at: stop.at,
    }));
    if (legibleBelow(toned, needs, fade.legibleFrom)) return toned;
  }
  return raw.map((stop) => ({
    color: weight(stop.at) === 1 ? theme.ground : stop.color,
    at: stop.at,
  }));
};

/**
 * The ink for Now Playing's top buttons (the Close chevron, More, edit mode's
 * Done) over [tops], the ground's colours where they sit: one when settled,
 * the colour fading out and the one fading in during a crossfade. That
 * stretch shows the artwork's colour as it is, so the primary colour can fade
 * into it; the buttons take the theme's text ink, or the other of [inks] (the
 * ground's colour, the opposite lightness) when that reads better on the
 * least readable of [tops]: the dark ink on a light cover in dark mode, the
 * light one on a dark cover in light mode.
 */
export const topButtonInk = (
  tops: readonly string[],
  inks: readonly [text: string, other: string],
): string => {
  const [text, other] = inks;
  if (tops.length === 0 || ![...tops, text, other].every((colour) => HEX.test(colour))) {
    return text;
  }
  const worst = (ink: string) => Math.min(...tops.map((top) => contrastRatio(ink, top)));
  return worst(other) > worst(text) ? other : text;
};

/**
 * A soft patch of colour in one of the ground's corners: an ellipse centred at
 * ([x], [y]) with radii [radiusX] and [radiusY], all as fractions of the
 * ground's width (x) and height (y). [color] (`#rrggbb`) lies over the ground
 * at each [opacity] stop's alpha, from the centre (0) to the ellipse's edge (1),
 * and not at all past the last stop.
 */
export interface GroundCorner {
  readonly color: string;
  readonly x: number;
  readonly y: number;
  readonly radiusX: number;
  readonly radiusY: number;
  readonly opacity: readonly { readonly at: number; readonly alpha: number }[];
}

/**
 * A ground as drawn: a top-to-bottom gradient and, over it in order, any
 * corners (Now Playing's open view has two; every other ground none).
 */
export interface Ground {
  readonly stops: GroundGradient;
  readonly corners: readonly GroundCorner[];
}

/** A ground of [stops] alone, with no corners. */
export const plainGround = (stops: GroundGradient): Ground => ({ stops, corners: [] });

/** How far out from its centre [corner] is at ([x], [y]): 0 at the centre, 1 on its edge. */
const cornerDistance = (corner: GroundCorner, x: number, y: number): number =>
  Math.hypot((x - corner.x) / corner.radiusX, (y - corner.y) / corner.radiusY);

/** [corner]'s alpha [distance] out from its centre, between the stops either side. */
const cornerAlpha = (corner: GroundCorner, distance: number): number => {
  const { opacity } = corner;
  const after = opacity.findIndex((stop) => stop.at >= distance);
  if (after === -1) return opacity.length === 0 ? 0 : opacity[opacity.length - 1]!.alpha;
  if (after === 0) return opacity[0]!.alpha;
  const before = opacity[after - 1]!;
  const next = opacity[after]!;
  const span = next.at - before.at;
  return span === 0
    ? next.alpha
    : before.alpha + ((next.alpha - before.alpha) * (distance - before.at)) / span;
};

/**
 * The colour [ground] draws at ([x], [y]), as fractions of its width and
 * height: its gradient there with each corner laid over it in order.
 */
export const groundColourAt = (ground: Ground, x: number, y: number): string =>
  ground.corners.reduce(
    (colour, corner) =>
      mix(colour, corner.color, cornerAlpha(corner, cornerDistance(corner, x, y))),
    colourAt(ground.stops, y),
  );

/** Where the top buttons sit, across the top of the ground: the Close chevron at the left, More or Done at the right. */
const TOP_ROW: readonly (readonly [x: number, y: number])[] = [0, 0.1, 0.5, 0.9, 1].flatMap((x) =>
  [0, 0.08].map((y) => [x, y] as const),
);

/**
 * The colours under Now Playing's top buttons on [ground] (`topButtonInk`'s
 * tops): along the top row, over each corner too.
 */
export const groundTops = (ground: Ground): string[] =>
  ground.corners.length === 0
    ? ground.stops.length === 0
      ? []
      : [ground.stops[0]!.color]
    : TOP_ROW.map(([x, y]) => groundColourAt(ground, x, y));

/**
 * The corners of Now Playing's open view, from the approved mock: the main
 * colour's ellipse centred near the top-left, the second's near the top-right,
 * each easing out about two thirds of the way down, before the controls.
 */
const CORNER_SHAPES = [
  { x: 0.03, y: 0.19, radiusX: 0.9, radiusY: 0.56 },
  { x: 0.98, y: 0.22, radiusX: 0.95, radiusY: 0.54 },
] as const;

/** How far out a corner's colour reaches, as a fraction of its radii. */
const CORNER_REACH = 0.8;

/** How a corner fades from its centre out (eased, by tenths): strong behind the cover, gone by [CORNER_REACH]. */
const CORNER_OPACITY = Array.from({ length: 9 }, (_, i) => {
  const at = (i / 8) * CORNER_REACH;
  return { at, alpha: 1 - smoothstep(at / CORNER_REACH) };
});

/**
 * The ground under the corners: the main colour, toned and taken most of the
 * way into the theme's ground, fading into it where the controls sit.
 */
const CORNER_BASE: GroundFade = {
  ...NOW_PLAYING_FADE,
  soft: { dark: 0.65, light: 0.6 },
  second: null,
};

/**
 * The contrast a corner's colour, toned, needs on the theme's ground to show as a colour of its
 * own. Android's dark swatches can sit almost on black: a cover's shadows (the dark vibrant
 * #401818 of System Of A Down's Toxicity, toned to #331313, 1.24:1) would leave the top-right
 * corner black. Light mode's pale swatches are its design (the mock's #8fd0cf, 1.32:1 on Fog).
 */
const CORNER_SEEN: SchemeAmount = { dark: 1.5, light: 1.2 };

/**
 * The second corner's colour: the first swatch in [theme]'s order, other than [main], that shows
 * on the ground once toned (`CORNER_SEEN`); when none does, the first as before.
 */
const cornerSecond = (
  palette: ArtworkPalette,
  theme: GradientTheme,
  main: string,
  tone: SchemeAmount,
): string | undefined => {
  const order = SECOND[theme.scheme];
  const seen = order.find((swatch) => {
    const colour = pick(palette, [swatch], main);
    return (
      colour !== undefined &&
      contrastRatio(toward(colour, theme.scheme, tone), theme.ground) >= CORNER_SEEN[theme.scheme]
    );
  });
  return pick(palette, seen === undefined ? order : [seen], main);
};

/** Every colour keeps its contrast need on [ground] from [from] down, across its width. */
const groundLegibleBelow = (
  ground: Ground,
  needs: readonly { readonly colour: string; readonly ratio: number }[],
  from: number,
): boolean => {
  const reach = Math.max(
    from,
    ...ground.corners.map((corner) => corner.y + corner.radiusY * (corner.opacity.at(-1)?.at ?? 0)),
  );
  for (let y = from; y <= reach + 0.005; y += 0.01) {
    for (let x = 0; x <= 1.0001; x += 0.05) {
      const colour = groundColourAt(ground, Math.min(1, x), y);
      if (!needs.every(({ colour: ink, ratio }) => contrastRatio(ink, colour) >= ratio))
        return false;
    }
  }
  return true;
};

/**
 * Now Playing's open view: the artwork's main colour in the top-left corner
 * and its second in the top-right (the first in the scheme's order that shows
 * on the ground, `cornerSecond`), over a dim fade of the main colour, both
 * easing into the ground before the credits and gone where the controls sit.
 * From the title down (`NOW_PLAYING_FADE.legibleFrom`) every ink and the
 * primary colour keep 4.5:1 across the whole width: where needed the corners
 * ease out sooner, the least way that keeps them, most toward the title and
 * not at all at their centres, so the top stays as vivid as it is. A palette
 * of one colour keeps the vertical fade (`groundGradient` with
 * `NOW_PLAYING_FADE`), with no corners; no palette, the plain ground.
 */
export const cornerGround = (palette: ArtworkPalette | null, theme: GradientTheme): Ground => {
  const fade = NOW_PLAYING_FADE;
  const main = palette === null ? undefined : pick(palette, MAIN);
  const second =
    palette === null || main === undefined || fade.second === null
      ? undefined
      : cornerSecond(palette, theme, main, fade.second.tone);
  if (palette === null || main === undefined || second === undefined || fade.second === null) {
    return plainGround(groundGradient(palette, theme, fade));
  }
  const stops = groundGradient(palette, theme, CORNER_BASE);
  const colours = [
    toward(main, theme.scheme, fade.tone),
    toward(second, theme.scheme, fade.second.tone),
  ];
  const needs = contrastNeeds(theme, fade);
  const corners = (amount: number): GroundCorner[] =>
    CORNER_SHAPES.map((shape, i) => {
      // Where the title line crosses the ellipse: the corner may show only inside it.
      const edge = Math.max(0.01, (fade.legibleFrom - shape.y) / shape.radiusY);
      return {
        ...shape,
        color: colours[i]!,
        opacity: CORNER_OPACITY.map(({ at, alpha }) => ({
          at,
          alpha: alpha * (1 - amount * smoothstep(Math.min(1, at / edge))),
        })),
      };
    });
  for (let step = 0; step <= TONE_STEPS; step++) {
    const ground = { stops, corners: corners(step / TONE_STEPS) };
    if (groundLegibleBelow(ground, needs, fade.legibleFrom)) return ground;
  }
  return plainGround(stops);
};

/**
 * The Now Playing ground as drawn: an opaque [base] ground and, while the
 * colours change, the [incoming] one fading in over it (null once nothing is
 * fading). Two plain layers, so the fade costs an opacity, not a redraw.
 */
export interface GroundLayers {
  readonly base: Ground;
  readonly incoming: Ground | null;
}

/** The stops of [a] and [b] together, each place once, top to bottom. */
const sharedStops = (
  a: readonly { readonly at: number }[],
  b: readonly { readonly at: number }[],
): number[] => [...new Set([...a, ...b].map((stop) => stop.at))].sort((x, y) => x - y);

/** [corner] at [weight] of its opacity. */
const fadedCorner = (corner: GroundCorner, weight: number): GroundCorner => ({
  ...corner,
  opacity: corner.opacity.map(({ at, alpha }) => ({ at, alpha: alpha * weight })),
});

/**
 * The corners of [from] and [to] blended [amount] of the way: a corner both
 * have (in the same place) mixes its colour and opacity, at every stop either
 * has; one only a side has fades with that side's share.
 */
const blendCorners = (
  from: readonly GroundCorner[],
  to: readonly GroundCorner[],
  amount: number,
): GroundCorner[] => {
  const blended: GroundCorner[] = [];
  for (let i = 0; i < Math.max(from.length, to.length); i++) {
    const a = from[i];
    const b = to[i];
    if (a === undefined) blended.push(fadedCorner(b!, amount));
    else if (b === undefined) blended.push(fadedCorner(a, 1 - amount));
    else if (a.x !== b.x || a.y !== b.y || a.radiusX !== b.radiusX || a.radiusY !== b.radiusY) {
      blended.push(fadedCorner(a, 1 - amount), fadedCorner(b, amount));
    } else {
      const places = sharedStops(a.opacity, b.opacity);
      const alphaA = places.map((at) => cornerAlpha(a, at));
      const alphaB = places.map((at) => cornerAlpha(b, at));
      // Each colour weighs as much as it shows, so a fading corner doesn't tint the other.
      const weightA = (1 - amount) * Math.max(...alphaA, 0);
      const weightB = amount * Math.max(...alphaB, 0);
      const share = weightA + weightB === 0 ? amount : weightB / (weightA + weightB);
      blended.push({
        ...b,
        color: mix(a.color, b.color, share),
        opacity: places.map((at, j) => ({
          at,
          alpha: alphaA[j]! + (alphaB[j]! - alphaA[j]!) * amount,
        })),
      });
    }
  }
  return blended;
};

/**
 * The ground's layers once its colours change to [target], with the incoming
 * layer at opacity [progress] (0 to 1). The fade starts from what is on
 * screen, mid-fade too: the two layers blended where they are, at every stop
 * either has, their corners too. [instant] (out of sight, reduced motion)
 * shows [target] at once.
 */
export const crossfadeGround = (
  shown: GroundLayers,
  target: Ground,
  progress: number,
  instant: boolean,
): GroundLayers => {
  if (instant) return { base: target, incoming: null };
  const { base, incoming } = shown;
  if (incoming === null) return { base, incoming: target };
  const amount = Math.min(1, Math.max(0, progress));
  if (amount === 0) return { base, incoming: target };
  if (amount === 1) return { base: incoming, incoming: target };
  return {
    base: {
      stops: sharedStops(base.stops, incoming.stops).map((at) => ({
        color: mix(colourAt(base.stops, at), colourAt(incoming.stops, at), amount),
        at,
      })),
      corners: blendCorners(base.corners, incoming.corners, amount),
    },
    incoming: target,
  };
};

const sameStops = (a: GroundGradient, b: GroundGradient): boolean =>
  a.length === b.length &&
  a.every(
    (stop, i) => stop.at === b[i]!.at && stop.color.toLowerCase() === b[i]!.color.toLowerCase(),
  );

const sameCorner = (a: GroundCorner, b: GroundCorner): boolean =>
  a.color.toLowerCase() === b.color.toLowerCase() &&
  a.x === b.x &&
  a.y === b.y &&
  a.radiusX === b.radiusX &&
  a.radiusY === b.radiusY &&
  a.opacity.length === b.opacity.length &&
  a.opacity.every((stop, i) => stop.at === b.opacity[i]!.at && stop.alpha === b.opacity[i]!.alpha);

/** Whether two grounds draw the same: the same colours at the same stops, and the same corners. */
export const sameGround = (a: Ground, b: Ground): boolean =>
  sameStops(a.stops, b.stops) &&
  a.corners.length === b.corners.length &&
  a.corners.every((corner, i) => sameCorner(corner, b.corners[i]!));

/**
 * Faintest 8-bit ink alpha that keeps synced lyrics at 3:1 on every stop.
 * Pass the current theme's foreground ink and the colours of its toned Now
 * Playing ground. Full ink is the fallback for an unready theme or a ground
 * that cannot reach 3:1.
 */
export const lyricsDimOpacity = (stops: readonly string[], ink: string): number => {
  if (!HEX.test(ink) || !stops.every((stop) => HEX.test(stop))) return 1;
  for (let alpha = 1; alpha < 255; alpha++) {
    const opacity = alpha / 255;
    if (stops.every((stop) => contrastRatio(mix(stop, ink, opacity), stop) >= 3)) return opacity;
  }
  return 1;
};
