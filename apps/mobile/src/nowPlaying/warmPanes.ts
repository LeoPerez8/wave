/**
 * Keep the Queue and Related ready for a swipe once Now Playing settles open (#1380, #2247). Each
 * mounts in a turn of its own, the Queue first, so neither adds to the other's (#3451). A quick
 * reopen reuses them. A memory warning or the timeout after closing releases both.
 */

/** How long the panes outlive a close. */
export const WARM_AFTER_CLOSE_MS = 4000;

export type WarmPanesEvent =
  | { readonly type: "settled" }
  | { readonly type: "relatedTurn" }
  | { readonly type: "shown" }
  | { readonly type: "hidden" }
  | { readonly type: "cooled" }
  | { readonly type: "memoryWarning" };

/** The panes kept mounted out of sight. */
export interface WarmPanes {
  readonly queue: boolean;
  readonly related: boolean;
}

export const COLD_PANES: WarmPanes = { queue: false, related: false };

interface WarmPanesState {
  readonly panes: WarmPanes;
  readonly shown: boolean;
}

const stepWarmPanes = (state: WarmPanesState, event: WarmPanesEvent): WarmPanesState => {
  const { panes, shown } = state;
  switch (event.type) {
    case "settled":
      return { panes: panes.queue ? panes : { ...panes, queue: true }, shown: true };
    case "relatedTurn":
      return { panes: { ...panes, related: true }, shown };
    case "shown":
      return shown ? state : { panes, shown: true };
    case "hidden":
      return shown ? { panes, shown: false } : state;
    case "cooled":
    case "memoryWarning":
      return shown || !panes.queue ? state : { panes: COLD_PANES, shown };
  }
};

/**
 * Drives `stepWarmPanes` from the sheet: `shown` and `settled` as the sheet reports them. Calls
 * `changed` with each new set of panes. `free` runs Related's mount in a later free turn. It,
 * `schedule` and `onMemoryWarning` return their cancel.
 */
export const createWarmPanes = (deps: {
  readonly changed: (panes: WarmPanes) => void;
  readonly free: (run: () => void) => () => void;
  readonly schedule: (run: () => void, ms: number) => () => void;
  readonly onMemoryWarning: (listener: () => void) => () => void;
}) => {
  let state: WarmPanesState = { panes: COLD_PANES, shown: false };
  let cancelCooling: (() => void) | undefined;
  let cancelRelated: (() => void) | undefined;
  const send = (event: WarmPanesEvent): void => {
    const before = state;
    state = stepWarmPanes(before, event);
    if (event.type === "settled" && !state.panes.related) {
      cancelRelated ??= deps.free(() => {
        cancelRelated = undefined;
        send({ type: "relatedTurn" });
      });
    } else if (event.type === "hidden") {
      // Closed before its turn came, Related waits for the next settled open.
      cancelRelated?.();
      cancelRelated = undefined;
    }
    if (event.type === "hidden" && before.shown && state.panes.queue) {
      cancelCooling?.();
      cancelCooling = deps.schedule(() => {
        cancelCooling = undefined;
        send({ type: "cooled" });
      }, WARM_AFTER_CLOSE_MS);
    } else if (state.shown || !state.panes.queue) {
      cancelCooling?.();
      cancelCooling = undefined;
    }
    if (state.panes !== before.panes) deps.changed(state.panes);
  };
  const stopMemory = deps.onMemoryWarning(() => send({ type: "memoryWarning" }));
  return {
    send,
    panes: () => state.panes,
    dispose: () => {
      cancelCooling?.();
      cancelRelated?.();
      stopMemory();
    },
  };
};
