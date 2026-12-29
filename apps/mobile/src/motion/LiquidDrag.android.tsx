import { createAnimatedComponent, useAnimatedProps } from "react-native-reanimated";
import { LiquidHost } from "./LiquidHost.android";
import type { DragProps } from "./LiquidDrag";
const Surface = createAnimatedComponent(LiquidHost);
export function LiquidDrag({ children, progress, speed, focus, step }: DragProps) {
  const animatedProps = useAnimatedProps(() => ({
    dragAmount: Math.max(0, step * progress.get()),
    dragSpeed: step * speed.get(),
    dragFocus: focus.get(),
  }));
  return (
    <Surface
      animatedProps={animatedProps}
      direct
      direction={step < 0 ? "right" : "left"}
      durationMs={630}
    >
      {children}
    </Surface>
  );
}
