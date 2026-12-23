/**
 * What a phone draws text at. Android 14 and later enlarge big text by less than the font scale (at
 * 2.0, 16 sp draws at 28 dp and 20 sp at 34 dp), by a curve of straight lines the phone alone
 * knows, so it is read from the phone and never worked out by multiplying.
 */

/**
 * The size in dp each whole sp draws at, from 0 sp on; past its last size it goes on as its last
 * two do, so `[0, 1.3]` is a font scale of 1.3 that enlarges every size alike.
 */
export type DrawnTextSizes = readonly number[];

/** What [sp] draws at, in dp. */
export const drawnTextSize = (sizes: DrawnTextSizes, sp: number): number => {
  "worklet";
  const from = Math.min(Math.max(0, Math.floor(sp)), sizes.length - 2);
  const low = sizes[from]!;
  return low + (sizes[from + 1]! - low) * (sp - from);
};

/** How many times its size at font scale 1 text of [sp] draws at. */
export const drawnTextScale = (sizes: DrawnTextSizes, sp: number): number =>
  drawnTextSize(sizes, sp) / sp;

/**
 * The line height, in sp, that keeps [fontSize] and its [lineHeight] in proportion once drawn.
 * Android enlarges a line height by the same curve as letters of that size, so a title's line,
 * bigger than its letters, grows by less than they do and cuts the foot of "g" and "y" (#2750).
 */
export const keptLineHeight = (
  sizes: DrawnTextSizes,
  { fontSize, lineHeight }: { readonly fontSize: number; readonly lineHeight: number },
): number => {
  "worklet";
  const wanted = (drawnTextSize(sizes, fontSize) * lineHeight) / fontSize;
  let at = 0;
  while (at < sizes.length - 2 && sizes[at + 1]! < wanted) at++;
  const step = sizes[at + 1]! - sizes[at]!;
  return Math.max(lineHeight, at + (wanted - sizes[at]!) / step);
};
