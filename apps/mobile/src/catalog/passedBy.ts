import { useCallback, useLayoutEffect, useRef, useSyncExternalStore } from "react";

import { listPassing } from "./spineScrub";

/** What an `Artwork` is given in a row passed by, to ask for no cover. */
export const NO_COVER = { uri: undefined, identity: undefined } as const;

/**
 * Whether [owner]'s row is only passed by, under a finger on its list's index: it then draws no
 * picture, and loads it once the list stops. A row that was there before the finger moved keeps
 * its own, and isn't rendered as the finger comes or goes.
 */
export const usePassedBy = (owner: string): boolean => {
  const drawn = useRef<string | undefined>(undefined);
  const passed = useSyncExternalStore(
    listPassing.subscribe,
    useCallback(() => listPassing.get() && drawn.current !== owner, [owner]),
  );
  useLayoutEffect(() => {
    if (!listPassing.get()) drawn.current = owner;
  }, [owner, passed]);
  return passed;
};
