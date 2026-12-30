import type { ComponentType } from "react";

import { SwapFlight, useSwap } from "./swapFlight";

type IconProps = { size?: number; color?: string; strokeWidth?: number };

/**
 * Crossfades a changed control glyph or ink in place, keeping its button bounds steady. At rest it
 * draws the glyph alone.
 */
export function MotionGlyph({
  icon: Icon,
  size,
  color,
  strokeWidth,
  swapKey = color,
  owner,
}: {
  icon: ComponentType<IconProps>;
  size: number;
  color: string;
  strokeWidth?: number | undefined;
  /** What the ink stands for (a theme token), when a colour of its own mustn't fade: a new theme. */
  swapKey?: string | undefined;
  /** Whose glyph this is, in a recycled row: another's shows at once. */
  owner?: string | number | undefined;
}) {
  const glyph = <Icon size={size} color={color} strokeWidth={strokeWidth} />;
  const { flight, live, land } = useSwap([Icon, swapKey], owner, glyph);
  if (flight === null) return glyph;
  return (
    <SwapFlight
      key={flight.id}
      flight={flight}
      live={live}
      land={land}
      laid="inline"
      pop
      style={{ width: size, height: size }}
    >
      {glyph}
    </SwapFlight>
  );
}
