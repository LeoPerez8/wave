/** How a spine's places curve round the finger, for the size of their words. */
export interface SpineCurve {
  /** The step the curve is drawn for, in dp: a place's full height, larger with larger text. */
  readonly unit: number;
  /** How far the chosen place moves off the edge, in dp. */
  readonly shift: number;
  /** What the places near the finger grow by, and what the chosen one grows by besides. */
  readonly near: number;
  readonly chosen: number;
  /** Whether the places are too tight to draw every word (`spineLayout`). */
  readonly thinned: boolean;
}

/** Where a place is drawn: in dp from where it rests, and how large and visible it is. */
interface CurvedPlace {
  readonly x: number;
  readonly y: number;
  readonly scale: number;
  readonly opacity: number;
}

/** Between the spine's middle and the chosen word, clear of the finger. */
const CLEAR = 64;
/** Between the chosen word and the screen's edge. */
const EDGE = 8;
/** Half a character's width, for each dp of the text's line. */
const HALF_CHARACTER = 0.25;
/** The line height and step the approved curve was drawn at. */
const LINE = 14;
const STEP = 16;

/**
 * The curve for words of up to [characters] in lines of [labelHeight] dp. A letter grows most; a
 * year or month is wide already, so it grows less and goes further, and with [room] dp from the
 * screen's edge to the spine's middle it stops short of the edge.
 */
export const spineCurve = ({
  characters,
  labelHeight,
  slotHeight,
  room,
}: {
  characters: number;
  labelHeight: number;
  slotHeight: number;
  room: number;
}): SpineCurve => {
  const [near, chosen] = characters > 1 ? [0.6, 0.6] : [1.2, 1.2];
  const half = characters * labelHeight * HALF_CHARACTER * (1 + near + chosen);
  return {
    unit: (labelHeight / LINE) * STEP,
    shift: Math.max(0, Math.min(CLEAR + half, room - half - EDGE)),
    near,
    chosen,
    thinned: slotHeight < labelHeight,
  };
};

/** How far left of the spine's middle the curve reaches, in dp. */
export const curveReach = (curve: SpineCurve, characters: number, labelHeight: number): number =>
  curve.shift + characters * labelHeight * HALF_CHARACTER * (1 + curve.near + curve.chosen);

/**
 * A place [away] dp below the chosen one (negative above), with the curve [open] from 0 to 1. A
 * word not [drawn] at rest shows only while it is the chosen one, and where words are thinned the
 * others make way for it.
 */
export const curvedPlace = (
  away: number,
  open: number,
  drawn: boolean,
  { unit, shift, near, chosen, thinned }: SpineCurve,
): CurvedPlace => {
  "worklet";
  const steps = away / unit;
  const far = Math.abs(steps);
  const pull = open * Math.exp(-(steps * steps) / 7);
  const spread =
    1.5 * unit * (1 - Math.exp(-far / 0.9)) * Math.exp(-(steps * steps) / 34) * Math.sign(steps);
  const own = Math.max(0, 1 - far / 0.3);
  const other = Math.min(1, Math.max(0, (far - 0.6) / 0.3));
  const shown = drawn ? (thinned ? Math.max(own, other) : 1) : own;
  return {
    x: -shift * pull,
    y: open * spread,
    scale: 1 + pull * (near + chosen * Math.max(0, 1 - far)),
    opacity: (drawn ? 1 - open : 0) + open * shown,
  };
};
