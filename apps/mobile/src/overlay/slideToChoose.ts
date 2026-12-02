import {
  moveSlide,
  slideEntry,
  slideTicks,
  startSlide,
  type OverlayRect,
  type SlidePoint,
} from "@wave/core";

import type { HeldTouchEvent } from "../motion/heldTouchState.ts";

/** Where a card's entries and the list holding them sit in the window. */
export interface SlideLayout {
  readonly entries: readonly (OverlayRect | undefined)[];
  readonly viewport?: OverlayRect | undefined;
}

/**
 * The held-touch event consumer used by menu cards; native measurements may finish later.
 * It measures the entries once, on the first event, and every later move reuses those places
 * (the list holds still while the finger is held, #1646). A measurement taken before the card
 * [settled] (still coming in, a little smaller) is taken once more on the first event after.
 */
export const createSlideToChoose = ({
  start,
  slop,
  measure,
  settled = () => true,
  active,
  highlight,
  tick,
  choose,
}: {
  start: SlidePoint;
  slop: number;
  measure: () => Promise<SlideLayout>;
  /** Whether the card stands where it stays: its entrance has ended. */
  settled?: () => boolean;
  active: () => boolean;
  /** The entry under the finger, with the places it was found among. */
  highlight: (index: number | undefined, layout: SlideLayout) => void;
  tick: () => void;
  choose: (index: number) => void;
}) => {
  let slide = startSlide(start);
  let latest = 0;
  let ended = false;
  let under: number | undefined;
  let layout: { readonly places: Promise<SlideLayout>; readonly final: boolean } | undefined;
  const places = (): Promise<SlideLayout> => {
    if (layout === undefined || (!layout.final && settled())) {
      layout = { places: measure(), final: settled() };
    }
    return layout.places;
  };
  const none: SlideLayout = { entries: [] };

  const cancel = () => {
    ended = true;
    latest += 1;
    highlight(undefined, none);
  };

  return {
    cancel,
    handle: (event: HeldTouchEvent): void => {
      if (event.type === "cancel") {
        cancel();
        return;
      }
      if (ended) return;
      const ticket = ++latest;
      slide = moveSlide(slide, event.point, slop);
      const atEvent = slide;
      if (event.type === "release") {
        ended = true;
        highlight(undefined, none);
      }
      void places().then((measured) => {
        const { entries, viewport } = measured;
        if (ticket !== latest || !active()) return;
        const index = slideEntry(atEvent, event.point, entries, viewport);
        if (event.type === "move") {
          if (slideTicks(under, index)) tick();
          under = index;
          highlight(index, measured);
        } else if (index !== undefined) {
          choose(index);
        }
      });
    },
  };
};
