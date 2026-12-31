import {
  createContext,
  createElement,
  use,
  useSyncExternalStore,
  type ReactElement,
  type ReactNode,
} from "react";
import { View, type ScrollViewProps } from "react-native";

import { heldAnimatedListScroll } from "@/motion/HeldScrollLock";

import type { QueueHold } from "./queueHold";

const Held = createContext<QueueHold["held"] | null>(null);
const never = () => () => {};
const useHeld = (held: QueueHold["held"] | null) =>
  useSyncExternalStore(held?.subscribe ?? never, () => held?.get() ?? false);

/**
 * The Queue's list, which takes no touch while it is [held]. Only this and the scroll view draw again as it is held: a finger
 * already on the list stops scrolling it too.
 */
export function HeldQueueList({
  held,
  children,
}: {
  held: QueueHold["held"];
  children: ReactNode;
}) {
  const still = useHeld(held);
  return (
    <View className="flex-1" pointerEvents={still ? "none" : "auto"}>
      <Held value={held}>{children}</Held>
    </View>
  );
}

function QueueScroll(props: ScrollViewProps) {
  const still = useHeld(use(Held));
  return heldAnimatedListScroll(still ? { ...props, scrollEnabled: false } : props);
}

/** The Queue list's `renderScrollComponent`. */
export const queueListScroll = (props: ScrollViewProps): ReactElement<ScrollViewProps> =>
  createElement(QueueScroll, props);
