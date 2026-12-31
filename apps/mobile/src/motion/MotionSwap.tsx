import type { ReactNode } from "react";
import { View, type StyleProp, type ViewStyle } from "react-native";

import type { SwapBlend } from "./swapFade";
import { HuggedSwapLayers, SwapGround, SwapLayers, useSwap, type SwapAlign } from "./swapLayers";

/**
 * Text or a control traded for another in its place, each time [swapKey] changes: the old one goes
 * as [children] come, and what lands is what came, mounted once. Until its first change it draws
 * [children] alone, with no view of its own and nothing animated, so a row pays little to mount it.
 * A key that only counts on ("12 of 80") fades once and then changes plainly. Pass null children to
 * hide them.
 *
 * The old content is drawn again to leave, so it isn't for pictures, fields or lists: `Crossfade`
 * and `MotionSlot` keep theirs mounted.
 */
export function MotionSwap({
  swapKey,
  shape,
  blend,
  owner,
  align,
  hug = false,
  wraps = false,
  style,
  children,
}: {
  swapKey: string | undefined;
  /** What it says or draws, apart from its ink: with the same one, only the ink fades. */
  shape?: string | undefined;
  /** How it takes over, when the old content isn't of another shape (`SwapBlend`). */
  blend?: SwapBlend | undefined;
  /** Whose content this is, in a recycled row: another's shows at once. */
  owner?: string | number | undefined;
  /** The side both contents keep to. */
  align?: SwapAlign | undefined;
  /** The box takes its content's width (a button's label): ease from one to the other. */
  hug?: boolean | undefined;
  /** Text of more than one line, as wide as its parent. */
  wraps?: boolean | undefined;
  /** What the content asks of the row it's in (`flexShrink`), while a box is around it. */
  style?: StyleProp<ViewStyle>;
  children?: ReactNode;
}) {
  const swap = useSwap({
    marks: [swapKey, shape],
    owner,
    node: children,
    blend: ([, before]) =>
      blend ?? (shape !== undefined && before === shape ? "covers" : "handsOver"),
  });
  if (swap.id === 0) return <>{children}</>;
  if (hug)
    return (
      <HuggedSwapLayers swap={swap} align={align} style={style}>
        {children}
      </HuggedSwapLayers>
    );
  return (
    <SwapLayers swap={swap} laid={wraps ? "block" : "inline"} align={align} style={style}>
      {children}
    </SwapLayers>
  );
}

const uncovers = (): SwapBlend => "uncovers";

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
  const swap = useSwap({
    marks: [swapKey],
    owner: undefined,
    node: <View style={{ flex: 1, borderRadius: radius, backgroundColor: color }} />,
    blend: uncovers,
  });
  return swap.copies.length === 0 ? null : <SwapGround swap={swap} />;
}
