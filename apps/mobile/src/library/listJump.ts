/** What a list moved with its rows gives: the native scroll view it moves. */
export interface MovingList {
  readonly getNativeScrollRef: () => unknown;
  /** Wave's patch: its rows take their places at once for [ms] (a second), with no transition. */
  readonly holdItemTransitions?: (ms?: number) => void;
}

/** What a jump needs of a list: its own jump too. */
interface JumpingList extends MovingList {
  readonly scrollToIndex: (to: { index: number; animated: false }) => unknown;
}

/** Each scroll view's jumps: how many were asked for, as only the last moves it, and if any was drawn. */
const jumps = new WeakMap<object, { asked: number; drawn: boolean }>();

/** Has [list]'s rows take their places at once for a while, from its next commit on, and runs [then] after it. */
export const holdRows = (list: MovingList, then: () => void): void => {
  list.holdItemTransitions?.();
  // React draws a store's change in the microtask it queued as the store changed: each of these
  // is later than the change before it.
  queueMicrotask(then);
};

/** Starts a move of [list], in place of any before it; null when it has no scroll view to move. */
const startMove = (list: MovingList) => {
  const view = list.getNativeScrollRef() as { scrollTo: (...to: unknown[]) => void } | null;
  const scrollTo = view?.scrollTo;
  if (view == null || scrollTo === undefined) return null;
  const its = jumps.get(view) ?? { asked: 0, drawn: false };
  jumps.set(view, its);
  const jump = ++its.asked;
  const isLast = () => its.asked === jump;
  /** Lets [go] move the list: its scroll view follows once the rows there are drawn. */
  return (go: () => unknown): void => {
    if (!isLast()) return;
    const first = !its.drawn;
    its.drawn = true;
    view.scrollTo = (...to) => {
      const move = () => {
        if (isLast()) scrollTo.apply(view, to);
      };
      if (first) requestAnimationFrame(move);
      else queueMicrotask(move);
    };
    try {
      void go();
    } finally {
      view.scrollTo = scrollTo;
    }
  };
};

/**
 * Takes [list] to row [index] at once, its rows with it. The list tells its scroll view to move
 * before React has drawn the rows it moves to, and Android may show a frame or more of the empty
 * place between the two (#3358). Here the view hears of the move right after those rows, and
 * Wave's patch keeps the rows it leaves until Android has moved.
 *
 * Cells with a transition come late to their new places, so they lose it first, a commit before
 * they move: Reanimated can count the moves of a commit before it hears what that commit changed.
 *
 * A view's first jump waits one frame more: Android has yet to make the views of those rows, and
 * runs a move before the views made with it. Later jumps reuse them.
 */
export const jumpWithRows = (list: JumpingList, index: number): void => {
  const go = () => list.scrollToIndex({ index, animated: false });
  const move = startMove(list);
  if (move === null) {
    void go();
    return;
  }
  holdRows(list, () => move(go));
};

/**
 * Takes [list] to [offset] with the rows that have just changed, from a layout effect: what was on
 * screen stays until Android shows the new rows there. It changed them through `holdRows`. False
 * when the list can only be told to move, which Android does apart from its rows.
 */
export const landWithRows = (
  list: MovingList & {
    /** Wave's patch: moves the list in the mount that brings its rows; false when it can't. */
    readonly landAt?: (offset: number) => boolean;
    readonly scrollToOffset: (to: { offset: number; animated: false }) => unknown;
  },
  offset: number,
): boolean => {
  // First, so a jump still on its way gives this one its place.
  const move = startMove(list);
  if (list.landAt?.(offset) === true) return true;
  const go = () => list.scrollToOffset({ offset, animated: false });
  if (move === null) void go();
  else move(go);
  return false;
};

/** Reads the rows round a place, then calls back: `prepare` of the pages a list is read in. */
export type PrepareRows = (index: number, ready: () => void) => void;

/** Runs what it is given once the list's order has settled (`useOrderFade`). */
export type WhenSettled = (run: () => void) => void;

/**
 * Takes [list] to row [index] once [prepare] has read the rows there, and says when it has
 * [landed]. What is on screen stays until then: a song never shows without its text (#3358). A
 * place chosen meanwhile takes this one's. [whenSettled] holds it while the list's order turns,
 * which may begin as the rows are read.
 */
export const goWithRows = (
  list: { readonly current: JumpingList | null },
  index: number,
  prepare: PrepareRows | undefined,
  landed: (() => void) | undefined,
  whenSettled: WhenSettled = (run) => run(),
): void => {
  const go = () => {
    // A jump, not an animated scroll: scrolling through thousands of rows on
    // the way would render each of them and trail the finger.
    if (list.current !== null) jumpWithRows(list.current, index);
    landed?.();
  };
  if (prepare === undefined) whenSettled(go);
  else whenSettled(() => prepare(index, () => whenSettled(go)));
};
