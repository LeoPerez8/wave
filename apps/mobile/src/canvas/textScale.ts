import { drawnTextSize, type DrawnTextSizes } from "@wave/core";

/** What a Text says about font scaling, itself or inherited from its parent Text. */
export interface TextScaling {
  readonly allowFontScaling?: boolean | undefined;
  readonly maxFontSizeMultiplier?: number | undefined;
}

interface TextSize {
  readonly fontSize: number;
  readonly lineHeight?: number | undefined;
}

/** Android 15's curves (`FontScaleConverterFactory`): what these sizes, in sp, draw at in dp. */
const SP = [0, 8, 10, 12, 14, 18, 20, 24, 30, 100] as const;
const CURVES: readonly (readonly [fontScale: number, dp: readonly number[]])[] = [
  [1, SP],
  [1.05, [0, 8.4, 10.5, 12.6, 14.8, 18.6, 20.6, 24.4, 30, 100]],
  [1.1, [0, 8.8, 11, 13.2, 15.6, 19.2, 21.2, 24.8, 30, 100]],
  [1.15, [0, 9.2, 11.5, 13.8, 16.4, 19.8, 21.8, 25.2, 30, 100]],
  [1.2, [0, 9.6, 12, 14.4, 17.2, 20.4, 22.4, 25.6, 30, 100]],
  [1.3, [0, 10.4, 13, 15.6, 18.8, 21.6, 23.6, 26.4, 30, 100]],
  [1.5, [0, 12, 15, 18, 22, 24, 26, 28, 30, 100]],
  [1.8, [0, 14.4, 18, 21.6, 24.4, 27.6, 30.8, 32.8, 34.8, 100]],
  [2, [0, 16, 20, 24, 26, 30, 34, 36, 38, 100]],
];

/** Where [at] sits on the line through the points [xs], [ys]. */
const along = (xs: readonly number[], ys: readonly number[], at: number): number => {
  const next = Math.max(
    1,
    xs.findIndex((x) => x >= at),
  );
  const [from, to] = [xs[next - 1]!, xs[next]!];
  return ys[next - 1]! + ((at - from) / (to - from)) * (ys[next]! - ys[next - 1]!);
};

/** The canvas's answer for the native `drawnTextSizes`, as Android 15 gives it. */
export const canvasTextSizes = (fontScale: number, largest: number): DrawnTextSizes => {
  if (fontScale <= 1 || fontScale > 2) return [0, fontScale];
  const scales = CURVES.map(([scale]) => scale);
  return Array.from({ length: largest + 1 }, (_, sp) =>
    along(
      scales,
      CURVES.map(([, dp]) => along(SP, dp, sp)),
      fontScale,
    ),
  );
};

/**
 * What Android draws a Text at: unscaled when the Text opts out, else by its curve, the letters
 * held at a `maxFontSizeMultiplier` of 1 or more (0 and smaller values set no cap), the line
 * height not.
 */
export const drawnText = (
  { fontSize, lineHeight }: TextSize,
  sizes: DrawnTextSizes,
  text: TextScaling,
): TextSize => {
  if (text.allowFontScaling === false) return { fontSize, lineHeight };
  const cap = text.maxFontSizeMultiplier;
  const drawn = drawnTextSize(sizes, fontSize);
  return {
    fontSize: cap !== undefined && cap >= 1 ? Math.min(drawn, fontSize * cap) : drawn,
    lineHeight: lineHeight === undefined ? undefined : drawnTextSize(sizes, lineHeight),
  };
};
