import { restingStill, type TouchPoint } from "@wave/core";
import {
  createContext,
  createElement,
  use,
  useRef,
  useSyncExternalStore,
  type ReactElement,
  type ReactNode,
} from "react";
import { View, type GestureResponderEvent, type ScrollViewProps } from "react-native";

import { heldAnimatedListScroll } from "@/motion/HeldScrollLock";
import { Press } from "@/motion/Press";
import { pointOf } from "@/motion/restIntent";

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
 * already on the list stops scrolling it too. No scroll can take the touch from that view, so a
 * finger that slides past the touch slop ends its own tap: it meant to scroll.
 *
 * [onNoFinger]: no finger is on the list's own rows, told before the row a first one lands on hears
 * it, and after the press that the last one ends.
 */
export function HeldQueueList({
  held,
  onTouch,
  onPress,
  onLongPress,
  onNoFinger,
  children,
}: {
  held: QueueHold<never>["held"];
  onTouch: (touch: HeldTouch) => void;
  onPress: () => void;
  onLongPress: () => void;
  onNoFinger: () => void;
  children: ReactNode;
}) {
  const still = useHeld(held);
  const width = useRef(0);
  const down = useRef<TouchPoint | undefined>(undefined);
  const slid = useRef(false);
  const follow = (event: GestureResponderEvent) => {
    const at = pointOf(event);
    if (down.current && at && !restingStill(down.current, at)) slid.current = true;
  };
  return (
    <>
      <View
        className="flex-1"
        pointerEvents={still ? "none" : "auto"}
        onTouchStartCapture={({ nativeEvent }) => {
          if (nativeEvent.touches.length <= 1) onNoFinger();
        }}
        onTouchEnd={({ nativeEvent }) => {
          if (nativeEvent.touches.length === 0) onNoFinger();
        }}
        onTouchCancel={onNoFinger}
      >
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
        onTouchStart={(event) => {
          down.current = pointOf(event);
          slid.current = false;
        }}
        onTouchMove={follow}
        onPressIn={({ nativeEvent }) =>
          onTouch({ x: nativeEvent.locationX, y: nativeEvent.locationY, width: width.current })
        }
        onPress={(event) => {
          // The lift can be the first to tell how far the finger went, and the touch's own end
          // comes after this.
          follow(event);
          if (!slid.current) onPress();
        }}
        onLongPress={() => {
          if (!slid.current) onLongPress();
        }}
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
