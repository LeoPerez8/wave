import { useLocalisation } from "@/localisation/localisation";
import {
  cardContentHeight,
  cardKeepsKeyboard,
  cardShowsHeading,
  veilRing,
  visibleHighlight,
  withOpacity,
  type OverlayRect,
  MOTION_MS,
  RADIUS,
} from "@wave/core";
import {
  startTransition,
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ComponentRef,
  type ReactNode,
} from "react";
import {
  AccessibilityInfo,
  BackHandler,
  Keyboard,
  Pressable,
  StyleSheet,
  View,
  useWindowDimensions,
} from "react-native";
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { scheduleOnRN, scheduleOnUI } from "react-native-worklets";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { CELL, grid } from "@/catalog/grid";
import { OnOverlayCard } from "@/catalog/Hairline";
import { BACKDROP, useFloatingChromeHeight } from "@/chrome/chrome";
import { Glass } from "@/glass/Glass";
import { PerfProfiler, useRenderCost } from "@/lib/renderCost";
import { useScreenReader } from "@/lib/screenReader";
import { timingBackPressed, timingMenuEntered, timingMenuShown } from "@/lib/timing";
import { useThemeColor } from "@/theme/useThemeColor";

import {
  closeOverlay,
  OverlayId,
  OverlayContentHeight,
  dismissOverlay,
  dismissTopOverlay,
  hostCards,
  onHostCardsChange,
  preparedCardCommitted,
  removeOverlay,
  overlayEntered,
  type HostCards,
  type OverlayEntry,
} from "./overlay";
import { CardHeadingContext } from "./CardHeading";
import { OverlayFlowContext } from "./flow";
import { useKeyboardHeight } from "./keyboard";
import { useOverlayCardFrame } from "./useOverlayCardFrame";
import { ToastHost } from "./ToastHost";
import { useEnterAndLeave } from "./useEnterAndLeave";

/** Inner padding of a dialog card; content lays out inside it. */
const OVERLAY_PADDING = { horizontal: CELL * 3, vertical: CELL * 2 } as const;

/** Cards never grow wider than this (landscape, tablets). */
const MAX_WIDTH = CELL * 56;

/**
 * The shortest an anchored card (a menu) shrinks to stay beside its row: a
 * few entries (or a heading and a couple) at the default text size; Core
 * scales it with larger text. With less room it covers the row instead.
 */
const MIN_ANCHORED_HEIGHT = CELL * 20;

/** The veil behind a card: the theme's scrim colour at a quarter strength. */
const SCRIM_OPACITY = 0.25;

/**
 * What a card was opened from stays clear of the veil, washed with the accent
 * at this strength so it stands out on any theme. The wash fills the clear hole
 * exactly, so no corner of a row's artwork pokes out.
 */
const ORIGIN_TINT_OPACITY = 0.16;

/**
 * Rounded corners of the veil's hole and the wash that fills it, square like the
 * row, unless the origin brings its own (the Library | Online toggle's pill).
 */
const ORIGIN_RADIUS = CELL;

/**
 * Hosts Wave's glass dialogs and its toast. Wrap the app's navigator with it:
 * the navigator becomes the backdrop the glass shows through, and the cards
 * and toast float above it in the same window. Android Back dismisses the top card.
 */
export function OverlayHost({
  children,
  floating = null,
}: {
  children: ReactNode;
  /**
   * Drawn over the screens, outside the backdrop so its glass shows them, and under the cards
   * and the toast: the floating preview bar while a Look is previewed (#1839).
   */
  floating?: ReactNode;
}) {
  const { entries, prepared } = useHostCards();
  const open = entries.some((entry) => !entry.closing);
  // Hiding the screens behind a card is for a screen reader only: without one, opening a menu
  // leaves the screens' views alone (#1642).
  const screenReader = useScreenReader();

  useEffect(() => {
    if (entries.length === 0) return undefined;
    // Screen handlers also dismiss the live top card through `addScreenBackHandler`.
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      timingBackPressed();
      return dismissTopOverlay();
    });
    return () => subscription.remove();
  }, [entries.length]);

  const frontmost = entries.findLast((entry) => !entry.closing);

  return (
    <>
      <View
        nativeID={BACKDROP.root}
        collapsable={false}
        style={{ flex: 1 }}
        importantForAccessibility={open && screenReader ? "no-hide-descendants" : "auto"}
      >
        {children}
      </View>
      {floating === null ? null : (
        // Hidden from a screen reader with the screens while a card is open.
        <View
          pointerEvents="box-none"
          style={StyleSheet.absoluteFill}
          importantForAccessibility={open && screenReader ? "no-hide-descendants" : "auto"}
        >
          {floating}
        </View>
      )}
      {/* One list, so a prepared card keeps its mount (and its rendered content) as it opens. */}
      {[...entries, ...(prepared === null ? [] : [prepared])].map((entry) => (
        <OverlayCard
          key={entry.id}
          entry={entry}
          hidden={entry === prepared}
          frontmost={entry === frontmost || entry === prepared}
          screenReader={screenReader}
        />
      ))}
      <ToastHost />
    </>
  );
}

/**
 * The host's cards. Opening a card prepared during a long press's hold before its content is
 * laid out renders in a transition (#1611), with that content's own background render.
 * Everything else renders at once.
 */
const useHostCards = (): HostCards => {
  const [cards, setCards] = useState(hostCards);
  useLayoutEffect(() => {
    const sync = (lazy: boolean): void => {
      const next = hostCards();
      if (lazy) startTransition(() => setCards(next));
      else setCards(next);
    };
    // A card opened between the first render and this subscription (a child's layout effect).
    // oxlint-disable-next-line react/set-state-in-effect -- catches up with the store once, as useSyncExternalStore would
    setCards((shown) => {
      const now = hostCards();
      return now.entries === shown.entries && now.prepared === shown.prepared ? shown : now;
    });
    return onHostCardsChange(sync);
  }, []);
  return cards;
};

const EASE = Easing.out(Easing.exp);

/**
 * The name a card's render goes by in Wave's log (#1641): a JS block spent rendering a menu says
 * "by rendering OverlayCard", and perf profiler builds count its commits under it.
 */
const CARD_RENDER_COST = "OverlayCard";

type Size = { readonly width: number; readonly height: number };
const sameSize = (known: Size | null, next: Size): boolean =>
  known !== null && known.width === next.width && known.height === next.height;

/**
 * One dimmed backdrop and its glass card, fading and growing in and out. A [hidden] card was
 * prepared during a long press's hold (#1611): it lays out unseen and untouchable, and the UI
 * thread shows its veil at the delay, and the card with it once laid out, before JS hears of it.
 */
function OverlayCard({
  entry,
  frontmost,
  hidden,
  screenReader,
}: {
  entry: OverlayEntry;
  frontmost: boolean;
  hidden: boolean;
  /** A screen reader runs: the card takes its focus as it opens. */
  screenReader: boolean;
}) {
  useRenderCost(CARD_RENDER_COST);
  const { strings } = useLocalisation();
  const window = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const searching = entry.search !== undefined;
  // Only a card someone types into follows the keyboard's height. Any other (a menu) closes an
  // open keyboard (one tap then runs an entry) and lays out as if it were gone (#1642).
  const keepsKeyboard = cardKeepsKeyboard({ align: entry.request.align, searching });
  const keyboardHeight = useKeyboardHeight(keepsKeyboard);
  const scrim = useThemeColor("scrim");
  const accent = useThemeColor("accent");
  const surface = useThemeColor("surface");
  const card = useRef<ComponentRef<typeof View>>(null);
  const layer = useRef<ComponentRef<typeof View>>(null);
  const [cardHeight, setCardHeight] = useState<number | null>(null);
  const measured = cardHeight !== null;
  const anchor = entry.request.anchor;
  const chromeBottom = useFloatingChromeHeight();
  const origin = {
    insets,
    chromeBottom,
    rect: entry.origin?.rect,
    onChrome: entry.origin?.onChrome ?? false,
  };
  // The veil's own size: the window, unless edge-to-edge drawing makes it taller.
  // The same size keeps its object (#1641): its layout reported again is no new render.
  const [veil, setVeil] = useState<Size | null>(null);
  // The size last set, so a layout reporting it again sets nothing: an updater returning the
  // same object would still render the card.
  const veilSet = useRef<Size | null>(null);
  const [placeVeil] = useState(() => (next: Size): void => {
    if (sameSize(veilSet.current, next)) return;
    veilSet.current = next;
    setVeil(next);
  });
  // What shows of the origin: never drawn over the floating chrome.
  const highlight = visibleHighlight({ window: veil ?? window, ...origin });
  const highlightRadius = entry.origin?.radius ?? ORIGIN_RADIUS;
  // The veil's hole is the inside of one view's border (Core's `veilRing`).
  const ring = veilRing(veil ?? window, highlight, highlightRadius);
  const veilColour = withOpacity(scrim, anchor !== undefined ? 0.55 : SCRIM_OPACITY);
  // Settled as the card opens, from the veil's frame like the highlight: its heading never
  // comes or goes under a sliding finger. Null until the veil is measured.
  const [settledHeading, setSettledHeading] = useState<boolean | null>(null);
  const showsHeading = settledHeading ?? highlight === undefined;
  // The window and origin as the card opens, which settle the heading.
  const [opening] = useState(() => ({ window, origin }));

  const placed0 = useOverlayCardFrame(
    {
      window,
      insets,
      margin: grid.margin,
      maxWidth: MAX_WIDTH,
      cardHeight: cardHeight ?? 0,
      // Anchored or centred, the card may draw over the floating chrome: only the system bars bound it.
      ...(anchor === undefined
        ? {}
        : { anchor: { rect: anchor, gap: CELL, minHeight: MIN_ANCHORED_HEIGHT } }),
      align: entry.request.align,
      searching,
      keyboard: keyboardHeight,
      // Large system text draws a menu's heading and entries taller: it needs more room by its row.
      textScale: window.fontScale,
    },
    entry.closing,
  );
  // Mock (option 3): a long press's menu docks to the bottom as a sheet, full width, as tall as
  // its entries up to near the top, scrolling past that; entries always run top to bottom.
  const sheet = anchor !== undefined;
  const sheetMax = window.height - insets.top - CELL * 6;
  const frame = sheet
    ? {
        left: 0,
        top: window.height - Math.min(cardHeight ?? 0, sheetMax),
        width: window.width,
        maxHeight: sheetMax,
        flow: "down" as const,
      }
    : placed0;

  // Only as the card opens: a card someone types into above it may bring the keyboard back.
  const [closeKeyboard] = useState(() => !keepsKeyboard && Keyboard.isVisible());
  useEffect(() => {
    if (closeKeyboard && !hidden) Keyboard.dismiss();
  }, [closeKeyboard, hidden]);

  // Fabric lays the card out before this runs and answers measurements synchronously, so
  // the hidden, unbounded first layout is read here and the card re-renders in place
  // before anything is drawn: no wait for `onLayout` to come back through JS.
  // The veil is read first: the heading it settles may change the card's height. When it
  // settles the heading the hidden layout drew, the card's height is read at once, so one
  // render places the card (#1560); otherwise it's read after the heading changes.
  const [drawnHeading] = useState(showsHeading);
  // A card prepared during a hold commits its veil and frame at once, and its content in a
  // background render after (#1611): the UI thread's timer runs from the first, whatever the
  // content costs. Its height is read once the content is in.
  const [deferContent] = useState(hidden);
  const contentIn = useDeferredValue(true, !deferContent);
  useLayoutEffect(() => {
    const size = layer.current;
    const measuredVeil =
      size != null && size.offsetWidth > 0 && size.offsetHeight > 0
        ? { width: size.offsetWidth, height: size.offsetHeight }
        : null;
    if (measuredVeil !== null) placeVeil(measuredVeil);
    const settled = cardShowsHeading({ window: measuredVeil ?? opening.window, ...opening.origin });
    setSettledHeading(settled);
    if (settled !== drawnHeading || !contentIn) return;
    const height = card.current?.offsetHeight ?? 0;
    if (height > 0) setCardHeight(height);
  }, [opening, drawnHeading, contentIn, placeVeil]);
  useLayoutEffect(() => {
    if (settledHeading === null || settledHeading === drawnHeading || !contentIn) return;
    const height = card.current?.offsetHeight ?? 0;
    if (height > 0) setCardHeight(height);
  }, [settledHeading, drawnHeading, contentIn]);

  // A long press's menu is timed to its first frame and its entrance's end (#1555).
  const [originKey] = useState(() => entry.origin?.key);
  const [entered] = useState(() => () => {
    overlayEntered(entry.id);
    timingMenuEntered(originKey);
  });
  useLayoutEffect(() => {
    if (measured && !hidden) timingMenuShown(originKey);
  }, [measured, hidden, originKey]);

  // Fade in once the card knows its size (so it appears where it settles), out when closing.
  const progress = useEnterAndLeave({
    id: entry.id,
    ready: measured && !hidden,
    leaving: entry.closing,
    remove: removeOverlay,
    entered,
  });

  // A prepared card (#1611): at the delay, counted from the finger down on the frame clock, the
  // UI thread fades the veil in, and the card too once it is laid out where it settles.
  const veilShown = useSharedValue(0);
  // Set as the veil's fade starts: `veilShown` reads 0 until its animation's first step.
  const veilStarted = useSharedValue(0);
  const placed = useSharedValue(0);
  const armed = useSharedValue(1);
  const [hold] = useState(() => (hidden ? entry.hold : undefined));
  useLayoutEffect(() => {
    if (hold === undefined) return undefined;
    const due = hold.touchAt + hold.delayMs;
    const { shown } = hold;
    scheduleOnUI(() => {
      "worklet";
      const tick = (at: number): void => {
        if (armed.get() === 0) return;
        if (at >= due) {
          const veil = veilStarted.get() === 0;
          if (veil) {
            veilStarted.set(1);
            veilShown.set(withTiming(1, { duration: MOTION_MS.tap, easing: EASE }));
          }
          const card = placed.get() === 1;
          if (card) progress.set(withTiming(1, { duration: MOTION_MS.tap, easing: EASE }));
          if (veil || card) scheduleOnRN(shown, at, card);
          if (card) return;
        }
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    return () => armed.set(0);
  }, [hold, armed, veilShown, veilStarted, placed, progress]);
  useLayoutEffect(() => {
    if (!measured) return undefined;
    placed.set(1);
    if (!hidden) return undefined;
    preparedCardCommitted(entry.id);
    return () => preparedCardCommitted(null);
  }, [measured, hidden, placed, entry.id]);
  // Opened by JS: its own entrance takes over from the UI thread's.
  useLayoutEffect(() => {
    if (!hidden) armed.set(0);
  }, [hidden, armed]);
  // Closing, the veil goes with the card's progress again.
  useLayoutEffect(() => {
    if (!entry.closing) return;
    armed.set(0);
    veilShown.set(0);
  }, [entry.closing, armed, veilShown]);

  // A card closed before it measured never showed; drop it straight away.
  useEffect(() => {
    if (entry.closing && !measured) removeOverlay(entry.id);
  }, [entry.closing, measured, entry.id]);

  // Screen readers move into the card as it opens; without one there is nothing to move (#1642).
  useEffect(() => {
    if (
      screenReader &&
      measured &&
      frontmost &&
      !hidden &&
      !entry.closing &&
      card.current !== null
    ) {
      AccessibilityInfo.sendAccessibilityEvent(card.current, "focus");
    }
  }, [screenReader, measured, frontmost, hidden, entry.closing]);

  // A prepared card's content is rendered once: opening it re-renders the card around it, not
  // its content. So is a menu's, whose content reads its own state (#1641). Any other card
  // renders it with the card, as `render` may read other state.
  const [keepsContent] = useState(hidden || entry.request.keepsContent === true);
  const kept = useMemo(
    () => (keepsContent ? entry.request.render(() => closeOverlay(entry.id)) : null),
    [keepsContent, entry.request, entry.id],
  );
  const content = keepsContent ? kept : entry.request.render(() => closeOverlay(entry.id));

  const veilStyle = useAnimatedStyle(() => ({
    opacity: Math.max(progress.get(), veilShown.get()),
  }));
  // The card fades in at its final size, with no zoom under its glass (#1647). Reduce motion
  // shows it at once: Reanimated's timing follows the system setting.
  const cardStyle = useAnimatedStyle(() => ({ opacity: progress.get() }));

  return (
    <PerfProfiler id={CARD_RENDER_COST}>
      <View
        ref={layer}
        style={StyleSheet.absoluteFill}
        pointerEvents={entry.closing || hidden ? "none" : "box-none"}
        importantForAccessibility={frontmost && !hidden ? "auto" : "no-hide-descendants"}
      >
        <Animated.View
          style={[StyleSheet.absoluteFill, veilStyle]}
          onLayout={({ nativeEvent: { layout } }) =>
            placeVeil({ width: layout.width, height: layout.height })
          }
        >
          {/* The whole veil closes the card, the clear highlight included. */}
          <Pressable
            style={{ flex: 1 }}
            accessibilityRole="button"
            accessibilityLabel={strings.settings.close}
            onPress={() => dismissOverlay(entry)}
          >
            {/* Plain views, drawn on the RenderThread: an SVG rasterised a window-sized bitmap on
              the UI thread in the menu's first frame (#1560). */}
            {ring === undefined ? (
              <View
                pointerEvents="none"
                style={[StyleSheet.absoluteFill, { backgroundColor: veilColour }]}
              />
            ) : (
              <View
                pointerEvents="none"
                style={{ position: "absolute", ...ring, borderColor: veilColour }}
              />
            )}
            {/* Only the frontmost card's veil tints it, so stacked cards don't deepen it. */}
            {highlight !== undefined && frontmost && (
              <View
                pointerEvents="none"
                style={{
                  ...frameOf(highlight),
                  borderRadius: highlightRadius,
                  backgroundColor: withOpacity(accent, ORIGIN_TINT_OPACITY),
                }}
              />
            )}
          </Pressable>
        </Animated.View>
        <Animated.View
          ref={card}
          accessibilityLabel={entry.request.label}
          onLayout={(event) => {
            // Content that changes height later (a list that grows) re-places the card.
            if (!contentIn) return;
            const laidOut = event.nativeEvent.layout.height;
            setCardHeight((known) =>
              known === null
                ? laidOut
                : cardContentHeight({ known, laidOut, maxHeight: frame.maxHeight, searching }),
            );
          }}
          style={[
            {
              position: "absolute",
              left: frame.left,
              top: frame.top,
              width: frame.width,
              // The first, hidden layout is unbounded so the card shows its full height.
              ...(measured ? { maxHeight: frame.maxHeight } : {}),
              ...(measured && searching ? { height: Math.min(cardHeight, frame.maxHeight) } : {}),
              borderRadius: RADIUS.overlay,
              overflow: "hidden",
              paddingHorizontal: OVERLAY_PADDING.horizontal,
              paddingVertical: OVERLAY_PADDING.vertical,
              ...(sheet
                ? {
                    borderBottomLeftRadius: 0,
                    borderBottomRightRadius: 0,
                    paddingTop: CELL * 3,
                    paddingBottom: insets.bottom + OVERLAY_PADDING.vertical,
                  }
                : {}),
            },
            cardStyle,
          ]}
        >
          {sheet ? (
            <View style={[StyleSheet.absoluteFill, { backgroundColor: surface }]} />
          ) : (
            <Glass backdropId={BACKDROP.root} cornerRadius={RADIUS.overlay} />
          )}
          {sheet && (
            <View
              pointerEvents="none"
              style={{
                position: "absolute",
                top: CELL,
                alignSelf: "center",
                width: CELL * 4.5,
                height: 4,
                borderRadius: 2,
                backgroundColor: withOpacity(scrim, 0.35),
              }}
            />
          )}
          <OnOverlayCard value>
            <OverlayFlowContext value={frame.flow}>
              <CardHeadingContext value={anchor !== undefined || showsHeading}>
                <OverlayId value={entry.id}>
                  <OverlayContentHeight
                    value={Math.max(
                      0,
                      frame.maxHeight -
                        (sheet
                          ? CELL * 3 + insets.bottom + OVERLAY_PADDING.vertical
                          : OVERLAY_PADDING.vertical * 2),
                    )}
                  >
                    {contentIn ? content : null}
                  </OverlayContentHeight>
                </OverlayId>
              </CardHeadingContext>
            </OverlayFlowContext>
          </OnOverlayCard>
        </Animated.View>
      </View>
    </PerfProfiler>
  );
}

/** Absolute position and size of a window rect. */
const frameOf = (rect: OverlayRect) =>
  ({
    position: "absolute",
    left: rect.left,
    top: rect.top,
    width: rect.right - rect.left,
    height: rect.bottom - rect.top,
  }) as const;
