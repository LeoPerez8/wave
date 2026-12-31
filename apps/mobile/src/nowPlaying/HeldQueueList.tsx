import {
  createContext,
  createElement,
  use,
  useSyncExternalStore,
  type ReactElement,
  type ReactNode,
} from "react";
import type { ScrollViewProps } from "react-native";
import Animated, { useAnimatedStyle, type SharedValue } from "react-native-reanimated";

import { heldAnimatedListScroll } from "@/motion/HeldScrollLock";

import type { QueueHold } from "./queueHold";

const Held = createContext<QueueHold["held"] | null>(null);
const never = () => () => {};
const useHeld = (held: QueueHold["held"] | null) =>
  useSyncExternalStore(held?.subscribe ?? never, () => held?.get() ?? false);

/**
 * The Queue's list as one view, which a reorder far down it fades by [whole] and which takes no
 * touch while it is [held]. Only this and the scroll view draw again as it is held: a finger
 * already on the list stops scrolling it too.
 */
export function HeldQueueList({
  held,
  whole,
  children,
}: {
  held: QueueHold["held"];
  whole: SharedValue<number>;
  children: ReactNode;
}) {
  const still = useHeld(held);
  const fading = useAnimatedStyle(() => ({ opacity: whole.get() }));
  return (
    <Animated.View
      // The sticky bar stands over the rows, which would show through it on the way.
      needsOffscreenAlphaCompositing
      pointerEvents={still ? "none" : "auto"}
      style={[{ flex: 1 }, fading]}
    >
      <Held value={held}>{children}</Held>
    </Animated.View>
  );
}

function QueueScroll(props: ScrollViewProps) {
  const still = useHeld(use(Held));
  return heldAnimatedListScroll(still ? { ...props, scrollEnabled: false } : props);
}

/** The Queue list's `renderScrollComponent`. */
export const queueListScroll = (props: ScrollViewProps): ReactElement<ScrollViewProps> =>
  createElement(QueueScroll, props);
