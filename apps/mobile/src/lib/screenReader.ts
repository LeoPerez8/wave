import { useSyncExternalStore } from "react";
import { AccessibilityInfo } from "react-native";

let on = false;
let following = false;
const listeners = new Set<() => void>();

const follow = (): void => {
  if (following) return;
  following = true;
  const apply = (reader: boolean): void => {
    if (reader === on) return;
    on = reader;
    for (const listener of listeners) listener();
  };
  AccessibilityInfo.addEventListener("screenReaderChanged", apply);
  AccessibilityInfo.isScreenReaderEnabled().then(apply, () => {});
};

const subscribe = (listener: () => void): (() => void) => {
  follow();
  listeners.add(listener);
  return () => listeners.delete(listener);
};

const screenReaderOn = (): boolean => on;

/**
 * Whether a screen reader (TalkBack) runs, as JS last heard: work only a screen reader uses, such
 * as moving its focus into a card, waits for it (#1642). Followed from the first subscriber on.
 */
export const useScreenReader = (): boolean => useSyncExternalStore(subscribe, screenReaderOn);
