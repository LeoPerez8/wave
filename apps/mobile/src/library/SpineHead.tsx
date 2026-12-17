import type { ReactNode } from "react";
import { View } from "react-native";

import type { Spine } from "./useSpine";

/**
 * The head of a list with an A–Z [spine] (find, count line, sort, Play/Shuffle). It spans the
 * list to the page margin, as the list does (only rows step in for the spine, `SpineRow`), and
 * tells the spine its height, so the spine starts under it (#2384).
 */
export function SpineHead({ spine, children }: { spine: Spine; children: ReactNode }) {
  return <View onLayout={spine.onHeadLayout}>{children}</View>;
}

/**
 * A row of a list with an A–Z spine, ending [inset] dp in from the page margin clear of the
 * spine's touch target (`Spine.rowInset`, 0 while the spine is hidden). The list spans to the
 * margin rather than padding every row, since Android gives a touch only to a view inside its
 * parent: a head reaching past the list's padding would lose its sort button's taps.
 */
export function SpineRow({ inset, children }: { inset: number; children: ReactNode }) {
  return inset === 0 ? children : <View style={{ marginRight: inset }}>{children}</View>;
}
