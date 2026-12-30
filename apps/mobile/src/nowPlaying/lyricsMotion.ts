/** Scroll correction that holds a visible lyric at its viewport position. */
export const lyricAnchorScrollOffset = ({
  previousLineY,
  nextLineY,
  lineHeight,
  scrollOffset,
  viewportHeight,
  contentHeight,
}: {
  readonly previousLineY: number;
  readonly nextLineY: number;
  readonly lineHeight: number;
  readonly scrollOffset: number;
  readonly viewportHeight: number;
  readonly contentHeight: number;
}): number | null => {
  const visible =
    previousLineY + lineHeight > scrollOffset && previousLineY < scrollOffset + viewportHeight;
  if (!visible || previousLineY === nextLineY) return null;
  const maxScroll = Math.max(0, contentHeight - viewportHeight);
  return Math.max(0, Math.min(maxScroll, scrollOffset + nextLineY - previousLineY));
};

/** Static card stays visible unless the complete measured flight can render. */
export const lyricFlightCanHideCard = ({
  active,
  itemsReady,
  frameReady,
  reducedMotion,
  exporting,
}: {
  readonly active: boolean;
  readonly itemsReady: boolean;
  readonly frameReady: boolean;
  readonly reducedMotion: boolean;
  readonly exporting: boolean;
}): boolean => active && itemsReady && frameReady && !reducedMotion && !exporting;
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
