/**
 * Wave's logo: two rounded waves, one over the other. The single source for the
 * launcher icons and splash logos (`apps/mobile/scripts/render-icons.ts`) and
 * for the notification's small icon (`wave_notification.xml`, checked against
 * this by a test).
 */

export type LogoWave = "top" | "bottom";

/**
 * The logo in its own units, y pointing down: each wave's centre line runs
 * x = -1..1, a cosine `amplitude` high with its crest at `crestX`, shifted
 * `gap` up (top) or down (bottom) from the middle. Strokes are `stroke` wide
 * with round caps.
 */
export const LOGO_WAVES = {
  stroke: 0.2,
  amplitude: 0.18,
  period: 1.6,
  gap: 0.25,
  crestX: { top: -0.6, bottom: -0.76 },
} as const;

/** Where `wave`'s centre line is at `x` (-1..1), in the logo's units. */
export const logoWaveY = (wave: LogoWave, x: number): number => {
  const { amplitude, period, gap, crestX } = LOGO_WAVES;
  const dy = wave === "top" ? -gap : gap;
  return dy - amplitude * Math.cos((2 * Math.PI * (x - crestX[wave])) / period);
};

/** The slope of `wave`'s centre line at `x`. */
const logoWaveSlope = (wave: LogoWave, x: number): number => {
  const { amplitude, period, crestX } = LOGO_WAVES;
  const k = (2 * Math.PI) / period;
  return amplitude * k * Math.sin(k * (x - crestX[wave]));
};

export type LogoIconBox = {
  /** The icon's square side, in its units (dp for a vector drawable). */
  size: number;
  /** Empty space kept on each side. */
  inset: number;
  /**
   * How far through one flow, 0..1: each wave slides `phase` of a period
   * left between round caps that stay at the logo's ends, as on the launch
   * splash. 0 (the default) and 1 are the still logo.
   */
  phase?: number;
};

export type LogoIconPaths = {
  /** SVG path data of each wave's centre line, to stroke with round caps. */
  top: string;
  bottom: string;
  stroke: number;
};

/** Cubic segments per wave: enough that the curve stays within a hundredth of the cosine. */
const SEGMENTS = 16;

/** A point in the logo's units. */
export type LogoPoint = readonly [x: number, y: number];

/** A cubic Bézier curve: start, two control points, end. */
export type LogoCubic = readonly [LogoPoint, LogoPoint, LogoPoint, LogoPoint];

/**
 * `wave`'s centre line from `from` to `to` (the cosine runs on past the
 * logo's ends) as `segments` cubic curves matching the cosine's value and
 * slope at their ends. Each curve's x moves evenly with its parameter. With
 * `slide`, the wave is drawn slid that far left (its x range stays put).
 */
export const logoWaveCubics = (
  wave: LogoWave,
  from: number,
  to: number,
  segments: number,
  slide = 0,
): LogoCubic[] => {
  const step = (to - from) / segments;
  return Array.from({ length: segments }, (_, i) => {
    const x0 = from + i * step;
    const x1 = x0 + step;
    const y0 = logoWaveY(wave, x0 + slide);
    const y1 = logoWaveY(wave, x1 + slide);
    return [
      [x0, y0],
      [x0 + step / 3, y0 + (logoWaveSlope(wave, x0 + slide) * step) / 3],
      [x1 - step / 3, y1 - (logoWaveSlope(wave, x1 + slide) * step) / 3],
      [x1, y1],
    ] as const;
  });
};

const formatPathNumber = (n: number): string => String(Math.round(n * 1000) / 1000);

/** SVG path data of cubic curves, each point mapped by `point`. */
export const cubicPathData = (
  cubics: readonly LogoCubic[],
  point: (p: LogoPoint) => LogoPoint,
): string => {
  const format = (p: LogoPoint) => {
    const [x, y] = point(p);
    return `${formatPathNumber(x)} ${formatPathNumber(y)}`;
  };
  let d = `M${format(cubics[0]![0])}`;
  for (const [, c1, c2, end] of cubics) d += `C${format(c1)} ${format(c2)} ${format(end)}`;
  return d;
};

/**
 * The logo scaled into a `size` square, centred, its round caps reaching
 * `inset` from the left and right edges (it is wider than tall, so that fits
 * it). Each wave is cubic curves matching the cosine's value and slope at
 * their ends, slid `phase` of a period left between its caps.
 */
export const logoIconPaths = ({ size, inset, phase = 0 }: LogoIconBox): LogoIconPaths => {
  const scale = (size - 2 * inset) / (2 + LOGO_WAVES.stroke);
  const point = ([x, y]: LogoPoint): LogoPoint => [size / 2 + x * scale, size / 2 + y * scale];
  // A whole period is the still logo again: phase 1 draws exactly what phase 0 does.
  const slide = (phase - Math.floor(phase)) * LOGO_WAVES.period;
  const path = (wave: LogoWave): string =>
    cubicPathData(logoWaveCubics(wave, -1, 1, SEGMENTS, slide), point);
  return { top: path("top"), bottom: path("bottom"), stroke: LOGO_WAVES.stroke * scale };
};

/**
 * A flow's [count] frames, evenly through its phase: the paths `logoIconPaths` gives each of them
 * with no inset, drawn together for less (#2705). A wave slides under points that keep their x, so
 * those are written once, and each curve starts from the height and slope the last one ended at.
 */
export const logoFlowPaths = (
  size: number,
  count: number,
): { readonly top: readonly string[]; readonly bottom: readonly string[] } => {
  const scale = size / (2 + LOGO_WAVES.stroke);
  const step = 2 / SEGMENTS;
  const across = (x: number): string => formatPathNumber(size / 2 + x * scale);
  const down = (y: number): string => formatPathNumber(size / 2 + y * scale);
  const start = `M${across(-1)} `;
  const curves = Array.from({ length: SEGMENTS }, (_, i) => {
    const x0 = -1 + i * step;
    const x1 = x0 + step;
    return {
      x1,
      first: `C${across(x0 + step / 3)} `,
      second: ` ${across(x1 - step / 3)} `,
      end: ` ${across(x1)} `,
    };
  });
  const frames = (wave: LogoWave): string[] =>
    Array.from({ length: count }, (_, frame) => {
      const slide = (frame / count) * LOGO_WAVES.period;
      let y = logoWaveY(wave, -1 + slide);
      let rise = (logoWaveSlope(wave, -1 + slide) * step) / 3;
      let d = start + down(y);
      for (const { x1, first, second, end } of curves) {
        const y1 = logoWaveY(wave, x1 + slide);
        const rise1 = (logoWaveSlope(wave, x1 + slide) * step) / 3;
        d += first + down(y + rise) + second + down(y1 - rise1) + end + down(y1);
        y = y1;
        rise = rise1;
      }
      return d;
    });
  return { top: frames("top"), bottom: frames("bottom") };
};
