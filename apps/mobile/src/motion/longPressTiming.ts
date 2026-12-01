/**
 * `Press`'s seam to the timing adapter for long-press menus (#1555). `lib/timing` registers itself
 * as it loads; `Press` stays free of its native imports, and a test or preview without it times
 * nothing.
 */
interface LongPressTiming {
  /** The long press of the `Press` known as [key] passed its hold; its handler is about to run. */
  readonly begin: (key: number, touchAt: number, delayMs: number) => void;
  /** It opened no menu, or was called off. */
  readonly cancel: (key: number) => void;
  /** The UI thread showed the veil of the menu it prepared during the hold, at [atMs] (#1611). */
  readonly veil: (key: number, atMs: number) => void;
  /** The UI thread showed that menu's card, at [atMs]: its first frame. */
  readonly card: (key: number, atMs: number) => void;
}

let timing: LongPressTiming | null = null;

export const setLongPressTiming = (next: LongPressTiming): void => {
  timing = next;
};
export const beginLongPressTiming = (key: number, touchAt: number, delayMs: number): void =>
  timing?.begin(key, touchAt, delayMs);
export const cancelLongPressTiming = (key: number): void => timing?.cancel(key);
export const veilLongPressTiming = (key: number, atMs: number): void => timing?.veil(key, atMs);
export const cardLongPressTiming = (key: number, atMs: number): void => timing?.card(key, atMs);
