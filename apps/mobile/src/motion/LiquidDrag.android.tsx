import type { ReactNode } from "react";
import { View } from "react-native";
import { createAnimatedComponent, useAnimatedProps } from "react-native-reanimated";

import { ORBIT_DURATION } from "./Liquid";
import type { DragProps } from "./LiquidDrag";
import { LiquidHost } from "./LiquidHost.android";

const Surface = createAnimatedComponent(LiquidHost);

/** One component for all three, so a page dragged into place goes on as it is. */
function Page({
  number,
  inPlace = false,
  children,
}: {
  number: number;
  inPlace?: boolean;
  children: ReactNode;
}) {
  return (
    <View
      // The surface finds its pages by this (LiquidPages.kt), wherever they are among its children.
      nativeID={`liquid-page:${number}`}
      collapsable={false}
      pointerEvents={inPlace ? "auto" : "none"}
      importantForAccessibility={inPlace ? "auto" : "no-hide-descendants"}
      style={inPlace ? undefined : BESIDE}
    >
      {children}
    </View>
  );
}
const BESIDE = { position: "absolute", left: 0, right: 0, top: 0 } as const;

export function LiquidDrag({
  children,
  before,
  after,
  page,
  slot,
  dragged,
  elapsed,
  target,
  progress,
  speed,
  focus,
}: DragProps) {
  const [previous, next] = [Boolean(before), Boolean(after)];
  const animatedProps = useAnimatedProps(() => {
    const t = elapsed.get();
    const start = progress.get();
    const delta = target.get() - start;
    const amount = start + delta * t * t * (3 - 2 * t);
    const shows = amount < 0 ? previous : next;
    return {
      dragPage: dragged.get(),
      dragAmount: shows ? amount : 0,
      dragSpeed: Math.sign(amount) * (1 - t) * (speed.get() + 6 * t * delta),
      dragFocus: focus.get(),
    };
  });
  return (
    <Surface animatedProps={animatedProps} durationMs={ORBIT_DURATION} direct page={page}>
      <Page key={slot - 1} number={page - 1}>
        {before}
      </Page>
      <Page key={slot} number={page} inPlace>
        {children}
      </Page>
      <Page key={slot + 1} number={page + 1}>
        {after}
      </Page>
    </Surface>
  );
}
