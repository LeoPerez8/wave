import { localDay } from "@wave/core";
import { AppState } from "react-native";

/**
 * Calls [changed] with the time each time the local day (Core's `localDay`) is another than
 * [since]'s: just after midnight, or as Wave comes back to the screen, since a timer stands still
 * while the phone sleeps. Returns how to stop.
 */
export const onLocalDay = (since: number, changed: (now: number) => void): (() => void) => {
  let day = localDay(since);
  let midnight: ReturnType<typeof setTimeout> | undefined;
  const check = (): void => {
    const now = Date.now();
    clearTimeout(midnight);
    midnight = setTimeout(check, new Date(now).setHours(24, 0, 1, 0) - now);
    if (localDay(now) === day) return;
    day = localDay(now);
    changed(now);
  };
  const foreground = AppState.addEventListener("change", (state) => {
    if (state === "active") check();
  });
  check();
  return () => {
    clearTimeout(midnight);
    foreground.remove();
  };
};
