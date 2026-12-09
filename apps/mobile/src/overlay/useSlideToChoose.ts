import * as Haptics from "expo-haptics";
import { useContext, useEffect, useEffectEvent, useState } from "react";

import { CELL } from "@/catalog/grid";
import { heldTouchStart, onHeldTouch } from "@/motion/heldTouch";
import { measureRect, type Measurable } from "@/motion/measureRect";
import { captureOverlayTouch, hasOverlayEntered, OverlayId, whenOverlayOpens } from "./overlay";
import { createSlideToChoose, type SlideLayout } from "./slideToChoose";

/** How far the held finger must slide before it chooses anything (Android's touch slop). */
const SLOP = CELL;

/** Refs a card hands its entries and their list, for slide to choose to find them. */
interface SlideTracking {
  /** Ref callback for entry `index`'s outermost view. */
  readonly trackEntry: (index: number) => (node: Measurable | null) => void;
  /** Ref for the list holding the entries, where it scrolls inside the card. */
  readonly trackList: (node: Measurable | null) => void;
}

export interface SlideToChoose extends SlideTracking {
  /**
   * The entry lifting the held finger would run, by index, or undefined
   * (no finger held, it hasn't slid yet, or it's off every entry).
   */
  readonly underFinger: number | undefined;
}

/**
 * Arms slide to choose once the card opens: finds the entries through the refs it returns and
 * hands [highlight] the entry under the finger as it moves.
 */
function useSlideArming(
  choose: (index: number) => void,
  highlight: (index: number | undefined, layout: SlideLayout) => void,
): SlideTracking {
  const overlayId = useContext(OverlayId);
  const onChoose = useEffectEvent(choose);
  // The laid-out entries and their list, filled in by the ref callbacks.
  const [nodes] = useState(() => ({
    entries: new Map<number, Measurable>(),
    list: null as Measurable | null,
  }));

  const [refs] = useState(() => {
    const entryRefs = new Map<number, (node: Measurable | null) => void>();
    return {
      trackEntry: (index: number) => {
        let ref = entryRefs.get(index);
        if (ref === undefined) {
          ref = (node) => {
            if (node === null) nodes.entries.delete(index);
            else nodes.entries.set(index, node);
          };
          entryRefs.set(index, ref);
        }
        return ref;
      },
      trackList: (node: Measurable | null) => {
        nodes.list = node;
      },
    };
  });

  useEffect(() => {
    let stopSlide = (): void => {};
    // A card prepared during the hold (#1611) mounts its content before the row holds the
    // finger and opens it: the slide starts then, with the finger and the card as they are.
    const arm = (): void => {
      const start = heldTouchStart();
      if (start === null) return;
      const measure = async () => {
        const count = Math.max(-1, ...nodes.entries.keys()) + 1;
        const [viewport, ...rects] = await Promise.all([
          measureRect(nodes.list),
          ...Array.from({ length: count }, (_, index) => measureRect(nodes.entries.get(index))),
        ]);
        return { entries: rects, viewport };
      };
      const slide = createSlideToChoose({
        start,
        slop: SLOP,
        measure,
        settled: overlayId === undefined ? () => true : () => hasOverlayEntered(overlayId),
        active: overlayId === undefined ? () => true : captureOverlayTouch(overlayId),
        highlight,
        tick: () => void Haptics.selectionAsync(),
        choose: onChoose,
      });
      const unsubscribe = onHeldTouch((event) => {
        slide.handle(event);
        if (event.type !== "move") unsubscribe();
      });
      stopSlide = () => {
        unsubscribe();
        slide.cancel();
      };
    };
    let stopWaiting = (): void => {};
    if (overlayId === undefined) arm();
    else stopWaiting = whenOverlayOpens(overlayId, arm);

    return () => {
      stopWaiting();
      stopSlide();
    };
    // `highlight` is stable: each hook passes one made once.
  }, [nodes, overlayId, highlight]);

  return refs;
}

/**
 * Slide to choose, for a menu opened by a long-press: the finger still down
 * slides onto an entry (a selection tick as it moves onto each one), and
 * lifting it there calls `choose(index)`. Lifting it anywhere else (or
 * without sliding) leaves the menu open. Menus opened any other way (a tap, a
 * screen reader) see no held finger and work as before. The entries are
 * measured once per slide. The card re-renders with each entry the finger
 * reaches ([underFinger]). Shuffle's card and title cards use it; a long-press
 * menu's sheet doesn't: lifting the finger leaves it open to tap.
 */
export function useSlideToChoose(choose: (index: number) => void): SlideToChoose {
  const [underFinger, setUnderFinger] = useState<number | undefined>(undefined);
  const [highlight] = useState(() => (index: number | undefined) => setUnderFinger(index));
  return { underFinger, ...useSlideArming(choose, highlight) };
}
