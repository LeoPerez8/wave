import type { ReactNode } from "react";
import type { SharedValue } from "react-native-reanimated";

export interface DragProps {
  progress: SharedValue<number>;
  speed: SharedValue<number>;
  focus: SharedValue<number>;
  step: number;
  children: ReactNode;
}

export function LiquidDrag({ children }: DragProps) {
  return children;
}
