import { createAnimatedComponent, useAnimatedProps } from "react-native-reanimated";
import { LiquidHost } from "./LiquidHost.android";
import type { DragProps } from "./LiquidDrag";
import { ORBIT_DURATION } from "./Liquid";
const Surface = createAnimatedComponent(LiquidHost);
export function LiquidDrag({ children, elapsed, target, progress, speed, focus, step }: DragProps) {
  const animatedProps = useAnimatedProps(() => {
    const t = elapsed.get();
    const start = progress.get();
    const delta = target.get() - start;
    return {
      dragAmount: Math.max(0, step * (start + delta * t * t * (3 - 2 * t))),
      dragSpeed: step * (1 - t) * (speed.get() + 6 * t * delta),
      dragFocus: focus.get(),
    };
  });
  return (
    <Surface
      animatedProps={animatedProps}
      durationMs={ORBIT_DURATION}
      direct
      direction={step < 0 ? "right" : "left"}
    >
      {children}
    </Surface>
  );
}
