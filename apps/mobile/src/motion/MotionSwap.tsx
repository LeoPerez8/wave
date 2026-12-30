import type { ReactNode } from "react";
import { View, type StyleProp, type ViewStyle } from "react-native";

import { SwapFlight, useSwap } from "./swapFlight";

/**
 * Text or a control traded for another in its place: the old one fades out as [children] fade in,
 * each time [swapKey] changes. At rest it draws [children] alone and costs a row nothing to mount.
 * A key that only counts on ("12 of 80") fades once and then changes plainly. Pass null children
 * to hide them.
 *
 * Its content mounts again as a swap ends, so it isn't for pictures, fields or lists: `Crossfade`
 * and `MotionSlot` keep theirs mounted.
 */
export function MotionSwap({
  swapKey,
  owner,
  align,
  hug,
  wraps = false,
  style,
  children,
}: {
  swapKey: string | undefined;
  /** Whose content this is, in a recycled row: another's shows at once. */
  owner?: string | number | undefined;
  /** The side both contents keep to. */
  align?: "start" | "center" | "end" | undefined;
  /** The box takes its content's width (a button's label): ease from one to the other. */
  hug?: boolean | undefined;
  /** Text of more than one line, as wide as its parent. */
  wraps?: boolean | undefined;
  /** What the content asks of the row it's in (`flexShrink`), while a box is around it. */
  style?: StyleProp<ViewStyle>;
  children?: ReactNode;
}) {
  const { flight, live, land } = useSwap([swapKey], owner, children);
  if (flight === null) return <>{children}</>;
  return (
    <SwapFlight
      key={flight.id}
      flight={flight}
      live={live}
      land={land}
      laid={wraps ? "block" : "inline"}
      align={align}
      hug={hug}
      style={style}
    >
      {children}
    </SwapFlight>
  );
}

/**
 * A ground changing colour: the old [color] fades off the new one, which its parent already draws.
 * Put it first in that parent, with its corner [radius]. [swapKey] is what the colour stands for (a
 * theme token), so a new theme doesn't set every ground fading.
 */
export function MotionTint({
  color,
  swapKey,
  radius,
}: {
  color: string | undefined;
  swapKey: string;
  radius?: number | undefined;
}) {
  const { flight, live, land } = useSwap(
    [swapKey],
    undefined,
    <View style={{ flex: 1, borderRadius: radius, backgroundColor: color }} />,
  );
  if (flight === null) return null;
  return <SwapFlight key={flight.id} flight={flight} live={live} land={land} laid="fill" />;
}
