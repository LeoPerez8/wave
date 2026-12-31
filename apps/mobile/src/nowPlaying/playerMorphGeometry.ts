import { flightAt } from "../motion/flightPath.ts";

/**
 * How the mini player becomes Now Playing and back (#3267), as pure functions of the sheet's
 * progress: 0 is the pill where it floats, 1 the open player. Everything is in window dp. They
 * run on the UI thread in every frame of the motion.
 *
 * The container's edges go from the pill's to the window's. Inside it each part the two share
 * (cover, title, artist, Play and Next) has one place at each progress, whoever draws it: the
 * mini player's copy and the player's own part are laid on the same spot at the same size, so
 * one can take over from the other without a second one ever showing.
 */

export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** Top of a bottom-anchored mini player in window coordinates, independent of its parent layout. */
export const windowRelativePillTop = (
  windowHeight: number,
  bottom: number,
  pillHeight: number,
): number => Math.max(0, windowHeight - bottom - pillHeight);

/** What the pill and the player both have, and the controls that join them on the way. */
export type SharedPart = "cover" | "title" | "artist" | "play" | "next";
export type MorphPart = SharedPart | "previous" | "left" | "right";

/**
 * A part at one end: the point that is matched between the ends (a line's left end at its
 * middle, else the centre), the size compared (a cover's side, a line's font size, a glyph's
 * side) and the centre of the view drawing it, which it scales around.
 */
export interface Spot {
  readonly x: number;
  readonly y: number;
  readonly size: number;
  readonly centreX: number;
  readonly centreY: number;
  /** The top of a line's box. */
  readonly top?: number;
}

export type Spots = Readonly<Partial<Record<MorphPart, Spot>>>;

/** Where a part is at some progress: its matched point, and its size over the mini player's. */
export interface Place {
  readonly x: number;
  readonly y: number;
  readonly scale: number;
}

export interface Move {
  readonly translateX: number;
  readonly translateY: number;
  readonly scale: number;
}

/** A view in its own place. */
export const AT_REST: Move = { translateX: 0, translateY: 0, scale: 1 };

const lerp = (from: number, to: number, amount: number): number => {
  "worklet";
  return from + (to - from) * amount;
};

/** How far [progress] is through the stretch from [from] to [to], 0 before it and 1 after. */
export const stretch = (progress: number, from: number, to: number): number => {
  "worklet";
  return Math.min(1, Math.max(0, (progress - from) / (to - from)));
};

/** The sheet's progress at [offset] dp below open: a spring's overshoot stays at its end. */
export const morphProgress = (offset: number, height: number): number => {
  "worklet";
  return height > 0 ? stretch(1 - offset / height, 0, 1) : 1;
};

/**
 * When each group fades, over the progress. The owner approved these with the curves below, in
 * an interactive mock (#3267): change none of them without a new one.
 */
export const FADES = {
  /** The artwork's ground over the pill's colour. */
  ground: [0, 1 / 1.35],
  /** The album line, the star and what else ends a credits line. */
  credits: [0.64, 1],
  /** The scrubber, its times and the footer's slots. */
  foot: [0.72, 1],
  /** Previous and the two slots beside the transport. */
  sides: [0.55, 0.97],
  header: [0.85, 1],
  // What the mock has no counterpart for: the takeovers between two copies of one thing, which
  // show nothing by themselves, and the screens that aren't the player's.
  /** The pill's own colour over its glass, which stays where it was. */
  surface: [0, 0.035],
  /** The cover, Play and Next turn from the mini player's into the player's in their place. */
  glyphs: [0.04, 0.2],
  /** The two titles, once a long one has room beside the controls. */
  lines: [0.5, 0.56],
  /** What the mini player shows and the open screen doesn't (the Queue, Lyrics, Related). */
  leaving: [0.02, 0.2],
  /** A screen that isn't the player's. */
  screen: [0.25, 0.6],
} as const;

/** How much of the app behind is gone at the end. */
export const DIMMED = 0.68;
/** The hairline around the container as it leaves the pill. */
export const HAIRLINE = 0.09;
/** How far below its place the foot starts, in dp. */
const FOOT_RISE = 30;
/** How far the cover swings to the side on its way up, in dp. */
const COVER_ARC = 26;

/** How far below its place the player's foot is at [progress]. */
export const footDrop = (progress: number): number => {
  "worklet";
  return FOOT_RISE * (1 - progress);
};

/** How far below their place the credits are, going from [from] to [to] (their top). */
export const creditsDrop = (progress: number, from: number, to: number): number => {
  "worklet";
  return (from - to) * (1 - progress ** 1.55);
};

/**
 * How much of the scrubber and its times shows at [progress]: they share the foot's fade, but
 * only once the album line, still [below] its place, is off them. [room] is the space between
 * the two in the open player. The owner asked for this over the mock's fade alone, which draws
 * them across the artist and the album (#3283).
 */
export const scrubberFade = (progress: number, below: number, room: number): number => {
  "worklet";
  const free = room - below + footDrop(progress);
  // With no room at rest either, it shows as the credits arrive.
  const clear = room > 0 ? stretch(free, 0, room) : stretch(below, 1, 0);
  return Math.min(stretch(progress, FADES.foot[0], FADES.foot[1]), clear);
};

/** The container at [progress], from [pill] to a [width] by [height] window, and its corners. */
export const morphContainer = (
  progress: number,
  pill: Rect,
  width: number,
  height: number,
): Rect & { readonly radius: number } => {
  "worklet";
  const x = lerp(pill.x, 0, progress);
  const y = lerp(pill.y, 0, progress);
  return {
    x,
    y,
    width: lerp(pill.x + pill.width, width, progress) - x,
    height: lerp(pill.y + pill.height, height, progress) - y,
    radius: (pill.height / 2) * (1 - progress),
  };
};

export interface ContainerMoves {
  /** The view that clips the top edge: the whole container's place and width. */
  readonly top: Move;
  /** The view inside it that clips the bottom edge. */
  readonly bottomY: number;
  /** The corners both draw, before the container's scale. */
  readonly radius: number;
  /** The content inside both: it undoes them, so it keeps the window's own coordinates. */
  readonly content: Move;
}

/**
 * The container made of two window-sized views, one clipping the top edge and one the bottom,
 * moved and scaled only: no frame lays anything out. The one scale gives the width; the content
 * undoes it, so nothing inside is stretched.
 */
export const containerMoves = (
  container: Rect & { readonly radius: number },
  width: number,
  height: number,
): ContainerMoves => {
  "worklet";
  const scale = container.width / width;
  const bottomY = container.height / scale - height;
  return {
    top: {
      translateX: container.x - (width * (1 - scale)) / 2,
      translateY: container.y - (height * (1 - scale)) / 2,
      scale,
    },
    bottomY,
    radius: container.radius / scale,
    content: {
      translateX: -container.x / scale - (width * (1 - 1 / scale)) / 2,
      translateY: -container.y / scale - bottomY - (height * (1 - 1 / scale)) / 2,
      scale: 1 / scale,
    },
  };
};

/**
 * Where [part] is at [progress], between its spot in the pill ([mini], measured inside [pill])
 * and in the open player ([player]); undefined where one of them was never laid out. The curves
 * are the approved mock's (#3267). The two lines keep to the top of their block.
 */
export const placePart = (
  part: MorphPart,
  progress: number,
  pill: Rect,
  mini: Spots,
  player: Spots,
): Place | undefined => {
  "worklet";
  const from = mini[part];
  const to = player[part];
  if (from === undefined || to === undefined) return undefined;
  const x = pill.x + from.x;
  const y = pill.y + from.y;
  if (part === "cover") {
    const size = lerp(from.size, to.size, progress ** 1.5);
    const arc = Math.sin(Math.PI * progress) * COVER_ARC * stretch(progress, 0.14, 0.4);
    const left = lerp(x - from.size / 2, to.x - to.size / 2, progress) + arc;
    const top = lerp(y - from.size / 2, to.y - to.size / 2, progress);
    return { x: left + size / 2, y: top + size / 2, scale: size / from.size };
  }
  const scale = lerp(1, to.size / from.size, progress);
  if (part === "title" || part === "artist") {
    const top = mini.title?.top;
    const end = player.title?.top;
    if (top === undefined || end === undefined) return undefined;
    return {
      x: lerp(x, to.x, progress ** 1.6),
      y: end + creditsDrop(progress, pill.y + top, end) + lerp(from.y - top, to.y - end, progress),
      scale,
    };
  }
  return { x: lerp(x, to.x, progress), y: lerp(y, to.y, progress), scale };
};

/** The air a line keeps before Play, and the clearance over it that gives the line its room back. */
const PLAY_GAP = 8;
const PLAY_CLEAR = 24;

/**
 * How much of the end of the mini player's [line] (at [spot] in the pill, now at [place]) stays
 * undrawn, in the line's own dp: a long one would run under Play, now at [play] and [size] a
 * side, until it has risen over it. The approved mock has only a short title (#3267).
 */
export const lineCut = (spot: Spot, place: Place, play: Place, size: number): number => {
  "worklet";
  const width = 2 * (spot.centreX - spot.x);
  const half = (spot.y - (spot.top ?? spot.y)) * place.scale;
  const clear = Math.max(0, play.y - size / 2 - (place.y + half));
  const room = play.x - size / 2 - PLAY_GAP + (clear / PLAY_CLEAR) * width;
  return Math.max(0, (place.x + width * place.scale - room) / place.scale);
};

/** Moves a view whose matched point rests at [spot] to [place], at [scale] of its own size. */
export const moveTo = (spot: Spot, place: Place, scale: number): Move => {
  "worklet";
  return {
    translateX: place.x - spot.centreX - scale * (spot.x - spot.centreX),
    translateY: place.y - spot.centreY - scale * (spot.y - spot.centreY),
    scale,
  };
};

const WHOLE = { window: [0, 1], ease: "inOut" } as const;

/** How far along its path the cover is with the page [turned] to the Queue. */
export const turnedAt = (turned: number): number => {
  "worklet";
  return flightAt(turned, WHOLE);
};

/**
 * What fades over the pages' turn. The header's cover comes in under the player's, which then
 * leaves: they are in one place all along. The words don't travel: the player's are gone before
 * the Queue's rows are near them, and the header's come once the cover is out of their way.
 */
export const TURN_FADES = {
  playerWords: [0, 0.3],
  headerCover: [0.7, 0.78],
  playerCover: [0.78, 0.86],
  headerWords: [0.8, 0.95],
} as const;

/** Moves [own], one end of the turn, to where the cover is, its page [slid] dp from its rest. */
const turnTo = (own: Spot, slid: number, turned: number, from: Spot, to: Spot): Move => {
  "worklet";
  const at = turnedAt(turned);
  const place = { x: lerp(from.x, to.x, at) - slid, y: lerp(from.y, to.y, at), scale: 1 };
  return moveTo(own, place, lerp(from.size, to.size, at) / own.size);
};

/**
 * Moves the player's cover, at rest at [from], to its place in the Queue's header ([to]) as the
 * page is [turned] of the way there: its own page has slid that share of [width] to the left,
 * which this undoes. Both spots are where they rest on the screen.
 */
export const turnMove = (turned: number, width: number, from: Spot, to: Spot): Move => {
  "worklet";
  return turnTo(from, -turned * width, turned, from, to);
};

/** The same place for the header's own cover, whose page is still to the right of it. */
export const headerTurnMove = (turned: number, width: number, from: Spot, to: Spot): Move => {
  "worklet";
  return turnTo(to, (1 - turned) * width, turned, from, to);
};

/** The cover's corner before its own scale, so what shows goes from [from] to [to] evenly. */
export const coverCorner = (progress: number, from: number, to: number, scale: number): number => {
  "worklet";
  return lerp(from, to, progress) / scale;
};
