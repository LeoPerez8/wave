import type { FingerDown } from "./fingerDown";

/** Scroll events this far apart mean the page is at rest. */
export const STAGE_REST_MS = 150;

/**
 * How far under the screen's foot a place counts as near it, in screens: enough for a fling to
 * find it filled, past the chrome's room that ends the scroll view's content with [reserved].
 */
const NEAR_SCREENS = 0.75;

/** What `onScroll` reads of a scroll view's event. */
interface ScrollEvent {
  readonly nativeEvent: {
    readonly contentOffset: { readonly y: number };
    readonly contentSize: { readonly height: number };
    readonly layoutMeasurement: { readonly height: number };
  };
}

/** Where a page's next section goes, as the page knows it. */
export interface StagePlace {
  /** Its estimated distance from the first section, for a page that hasn't scrolled yet. */
  readonly place: number;
  /** The room kept for it and every section after it, which ends the scroll view's content. */
  readonly reserved: number;
  readonly viewport: number;
}

/**
 * Holds a page's next section while the owner touches or scrolls it (#3443). Every hold ends by
 * itself: a touch whose lift goes unheard after `takeoverMs` (`FingerDown`), and a scroll once its
 * events stop, so no end of momentum has to be heard.
 */
export interface StageHold {
  readonly holds: (next: StagePlace) => boolean;
  /** Calls [listener] whenever `holds` may answer otherwise; returns the unsubscribe. */
  readonly subscribe: (listener: () => void) => () => void;
  /** The page's scroll view's. Once the page is whole it only notes where it is. */
  readonly onScroll: (event: ScrollEvent) => void;
}

export const createStageHold = ({
  finger,
  now,
  schedule,
}: {
  readonly finger: Pick<FingerDown, "isDown" | "subscribe">;
  readonly now: () => number;
  readonly schedule: (ms: number, run: () => void) => unknown;
}): StageHold => {
  let scroll: ScrollEvent["nativeEvent"] | undefined;
  let scrolledAt = 0;
  let scrolling = false;
  const listeners = new Set<() => void>();
  const tell = () => {
    for (const listener of listeners) listener();
  };
  const rest = () => {
    const left = scrolledAt + STAGE_REST_MS - now();
    if (left > 0) {
      schedule(left, rest);
      return;
    }
    scrolling = false;
    tell();
  };
  const near = ({ place, reserved, viewport }: StagePlace): boolean => {
    if (scroll === undefined) return place < viewport * (1 + NEAR_SCREENS);
    const { contentOffset, contentSize, layoutMeasurement } = scroll;
    const foot = contentOffset.y + layoutMeasurement.height;
    return contentSize.height - reserved < foot + layoutMeasurement.height * NEAR_SCREENS;
  };
  return {
    holds: (next) => (scrolling || finger.isDown()) && !near(next),
    subscribe: (listener) => {
      listeners.add(listener);
      const stop = finger.subscribe(listener);
      return () => {
        listeners.delete(listener);
        stop();
      };
    },
    onScroll: ({ nativeEvent }) => {
      scroll = nativeEvent;
      if (listeners.size === 0) return;
      scrolledAt = now();
      if (!scrolling) {
        scrolling = true;
        schedule(STAGE_REST_MS, rest);
      }
      tell();
    },
  };
};
