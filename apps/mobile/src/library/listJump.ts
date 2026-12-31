/** What a jump needs of a list: its own jump, and the native scroll view it moves. */
interface JumpingList {
  readonly scrollToIndex: (to: { index: number; animated: false }) => unknown;
  readonly getNativeScrollRef: () => unknown;
}

/** How many jumps each scroll view was sent on; one that another has overtaken doesn't move it. */
const jumps = new WeakMap<object, number>();

/**
 * Takes [list] to row [index] at once, its rows with it. The list tells its scroll view to move
 * before React has drawn the rows it moves to, and Android may show a frame or more of the empty
 * place between the two (#3358). Here the view hears of the move right after those rows, and
 * Wave's patch keeps the rows it leaves until Android has moved.
 *
 * A view's first jump waits one frame more: Android has yet to make the views of those rows, and
 * runs a move before the views made with it. Later jumps reuse them.
 */
export const jumpWithRows = (list: JumpingList, index: number): void => {
  const view = list.getNativeScrollRef() as { scrollTo: (...to: unknown[]) => void } | null;
  const scrollTo = view?.scrollTo;
  if (view == null || scrollTo === undefined) {
    void list.scrollToIndex({ index, animated: false });
    return;
  }
  const jump = (jumps.get(view) ?? 0) + 1;
  jumps.set(view, jump);
  view.scrollTo = (...to) => {
    const move = () => {
      if (jumps.get(view) === jump) scrollTo.apply(view, to);
    };
    // React draws a store's change in the microtask it queued as the store changed: this one is
    // later.
    if (jump > 1) queueMicrotask(move);
    else requestAnimationFrame(move);
  };
  try {
    void list.scrollToIndex({ index, animated: false });
  } finally {
    view.scrollTo = scrollTo;
  }
};

/** Reads the rows round a place, then calls back: `prepare` of the pages a list is read in. */
export type PrepareRows = (index: number, ready: () => void) => void;

/**
 * Takes [list] to row [index] once [prepare] has read the rows there, and says when it has
 * [landed]. What is on screen stays until then: a song never shows without its text (#3358). A
 * place chosen meanwhile takes this one's.
 */
export const goWithRows = (
  list: { readonly current: JumpingList | null },
  index: number,
  prepare: PrepareRows | undefined,
  landed: (() => void) | undefined,
): void => {
  const go = () => {
    // A jump, not an animated scroll: scrolling through thousands of rows on
    // the way would render each of them and trail the finger.
    if (list.current !== null) jumpWithRows(list.current, index);
    landed?.();
  };
  if (prepare === undefined) go();
  else prepare(index, go);
};
