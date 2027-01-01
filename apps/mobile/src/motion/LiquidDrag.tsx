import type { ReactNode } from "react";
import type { SharedValue } from "react-native-reanimated";

export interface DragProps {
  elapsed: SharedValue<number>;
  target: SharedValue<number>;
  progress: SharedValue<number>;
  speed: SharedValue<number>;
  focus: SharedValue<number>;
  /** The page a finger last dragged: once [page] is another, the drag is over. */
  dragged: SharedValue<number>;
  page: number;
  /** React slots move only on a completed slide. A tap replaces the person within its slot. */
  slot: number;
  /** The pages on each side, mounted and unseen until a drag draws one. */
  before: ReactNode;
  after: ReactNode;
  /** The page in place. */
  children: ReactNode;
}

export function LiquidDrag({ children }: DragProps) {
  return children;
}
