import type { ScrollView } from "react-native";
import type { AnimatedRef } from "react-native-reanimated";

/** What a native list says of its scroll: a finger moves it, it moves on its own, or it rests. */
export type NativeScrollState = "dragging" | "settling" | "idle";

/**
 * Has [onScrollEvent] (a `useEvent` of the scroll and its drags) follow the list at [scrollRef],
 * until the returned call. The canvas hears its browser through [_scrollState] instead.
 */
export const followOwnerScroll = (
  scrollRef: AnimatedRef<ScrollView>,
  onScrollEvent: unknown,
  _scrollState: (state: NativeScrollState) => void,
): (() => void) => {
  const stopObserving = scrollRef.observe((tag) => {
    if (tag === null) return;
    const handler = registeredHandler(onScrollEvent);
    handler?.registerForEvents(tag);
    return () => handler?.unregisterFromEvents(tag);
  });
  return () => stopObserving?.();
};

/** What `useEvent` returns holds this, as `useScrollOffset` reads it; its type doesn't say so. */
type EventRegistration = {
  registerForEvents(tag: number): void;
  unregisterFromEvents(tag: number): void;
};

const registeredHandler = (event: unknown): EventRegistration | null => {
  if (typeof event !== "object" && typeof event !== "function") return null;
  if (event === null || !("workletEventHandler" in event)) return null;
  const handler = event.workletEventHandler;
  return typeof handler === "object" &&
    handler !== null &&
    "registerForEvents" in handler &&
    typeof handler.registerForEvents === "function" &&
    "unregisterFromEvents" in handler &&
    typeof handler.unregisterFromEvents === "function"
    ? (handler as EventRegistration)
    : null;
};
