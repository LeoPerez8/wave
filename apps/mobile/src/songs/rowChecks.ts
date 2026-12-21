import { createContext, useContext, useSyncExternalStore } from "react";

/**
 * Each song row's check while its list is selecting, read by the row itself (#2488). A list
 * publishes a new answer as its selection changes and only rows whose check flipped render
 * again. Without this, every row of the list rendered on every change, since the selection was
 * the list's `extraData`. A drag-select changes it once per row the finger passes.
 */
export interface RowChecks {
  readonly subscribe: (listener: () => void) => () => void;
  /** [rowKey]'s check now; undefined for a row the list doesn't know. */
  readonly checked: (rowKey: string) => boolean | undefined;
  /** The list's answer from now on; tells the rows. */
  readonly publish: (checked: (rowKey: string) => boolean | undefined) => void;
}

const UNKNOWN = (): undefined => undefined;

export const createRowChecks = (): RowChecks => {
  let read: (rowKey: string) => boolean | undefined = UNKNOWN;
  const listeners = new Set<() => void>();
  return {
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    checked: (rowKey) => read(rowKey),
    publish: (checked) => {
      if (checked === read) return;
      read = checked;
      for (const listener of listeners) listener();
    },
  };
};

const NO_CHECKS: RowChecks = {
  subscribe: () => UNKNOWN,
  checked: UNKNOWN,
  publish: UNKNOWN,
};

/** The selecting list's checks, given by `SongList` around its rows. */
export const RowChecksContext = createContext<RowChecks>(NO_CHECKS);

/**
 * [rowKey]'s check as its list publishes it, or [given] (the row's own prop) outside such a
 * list, or for a row it doesn't know.
 */
export const useRowChecked = (rowKey: string, given: boolean | undefined): boolean | undefined => {
  const checks = useContext(RowChecksContext);
  const live = useSyncExternalStore(checks.subscribe, () => checks.checked(rowKey));
  return live ?? given;
};
