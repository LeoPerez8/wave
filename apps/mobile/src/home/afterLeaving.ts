import type { ScreenSight } from "@/lib/sight";

/**
 * Runs [run] once per time the screen is left, [ms] after it goes, so the navigation is over.
 * Android holds timers in the background: a return that finds it still waiting runs it then.
 * Gives the function that stops it.
 */
export const afterLeaving = (sight: ScreenSight, ms: number, run: () => void): (() => void) => {
  let waiting: ReturnType<typeof setTimeout> | undefined;
  const left = () => {
    waiting = undefined;
    run();
  };
  const stop = sight.subscribe(() => {
    const pending = waiting !== undefined;
    clearTimeout(waiting);
    waiting = undefined;
    if (!sight.visible()) waiting = setTimeout(left, ms);
    else if (pending) run();
  });
  return () => {
    stop();
    clearTimeout(waiting);
  };
};
