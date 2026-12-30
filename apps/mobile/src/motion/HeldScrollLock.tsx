import {
  createElement,
  useEffect,
  useCallback,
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
  findNodeHandle,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ScrollViewProps,
} from "react-native";
import Animated from "react-native-reanimated";

import { beginScroll, endScroll } from "@/lib/interactionCounts";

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

const lockedWhileHeld = <C extends ElementType>(Scroll: C, name: string) => {
  function Locked(props: ComponentPropsWithRef<C>): ReactElement {
    const free = useScrollFree();
    const {
      scrollEnabled: own,
      onScrollBeginDrag: began,
      onMomentumScrollEnd: ended,
    } = props as ScrollViewProps;
    const drag = useRef(0);
    useEffect(() => () => endScroll(drag.current), []);
    const onScrollBeginDrag = useCallback(
      (event: NativeSyntheticEvent<NativeScrollEvent>) => {
        drag.current = beginScroll(
          event.currentTarget == null ? null : (findNodeHandle(event.currentTarget) ?? null),
        );
        began?.(event);
      },
      [began],
    );
    const onMomentumScrollEnd = useCallback(
      (event: NativeSyntheticEvent<NativeScrollEvent>) => {
        endScroll(drag.current);
        ended?.(event);
      },
      [ended],
    );
    const View = Scroll as ComponentType<ScrollViewProps>;
    return (
      <View
        {...(props as object)}
        scrollEnabled={free && own !== false}
        onScrollBeginDrag={onScrollBeginDrag}
        onMomentumScrollEnd={onMomentumScrollEnd}
      />
    );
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
