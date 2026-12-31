import {
  createContext,
  createElement,
  use,
  useRef,
  useSyncExternalStore,
  type ReactElement,
  type ReactNode,
} from "react";
import { View, type ScrollViewProps } from "react-native";

import { heldAnimatedListScroll } from "@/motion/HeldScrollLock";
import { Press } from "@/motion/Press";

import type { QueueHold } from "./queueHold";

const Held = createContext<QueueHold<never>["held"] | null>(null);
const never = () => () => {};
const useHeld = (held: QueueHold<never>["held"] | null) =>
  useSyncExternalStore(held?.subscribe ?? never, () => held?.get() ?? false);

/** Where a tap on the list held landed: how far across and down, and the list's width. */
export type HeldTouch = { readonly x: number; readonly y: number; readonly width: number };

/**
 * The Queue's list. While it is [held] none of its own rows takes a touch: they may be others than
 * the picture over them shows. A view over them does, and tells where the finger went down
 * ([onTouch]) and what it then did. Only this and the scroll view draw again as it is held: a finger
 * already on the list stops scrolling it too.
 */
export function HeldQueueList({
  held,
  onTouch,
  onPress,
  onLongPress,
  children,
}: {
  held: QueueHold<never>["held"];
  onTouch: (touch: HeldTouch) => void;
  onPress: () => void;
  onLongPress: () => void;
  children: ReactNode;
}) {
  const still = useHeld(held);
  const width = useRef(0);
  return (
    <>
      <View className="flex-1" pointerEvents={still ? "none" : "auto"}>
        <Held value={held}>{children}</Held>
      </View>
      {/* Always there: a finger that lifts after the hold still ends its tap. */}
      <Press
        accessible={false}
        importantForAccessibility="no"
        motion="none"
        menuHighlight={false}
        pointerEvents={still ? "auto" : "none"}
        className="absolute inset-0"
        onLayout={({ nativeEvent }) => {
          width.current = nativeEvent.layout.width;
        }}
        onPressIn={({ nativeEvent }) =>
          onTouch({ x: nativeEvent.locationX, y: nativeEvent.locationY, width: width.current })
        }
        onPress={onPress}
        onLongPress={onLongPress}
      >
        {null}
      </Press>
    </>
  );
}

function QueueScroll(props: ScrollViewProps) {
  const still = useHeld(use(Held));
  return heldAnimatedListScroll(still ? { ...props, scrollEnabled: false } : props);
}

/** The Queue list's `renderScrollComponent`. */
export const queueListScroll = (props: ScrollViewProps): ReactElement<ScrollViewProps> =>
  createElement(QueueScroll, props);
