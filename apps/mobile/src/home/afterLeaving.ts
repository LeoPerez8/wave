import type { ScreenSight } from "@/lib/sight";

/**
 * Runs [run] [ms] after the screen is left, so the navigation is over, and again on the return:
 * Android holds timers in the background, and what [run] reads may have changed meanwhile.
 * [run] must do nothing when nothing changed.
 * Gives the function that stops it.
 */
export const afterLeaving = (sight: ScreenSight, ms: number, run: () => void): (() => void) => {
  let waiting: ReturnType<typeof setTimeout> | undefined;
  const left = () => {
    waiting = undefined;
    run();
  };
  const stop = sight.subscribe(() => {
    clearTimeout(waiting);
    waiting = undefined;
    if (!sight.visible()) waiting = setTimeout(left, ms);
    else run();
  });
  return () => {
    stop();
    clearTimeout(waiting);
  };
};
