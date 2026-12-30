import { NavigationContext } from "expo-router/build/react-navigation/core/NavigationContext";
import { use, useEffect, type RefObject } from "react";

type Scrollable = {
  scrollToTop?: () => void;
  scrollTo?: (options: { y: number; animated: boolean }) => void;
  scrollToOffset?: (options: { offset: number; animated: boolean }) => void;
  scrollResponderScrollTo?: (options: { y: number; animated: boolean }) => void;
  getScrollResponder?: () => Scrollable;
  getNode?: () => Scrollable;
};

const scrollableOf = (current: Scrollable): Scrollable =>
  "scrollToTop" in current ||
  "scrollTo" in current ||
  "scrollToOffset" in current ||
  "scrollResponderScrollTo" in current
    ? current
    : (current.getScrollResponder?.() ?? current.getNode?.() ?? current);

const toTop = (list: Scrollable): void => {
  if (list.scrollToTop !== undefined) list.scrollToTop();
  else if (list.scrollTo !== undefined) list.scrollTo({ y: 0, animated: true });
  else if (list.scrollToOffset !== undefined) list.scrollToOffset({ offset: 0, animated: true });
  else list.scrollResponderScrollTo?.({ y: 0, animated: true });
};

/**
 * The tab bar's second tap scrolls [ref]'s list to the top, as expo-router's `useScrollToTop`
 * does, while its screen is focused and the first of its stack. That hook reads its navigator's
 * state as it renders, so every push onto the stack rendered the list under it again: the
 * Playlists grid on each playlist opened (#2399). This reads the state when the tap comes, and
 * does nothing outside a navigator.
 */
export const useTabScrollToTop = (ref: RefObject<unknown>, active = true): void => {
  const navigation = use(NavigationContext);
  useEffect(() => {
    // Outside a navigator (a preview, a test) there's no tab bar to tap.
    if (navigation === undefined || !active) return;
    const onTabPress = (event: { defaultPrevented?: boolean }) => {
      const focused = navigation.isFocused();
      const state = navigation.getState();
      // A tab's own list, or its stack's first screen: a re-tap pops the stack to it first.
      const first = state?.type === "tab" || state?.index === 0;
      // The next frame, once every listener has run and could have prevented it.
      requestAnimationFrame(() => {
        const current = ref.current as Scrollable | null;
        if (focused && first && current != null && event.defaultPrevented !== true)
          toTop(scrollableOf(current));
      });
    };
    const unsubscribes: (() => void)[] = [];
    for (let at: typeof navigation | undefined = navigation; at; at = at.getParent())
      // Only a tab navigator says `tabPress`; the others' listeners never hear one.
      unsubscribes.push(at.addListener("tabPress" as never, onTabPress as never));
    return () => {
      for (const unsubscribe of unsubscribes) unsubscribe();
    };
  }, [navigation, ref, active]);
};
