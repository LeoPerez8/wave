import type { ComponentType } from "react";

import type { SwapBlend } from "./swapFade";
import { SwapLayers, useSwap } from "./swapLayers";

type IconProps = { size?: number; color?: string; strokeWidth?: number };

/**
 * A control's glyph, trading its shape or its ink for another in place, with its button's bounds
 * steady. Until its first change it draws the glyph alone.
 */
export function MotionGlyph({
  icon: Icon,
  size,
  color,
  strokeWidth,
  swapKey = color,
  blend,
  owner,
}: {
  icon: ComponentType<IconProps>;
  size: number;
  color: string;
  strokeWidth?: number | undefined;
  /** What the ink stands for (a theme token), when a colour of its own mustn't fade: a new theme. */
  swapKey?: string | undefined;
  /** How another icon takes over, when its outline is the last one's: a star and a filled star. */
  blend?: SwapBlend | undefined;
  /** Whose glyph this is, in a recycled row: another's shows at once. */
  owner?: string | number | undefined;
}) {
  const glyph = <Icon size={size} color={color} strokeWidth={strokeWidth} />;
  const swap = useSwap({
    marks: [Icon, swapKey],
    owner,
    node: glyph,
    blend: ([before]) => (before === Icon ? "covers" : (blend ?? "handsOver")),
    pop: blend === undefined,
  });
  if (swap.id === 0) return glyph;
  return (
    <SwapLayers swap={swap} laid="inline" style={{ width: size, height: size }}>
      {glyph}
    </SwapLayers>
  );
}
