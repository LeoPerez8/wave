/**
 * What waits for a long press's menu to finish its entrance (#1675): a held row drops the screen
 * its resting finger preloaded only then, so nothing changes the navigator between the long press
 * and the menu's first frame. `Press` registers it under its key; the overlay host reports the
 * menu that press opened as entered. Kept free of React Native for the Node tests.
 */
const waiting = new Map<number, () => void>();

/** Runs [run] once the menu the `Press` known as [key] opened has entered; returns the cancel. */
export const afterHeldMenuEntered = (key: number, run: () => void): (() => void) => {
  waiting.set(key, run);
  return () => {
    if (waiting.get(key) === run) waiting.delete(key);
  };
};

/** The menu the `Press` known as [key] opened finished its entrance. */
export const heldMenuEntered = (key: number | undefined): void => {
  if (key === undefined) return;
  const run = waiting.get(key);
  waiting.delete(key);
  run?.();
};

/** The presses whose held menu hasn't entered yet: for tests. */
export const heldMenusWaiting = (): readonly number[] => [...waiting.keys()];
