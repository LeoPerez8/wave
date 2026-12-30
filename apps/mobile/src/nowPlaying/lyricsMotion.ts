/**
 * The transform that keeps a line at the same viewport position after
 * translated text changes the content above it. Offscreen lines are left
 * alone so a background layout change never moves the reader to another verse.
 */
export const lyricAnchorTranslateY = ({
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
  return previousLineY - nextLineY;
};
import type { OverlayRect } from "@wave/core";
import type { LyricCardMotionRects } from "@/share/lyricCard";

export interface LyricMotionItem {
  readonly key: string;
  readonly from: OverlayRect;
  readonly to: OverlayRect;
}

const inside = (rect: OverlayRect, viewport: OverlayRect): boolean =>
  rect.left >= viewport.left &&
  rect.top >= viewport.top &&
  rect.right <= viewport.right &&
  rect.bottom <= viewport.bottom;

export const lyricMotionRectsVisible = (
  source: LyricCardMotionRects,
  viewport: OverlayRect,
): boolean =>
  source.lines.length > 0 &&
  inside(source.artwork, viewport) &&
  source.lines.every((line) => inside(line, viewport));

/** Pairs measured source and fitted-card geometry; null asks the caller to fade instead. */
export const lyricMotionItems = (
  source: LyricCardMotionRects,
  target: LyricCardMotionRects,
  viewport: OverlayRect,
): readonly LyricMotionItem[] | null => {
  if (
    !lyricMotionRectsVisible(source, viewport) ||
    source.lines.length !== target.lines.length ||
    !inside(target.artwork, viewport) ||
    target.lines.some((line) => !inside(line, viewport))
  )
    return null;
  return [
    { key: "artwork", from: source.artwork, to: target.artwork },
    ...source.lines.map((from, index) => ({
      key: `line:${index}`,
      from,
      to: target.lines[index]!,
    })),
  ];
};
