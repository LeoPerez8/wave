/**
 * The new scroll offset that keeps a line at the same viewport position after
 * translated text changes the content above it. Offscreen lines are left
 * alone so a background layout change never drags the reader to another verse.
 */
export const lyricAnchorScrollOffset = ({
  previousLineY,
  nextLineY,
  lineHeight,
  scrollOffset,
  viewportHeight,
}: {
  readonly previousLineY: number;
  readonly nextLineY: number;
  readonly lineHeight: number;
  readonly scrollOffset: number;
  readonly viewportHeight: number;
}): number | null => {
  const visible =
    previousLineY + lineHeight > scrollOffset && previousLineY < scrollOffset + viewportHeight;
  if (!visible || previousLineY === nextLineY) return null;
  return Math.max(0, scrollOffset + nextLineY - previousLineY);
};
