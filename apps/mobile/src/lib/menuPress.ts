/**
 * Whether a finger is down on a row that can open a long-press menu (#1652): from the row's touch
 * until the finger lifts, the press is called off, or its menu draws its first frame. Background
 * work waits meanwhile (`backgroundWork.ts`), so no job's slice lands between the touch and the
 * menu. `Press` reports it; a later veil can arm from the same press (#1648). Kept free of React
 * Native for the Node tests.
 */
export interface MenuPressDown {
  /** The `Press` the finger is on. */
  readonly key: number;
  /** The touch's native timestamp, as `Press` keeps it for the menu's timing. */
  readonly at: number;
}

export interface MenuPress {
  /** A finger went down at [at] on the row known as [key], which opens a long-press menu. */
  readonly down: (key: number, at: number) => void;
  /** That row's press ended: lifted, called off, or its menu drew its first frame. */
  readonly end: (key: number) => void;
  /** Every finger lifted, or Wave left the screen: no press is down. */
  readonly lifted: () => void;
  /** The press down now, or null. */
  readonly current: () => MenuPressDown | null;
  /** Calls [listener] each time a press goes down or ends; returns the unsubscribe. */
  readonly subscribe: (listener: () => void) => () => void;
}

export const createMenuPress = (): MenuPress => {
  let down: MenuPressDown | null = null;
  const listeners = new Set<() => void>();
  const set = (next: MenuPressDown | null): void => {
    if (down === next) return;
    down = next;
    for (const listener of listeners) listener();
  };
  return {
    down: (key, at) => set({ key, at }),
    end: (key) => {
      if (down?.key === key) set(null);
    },
    lifted: () => set(null),
    current: () => down,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
};

/** The app's one menu press. */
export const menuPress = createMenuPress();
