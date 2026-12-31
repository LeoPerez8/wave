/**
 * Storage's ring opened out into a bar: one line curled into a circle that straightens as [at]
 * goes from 0 to 1. Its middle stays at the top of the curve, which is what travels.
 */

/** The ring's line: as long as its circle is round, in dp. */
const RING_LINE = 82;
const RING_STROKE = 4.5;
/** The ring stops short of closing, so its first and last slices don't touch. */
const CLOSED = 2 * Math.PI * 0.985;
/** The side of the ring's box. */
export const RING_SIZE = (2 * RING_LINE) / CLOSED + RING_STROKE;

export const BAR_STROKE = 14;
/** How much thicker the slice under the finger gets. */
export const PICKED_STROKE = 8;
/** Room round the line for its own thickness. */
export const UNROLL_PAD = (BAR_STROKE + PICKED_STROKE) / 2 + 1;

/** The room under the line's top that its curve takes on the way, for a bar this wide. */
export const unrollHeight = (width: number): number => Math.max(RING_SIZE, width * 0.24);

const mix = (from: number, to: number, at: number): number => {
  "worklet";
  return from + (to - from) * at;
};

/** How thick the line is, [at] of the way from ring to bar. */
export const unrollStroke = (at: number): number => {
  "worklet";
  return mix(RING_STROKE, BAR_STROKE, at);
};

/**
 * The path of the slice from [start] to [end] (shares of the line), [at] of the way to a bar
 * [width] wide, in a box where the line's top middle is at the box's middle and `UNROLL_PAD` down.
 * [last] has no gap after it.
 */
export const unrolledSlice = (
  at: number,
  width: number,
  start: number,
  end: number,
  last: boolean,
): string => {
  "worklet";
  const length = mix(RING_LINE, width, at);
  const gap = last ? 0 : mix(1.2, 2.5, at);
  const from = (start - 0.5) * length;
  const to = Math.max(from + 0.5, (end - 0.5) * length - gap);
  const bend = (CLOSED * (1 - at)) / length;
  const x = (along: number) => {
    "worklet";
    const across = bend > 1e-5 ? Math.sin(bend * along) / bend : along;
    return (width / 2 + UNROLL_PAD + across).toFixed(2);
  };
  const y = (along: number) => {
    "worklet";
    const down = bend > 1e-5 ? (1 - Math.cos(bend * along)) / bend : 0;
    return (UNROLL_PAD + down).toFixed(2);
  };
  const move = `M${x(from)} ${y(from)}`;
  if (bend <= 1e-5) return `${move}L${x(to)} ${y(to)}`;
  const radius = (1 / bend).toFixed(2);
  const large = bend * (to - from) > Math.PI ? 1 : 0;
  return `${move}A${radius} ${radius} 0 ${large} 1 ${x(to)} ${y(to)}`;
};

export interface Middle {
  readonly x: number;
  readonly y: number;
}

/** Where the line's top middle is on the window, between the ring's place and the bar's. */
export const unrollMiddle = (at: number, ring: Middle, bar: Middle): Middle => {
  "worklet";
  return { x: mix(ring.x, bar.x, at), y: mix(ring.y, bar.y, at) };
};
