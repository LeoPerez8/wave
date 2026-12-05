import { useDeferredValue } from "react";

/**
 * What the closed Now Playing follows, a render behind (#1547). Shown, it is [live]. Closed, a
 * change of [live] (a song change, a play or pause) first commits with the value as it was, so
 * the closed sheet's player doesn't render in the change's own commit; React then renders the new
 * value at a lower priority, interruptible, before the JS thread rests. Opening reads [live]
 * again, so the open's first JS commit shows the new song even if that render hadn't run.
 *
 * [live] must keep its identity while nothing in it changes (a `useMemo`), or it never settles.
 */
export const useClosedFollow = <T>(live: T, shown: boolean): T => {
  const behind = useDeferredValue(live);
  return shown ? live : behind;
};
