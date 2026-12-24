import {
  createElement,
  useEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
  type ComponentPropsWithRef,
  type ComponentType,
  type ElementType,
  type ReactElement,
} from "react";
import {
  Animated as NativeAnimated,
  ScrollView,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ScrollViewProps,
} from "react-native";
import Animated from "react-native-reanimated";

import { countInteraction } from "@/lib/interactionCounts";

import { heldTouchStart, subscribeHeldTouch } from "./heldTouchState";
import { traceLongPress } from "./longPressTrace";

/**
 * Scroll views that stop scrolling while a long-pressed finger is held, so sliding onto a menu
 * entry doesn't scroll the list underneath (and take the touch away from the menu).
 *
 * The lock lives in the scroll view, not in the list or page that draws it (#1560). When a
 * press fires, only these views re-render: their children are the elements their parent drew
 * last, so React skips them, and no list, row or page re-renders. On the Xiaomi every list on
 * screen re-rendering (and a recycled list re-laying its cells) was about 330 ms of JS before
 * the menu's first commit. A view's own `scrollEnabled={false}` still wins.
 */
const useScrollFree = (): boolean => {
  const free = useSyncExternalStore(subscribeHeldTouch, () => heldTouchStart() === null);
  const previous = useRef(free);
  useEffect(() => {
    if (previous.current !== free)
      traceLongPress(0, "list-scroll-prop-committed", `enabled=${free}`);
    previous.current = free;
  }, [free]);
  return free;
};

/** A drag of the finger scrolls: counted once as it begins, never per frame (#2786). */
const countScroll = (): void => countInteraction("scroll");

const lockedWhileHeld = <C extends ElementType>(Scroll: C, name: string) => {
  function Locked(props: ComponentPropsWithRef<C>): ReactElement {
    const free = useScrollFree();
    const { scrollEnabled: own, onScrollBeginDrag: began } = props as Pick<
      ScrollViewProps,
      "scrollEnabled" | "onScrollBeginDrag"
    >;
    const onScrollBeginDrag = useMemo(
      () =>
        began === undefined
          ? countScroll
          : (event: NativeSyntheticEvent<NativeScrollEvent>) => {
              countScroll();
              began(event);
            },
      [began],
    );
    return createElement(Scroll as ComponentType<ScrollViewProps>, {
      ...(props as object),
      scrollEnabled: free && own !== false,
      onScrollBeginDrag,
    });
  }
  Locked.displayName = name;
  return Locked;
};

/** React Native's `ScrollView`, locked while a finger is held. */
export const HeldScrollView = lockedWhileHeld(ScrollView, "HeldScrollView");

/** Reanimated's `Animated.ScrollView`, locked while a finger is held. */
export const HeldAnimatedScrollView = lockedWhileHeld(
  Animated.ScrollView,
  "HeldAnimatedScrollView",
);

/** Legend List's own scroll view (React Native's `Animated.ScrollView`), locked. */
const HeldLegendScrollView = lockedWhileHeld(NativeAnimated.ScrollView, "HeldLegendScrollView");

/** A `LegendList`'s `renderScrollComponent`: its scroll view, locked while a finger is held. */
export const heldListScroll = (props: ScrollViewProps): ReactElement<ScrollViewProps> =>
  createElement(HeldLegendScrollView as ComponentType<ScrollViewProps>, props);

/** An `AnimatedLegendList`'s `renderScrollComponent`: Reanimated's scroll view, locked. */
export const heldAnimatedListScroll = (props: ScrollViewProps): ReactElement<ScrollViewProps> =>
  createElement(HeldAnimatedScrollView as ComponentType<ScrollViewProps>, props);
