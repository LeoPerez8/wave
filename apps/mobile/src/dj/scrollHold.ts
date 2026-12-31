/** Android says a drag ended a moment before, or after, it says the list flies on. */
const FLING_WITHIN_MS = 60;

/**
 * Work that would move the grid waits while a finger, or the fling it left, scrolls it, and then
 * runs in the order it came.
 */
export const createScrollHold = () => {
  let finger = false;
  let flying = false;
  let resting: ReturnType<typeof setTimeout> | undefined;
  let waiting: (() => void)[] = [];
  const settle = (): void => {
    if (finger || flying) return;
    const ready = waiting;
    waiting = [];
    for (const work of ready) work();
  };
  return {
    run: (work: () => void): void => {
      waiting.push(work);
      if (resting === undefined) settle();
    },
    /** The grid left the screen, whose end of scroll may never be heard. */
    release: (): void => {
      finger = false;
      flying = false;
      clearTimeout(resting);
      resting = undefined;
      settle();
    },
    handlers: {
      onScrollBeginDrag: (): void => {
        clearTimeout(resting);
        resting = undefined;
        finger = true;
        flying = false;
      },
      onScrollEndDrag: (): void => {
        finger = false;
        clearTimeout(resting);
        resting = setTimeout(() => {
          resting = undefined;
          settle();
        }, FLING_WITHIN_MS);
      },
      onMomentumScrollBegin: (): void => {
        flying = true;
      },
      onMomentumScrollEnd: (): void => {
        flying = false;
        if (resting === undefined) settle();
      },
    },
  };
};
