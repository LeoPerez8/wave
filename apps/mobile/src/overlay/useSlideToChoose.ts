import { MOTION_MS, RADIUS } from "@wave/core";
import * as Haptics from "expo-haptics";
import {
  createElement,
  useContext,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  type ReactElement,
} from "react";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";

import { CELL } from "@/catalog/grid";
import { heldTouchStart, onHeldTouch } from "@/motion/heldTouch";
import { measureRect, type Measurable } from "@/motion/measureRect";
import { useThemeColor } from "@/theme/useThemeColor";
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

export interface LightSlideToChoose extends SlideTracking {
  /**
   * The highlight under the sliding finger: one view, moved on the UI thread. Render it as the
   * first child of the view [trackList] holds, which it is placed in.
   */
  readonly highlight: ReactElement;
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
 * reaches ([underFinger]); a long-press menu's list uses
 * `useLightSlideToChoose`, which doesn't.
 */
export function useSlideToChoose(choose: (index: number) => void): SlideToChoose {
  const [underFinger, setUnderFinger] = useState<number | undefined>(undefined);
  const [highlight] = useState(() => (index: number | undefined) => setUnderFinger(index));
  return { underFinger, ...useSlideArming(choose, highlight) };
}

/** How much of the menu's ink the highlight washes the entry under the finger with. */
const HIGHLIGHT_WASH = 0.12;

/** Where the highlight sits in the list. */
interface HighlightPlace {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
  readonly radius: number;
}

const NOWHERE: HighlightPlace = { left: 0, top: 0, width: 0, height: 0, radius: RADIUS.none };

/**
 * The entry under the sliding finger, washed with the menu's ink: one view in the list, moved
 * onto the entry's measured rect ([place]) and shown, then faded out ([shown]), on the UI thread. It
 * doesn't render again while the finger moves.
 */
export function SlideHighlight({
  place,
  shown,
}: {
  place: SharedValue<HighlightPlace>;
  shown: SharedValue<number>;
}) {
  const ink = useThemeColor("foreground");
  const style = useAnimatedStyle(() => {
    const at = place.get();
    // Moved by a transform: Reanimated sends only what changed, and a move between entries of one
    // size changes no layout prop, so the UI thread draws it without laying the card out again.
    return {
      width: at.width,
      height: at.height,
      borderRadius: at.radius,
      opacity: shown.get() * HIGHLIGHT_WASH,
      transform: [{ translateX: at.left }, { translateY: at.top }],
    };
  });
  return createElement(Animated.View, {
    pointerEvents: "none",
    style: [{ position: "absolute", left: 0, top: 0, backgroundColor: ink }, style],
  });
}

/**
 * Slide to choose, as `useSlideToChoose`, for a long-press menu's list (#1646): the entry under
 * the finger is shown by one [highlight] view moved on the UI thread, so a slide renders no
 * entry. [radiusOf] gives the highlight's corners on entry `index`.
 */
export function useLightSlideToChoose(
  choose: (index: number) => void,
  radiusOf: (index: number) => number = () => CELL,
): LightSlideToChoose {
  const place = useSharedValue<HighlightPlace>(NOWHERE);
  const shown = useSharedValue(0);
  // The latest corners, read when the finger moves (not during render).
  const radius = useRef(radiusOf);
  useLayoutEffect(() => {
    radius.current = radiusOf;
  });
  const [highlight] = useState(() => {
    // Whether the highlight is showing, so leaving fades it once and a move shows it at once:
    // a fade on every entry reached is frames a weak phone draws one by one, late.
    let lit = false;
    // Where it was put last: a move within the same entry leaves it be.
    let at: { readonly index: number; readonly layout: SlideLayout } | undefined;
    return (index: number | undefined, layout: SlideLayout) => {
      const { entries, viewport } = layout;
      const rect = index === undefined ? undefined : entries[index];
      if (index === undefined || rect === undefined || viewport === undefined) {
        if (lit) shown.set(withTiming(0, { duration: MOTION_MS.tap }));
        lit = false;
        at = undefined;
        return;
      }
      if (at?.index === index && at.layout === layout) return;
      at = { index, layout };
      place.set({
        left: rect.left - viewport.left,
        top: rect.top - viewport.top,
        width: rect.right - rect.left,
        height: rect.bottom - rect.top,
        radius: radius.current(index),
      });
      if (!lit) shown.set(1);
      lit = true;
    };
  });
  const tracking = useSlideArming(choose, highlight);
  const [element] = useState(() => createElement(SlideHighlight, { place, shown }));
  return { ...tracking, highlight: element };
}
