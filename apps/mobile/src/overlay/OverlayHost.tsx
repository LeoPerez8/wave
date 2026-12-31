import { easeOutExpo } from "@/motion/easeOutExpo";
import { useLocalisation } from "@/localisation/localisation";
import {
  cardContentHeight,
  cardKeepsKeyboard,
  cardShowsHeading,
  fullRadius,
  menuSheetPull,
  settleMenuSheet,
  sheetSwipeCloses,
  veilRing,
  visibleHighlight,
  withOpacity,
  type OverlayRect,
  MOTION_MS,
  RADIUS,
} from "@wave/core";
import * as Haptics from "expo-haptics";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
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
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import { scheduleOnRN, scheduleOnUI } from "react-native-worklets";
import { useSafeAreaFrame, useSafeAreaInsets } from "react-native-safe-area-context";

import { makeExternalStore } from "@wave/client/externalStore";
import { CELL, grid } from "@/catalog/grid";
import { OnOverlayCard } from "@/catalog/Hairline";
import { BACKDROP, useFloatingChromeHeight } from "@/chrome/chrome";
import { chromeReach } from "@/chrome/chromeReach";
import { installMenuPreview } from "../motion/menuPreview";
import { fingerLeftAt, fingerStays } from "@/motion/fingerLeft";
import { measureRectNow, type Measurable } from "@/motion/measureRect";
import { useFlightProgress } from "@/motion/FlightLayer";
import { Glass } from "@/glass/Glass";
import { PerfProfiler, useRenderCost } from "@/lib/renderCost";
import { useScreenReader } from "@/lib/screenReader";
import { appLog } from "@/log/appLog";
import { timingBackPressed, timingMenuEntered, timingMenuShown } from "@/lib/timing";
import { stretch } from "@/nowPlaying/playerMorphGeometry";
import { useThemeColor } from "@/theme/useThemeColor";

import {
  closeOverlay,
  OverlayId,
  OverlayContentHeight,
  OverlayContentWidth,
  OverlayPlace,
  dismissOverlay,
  dismissTopOverlay,
  hostCards,
  onHostCardsChange,
  removeOverlay,
  overlayEntered,
  type HostCards,
  type OverlayEntry,
} from "./overlay";
import { restingInSheet } from "./heldSong";
import { followCardFocus } from "./cardFocus";
import { CardHeadingContext } from "./CardHeading";
import { OverlayFlowContext } from "./flow";
import { OverlayFill } from "./OverlayFill";
import { SheetExpansionContext, SheetDragContext, type SheetDrag } from "./sheetDrag";
import { useKeyboardHeight } from "./keyboard";
import { useOverlayCardFrame } from "./useOverlayCardFrame";
import { ToastHost } from "./ToastHost";
import { useEnterAndLeave } from "./useEnterAndLeave";

/** Inner padding of a dialog card; content lays out inside it. */
const OVERLAY_PADDING = { horizontal: CELL * 3, vertical: CELL * 2 } as const;

/** Cards never grow wider than this (landscape, tablets). */
const MAX_WIDTH = CELL * 56;
const SHEET_LAYOUT_TIMEOUT_MS = 500;

/**
 * The shortest an anchored card (a menu) shrinks to stay beside its row: a
 * few entries (or a heading and a couple) at the default text size; Core
 * scales it with larger text. With less room it covers the row instead.
 */
const MIN_ANCHORED_HEIGHT = CELL * 20;

/** The veil behind a card: the theme's scrim colour at a quarter strength. */
const SCRIM_OPACITY = 0.25;

/**
 * The veil behind a menu's sheet, stronger than a dialog's: the sheet is modal, and the app
 * behind it waits. The DJ's Adjust sheet dims its grid as much.
 */
const SHEET_SCRIM_OPACITY = 0.55;

/** A sheet's top edge, above its heading: room for the grabber and for a finger to drag it. */
const SHEET_GRAB = CELL * 3;

/** The grabber's bar, in dp. */
const GRABBER = { width: CELL * 4.5, height: CELL / 2 } as const;

/** Travel before a drag on a sheet's grabber or heading takes over, in dp. */
const DRAG_SLOP = CELL;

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

// A bottom sheet's native shell lives for the session. It has no action, origin or place
// in the overlay stack until an actual menu fills it.
const IDLE_MENU: OverlayEntry = {
  id: 0,
  request: { sheet: true, label: "", render: () => null },
  origin: undefined,
  closing: false,
  hosted: true,
};
let nextPreview = 0;
/** Tells each start of a prepared card's UI-thread entrance apart (`OverlayCard`'s `armed`). */
let nextEntrance = 0;
const MENU_SLOTS = Array.from({ length: 5 }, (_, index) => (
  <View key={index} testID="menu-row-slot" style={{ height: grid.row, justifyContent: "center" }}>
    <View
      className="bg-tertiary"
      style={{ height: CELL, width: "45%", borderRadius: CELL, opacity: 0.2 }}
    />
  </View>
));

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
  useLayoutEffect(followCardFocus, []);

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
  const cards =
    prepared === null || entries.includes(prepared) ? [...entries] : [...entries, prepared];
  if (!cards.some((entry) => entry.hosted)) cards.push(IDLE_MENU);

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
      <ChromeHeight />
      {/* One list, so a prepared card keeps its mount (and its rendered content) as it opens. */}
      {cards.map((entry) =>
        entry.request.fills === true ? (
          <OverlayFill key={entry.id} entry={entry} frontmost={entry === frontmost} />
        ) : (
          <OverlayCard
            key={entry.hosted ? "menu" : entry.id}
            entry={entry}
            acceptsPreview={entry === IDLE_MENU && cards.length === 1}
            hidden={entry === prepared || entry === IDLE_MENU}
            frontmost={entry === frontmost || entry === prepared}
            screenReader={screenReader}
          />
        ),
      )}
      <ToastHost />
    </>
  );
}

/** A prepared menu reaching its delay never waits behind a transition. */
const useHostCards = (): HostCards => {
  const [cards, setCards] = useState(hostCards);
  useLayoutEffect(() => {
    const sync = (): void => setCards(hostCards());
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

/**
 * How far the floating chrome reaches up, for the cards (`useFloatingChromeHeight`). It follows the
 * route, Now Playing and the selection, so the menu's shell, mounted all session, rendered inside
 * every push, pop and Now Playing close when it asked for itself (#2705).
 */
const chromeHeight = makeExternalStore(0);

/** Keeps `chromeHeight` and `chromeReach`: a leaf, the only part of the host those changes render. */
function ChromeHeight(): null {
  const height = useFloatingChromeHeight();
  const { bottom } = useSafeAreaInsets();
  useLayoutEffect(() => {
    chromeHeight.set(height);
    chromeReach.set(height > 0 ? height + bottom : 0);
  }, [height, bottom]);
  return null;
}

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
  acceptsPreview,
  frontmost,
  hidden,
  screenReader,
}: {
  entry: OverlayEntry;
  acceptsPreview: boolean;
  frontmost: boolean;
  hidden: boolean;
  /** A screen reader runs: the card takes its focus as it opens. */
  screenReader: boolean;
}) {
  useRenderCost(CARD_RENDER_COST);
  const idle = entry === IDLE_MENU;
  const { strings } = useLocalisation();
  const window = useWindowDimensions();
  const insets = useSafeAreaInsets();
  // What the insets are measured in: the gesture bar runs up `insets.bottom` from its foot.
  const insetFrame = useSafeAreaFrame();
  const searching = entry.search !== undefined;
  // Only a card someone types into follows the keyboard's height. Any other (a menu) closes an
  // open keyboard (one tap then runs an entry) and lays out as if it were gone (#1642).
  const keepsKeyboard = cardKeepsKeyboard({ align: entry.request.align, searching });
  const keyboardHeight = useKeyboardHeight(keepsKeyboard);
  const scrim = useThemeColor("scrim");
  const accent = useThemeColor("accent");
  const card = useRef<ComponentRef<typeof View>>(null);
  const layer = useRef<ComponentRef<typeof View>>(null);
  const [measurement, setSize] = useState<{ id: number; height: number } | null>(null);
  const cardHeight = measurement?.id === entry.id ? measurement.height : null;
  const setCardHeight = useCallback(
    (height: number) => {
      setSize((last) =>
        last?.id === entry.id && last.height === height ? last : { id: entry.id, height },
      );
    },
    [entry.id],
  );
  const measured = cardHeight !== null;
  const anchor = entry.request.anchor;
  // The idle shell draws nothing over the chrome: it renders for none of its changes, and reads
  // it as a touch previews a menu.
  const chromeBottom = useSyncExternalStore(chromeHeight.subscribe, () =>
    idle ? 0 : chromeHeight.get(),
  );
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
  // A menu about one thing opens as a sheet docked to the bottom edge, its heading always shown.
  const sheet = entry.request.sheet === true;
  const veilColour = withOpacity(scrim, sheet ? SHEET_SCRIM_OPACITY : SCRIM_OPACITY);
  // Settled as the card opens, from the veil's frame like the highlight: its heading never
  // comes or goes once it shows. Null until the veil is measured.
  const [settledHeading, setSettledHeading] = useState<boolean | null>(null);
  const showsHeading = sheet || (settledHeading ?? highlight === undefined);
  // The window and origin as the card opens, which settle the heading.
  const [opening] = useState(() => ({ window, origin }));

  // A sheet's foot sits on the veil's: the window's, or lower when drawing edge to edge.
  const sheetArea = veil ?? window;
  const frame = useOverlayCardFrame(
    {
      window: sheet ? { width: sheetArea.width, height: sheetArea.height } : window,
      insets,
      margin: grid.margin,
      maxWidth: MAX_WIDTH,
      cardHeight: cardHeight ?? 0,
      // Anchored or centred, the card may draw over the floating chrome: only the system bars bound it.
      ...(anchor === undefined
        ? {}
        : { anchor: { rect: anchor, gap: CELL, minHeight: MIN_ANCHORED_HEIGHT } }),
      sheet,
      // Only the part of the gesture bar the veil reaches over pads the sheet's foot.
      insetFrameHeight: insetFrame.height,
      align: entry.request.align,
      searching,
      keyboard: keyboardHeight,
      // Large system text draws a menu's heading and entries taller: it needs more room by its row.
      textScale: window.fontScale,
    },
    entry.closing,
  );

  // Only as the card opens: a card someone types into above it may bring the keyboard back.
  const closeKeyboard = useMemo(
    () => entry.id !== IDLE_MENU.id && !keepsKeyboard && Keyboard.isVisible(),
    [entry.id, keepsKeyboard],
  );
  useEffect(() => {
    if (closeKeyboard && !hidden) Keyboard.dismiss();
  }, [closeKeyboard, hidden]);

  // A long press's menu is timed to its first frame and its entrance's end (#1555).
  const originKey = entry.origin?.key;
  const entered = useCallback(() => {
    overlayEntered(entry.id);
    timingMenuEntered(originKey);
  }, [entry.id, originKey]);
  useLayoutEffect(() => {
    if (measured && !hidden) timingMenuShown(originKey);
  }, [measured, hidden, originKey]);

  // Fade in once the card knows its size (so it appears where it settles), out when closing. A
  // card prepared during a hold comes in on the UI thread with its veil, whenever JS opens it:
  // JS only takes it out, or it would come in a second time (#2396).
  const progress = useEnterAndLeave({
    id: entry.id,
    ready: measured && !hidden && (entry.hold === undefined || entry.closing),
    leaving: entry.closing,
    remove: removeOverlay,
    entered,
    sheet,
  });

  // A prepared card (#1611): at the delay, counted from the finger down on the frame clock, the
  // UI thread fades the veil in, and the card too once it is laid out where it settles.
  const veilShown = useSharedValue(0);
  // The frame the veil's fade started in, 0 before: `veilShown` reads 0 until its first step.
  const veilStarted = useSharedValue(0);
  const placed = useSharedValue(0);
  // The card's height as last read, for its entrance on the UI thread: a sheet rises by it.
  const shownHeight = useSharedValue(0);
  // The running start of the UI thread's entrance, 0 for none: a stopped start never shows.
  const armed = useSharedValue(0);
  // Whether JS has opened the prepared card: the hold came to its delay.
  const revealed = useSharedValue(false);
  useLayoutEffect(() => revealed.set(!hidden), [hidden, revealed]);
  const hold = entry.hold;
  // A reused shell never inherits a drag, a completed timer or a visible card.
  const dragged = useSharedValue(0);
  useLayoutEffect(() => {
    if (!entry.hosted) return;
    setToZero(dragged, progress, placed, shownHeight, armed, veilShown, veilStarted);
  }, [
    // Each menu the shell takes on starts from zero.
    entry.id,
    entry.hosted,
    dragged,
    progress,
    placed,
    shownHeight,
    armed,
    veilShown,
    veilStarted,
  ]);

  const [placeOf] = useState(() => (node: Measurable | null): OverlayRect | undefined => {
    const rect = measureRectNow(node);
    return sheet
      ? restingInSheet(
          rect,
          measureRectNow(card.current),
          measureRectNow(layer.current),
          dragged.get(),
        )
      : rect;
  });
  const { top, left } = frame;
  // A floating card is first laid out unseen, somewhere else: a flight lands on it once it is
  // placed, and hears of each new place through a new function.
  const placeNow = useMemo(
    () =>
      sheet
        ? placeOf
        : (node: Measurable | null) =>
            measured && top !== undefined && left !== undefined ? placeOf(node) : undefined,
    [sheet, placeOf, measured, top, left],
  );
  const flown = useFlightProgress(entry.request.flight ?? "", 1, true);

  // Fabric lays the card out before this runs and answers measurements synchronously, so
  // the hidden, unbounded first layout is read here and the card re-renders in place
  // before anything is drawn: no wait for `onLayout` to come back through JS.
  // The veil is read first: the heading it settles may change the card's height. When it
  // settles the heading the hidden layout drew, the card's height is read at once, so one
  // render places the card (#1560); otherwise it's read after the heading changes.
  const measureCard = useCallback(() => {
    const height = card.current?.offsetHeight ?? 0;
    if (height > 0) {
      shownHeight.set(height);
      setCardHeight(height);
    }
    return height > 0;
  }, [setCardHeight, shownHeight]);
  const [drawnHeading] = useState(showsHeading);
  // The area this commit laid a sheet out in, read by the layout effect below.
  const laidOutArea = useRef<Size | null>(null);
  useLayoutEffect(() => {
    laidOutArea.current = sheetArea;
  });
  // The touch already armed the shell. Fill a late card in this commit.
  const contentIn = !idle;
  useLayoutEffect(() => {
    if (idle) return;
    const size = layer.current;
    const measuredVeil =
      size != null && size.offsetWidth > 0 && size.offsetHeight > 0
        ? { width: size.offsetWidth, height: size.offsetHeight }
        : null;
    if (measuredVeil !== null) placeVeil(measuredVeil);
    const settled =
      sheet || cardShowsHeading({ window: measuredVeil ?? opening.window, ...opening.origin });
    setSettledHeading(settled);
    if (settled !== drawnHeading || !contentIn) return;
    // A sheet stands on its foot, bounded from its first layout: laid out against the veil it
    // has, it is where it settles once read, so the UI thread may show it now. Waiting for the
    // render that records its height left a weak phone's card behind its veil (#2396).
    const laidOutWhereItSettles =
      sheet && measuredVeil !== null && sameSize(laidOutArea.current, measuredVeil);
    if (measureCard() && laidOutWhereItSettles) placed.set(1);
  }, [opening, drawnHeading, contentIn, placeVeil, sheet, idle, measureCard, placed]);
  useLayoutEffect(() => {
    if (settledHeading === null || settledHeading === drawnHeading || !contentIn) return;
    measureCard();
  }, [settledHeading, drawnHeading, contentIn, measureCard]);

  // The persistent shell may still be display:none at the first Fabric read (#2207).
  useLayoutEffect(() => {
    if (!sheet || hidden || measured || entry.closing) return;
    let active = true;
    let firstFrame: number | undefined;
    const retry = (at: number) => {
      if (!active || measureCard()) return;
      firstFrame ??= at;
      if (at - firstFrame >= SHEET_LAYOUT_TIMEOUT_MS) {
        appLog("warn", "WaveTiming", "Menu sheet dismissed after waiting for layout");
        dismissOverlay(entry);
        return;
      }
      requestAnimationFrame(retry);
    };
    requestAnimationFrame(retry);
    return () => {
      active = false;
    };
  }, [sheet, hidden, measured, entry, measureCard]);

  useLayoutEffect(() => {
    if (hold === undefined || entry.closing) return undefined;
    const run = ++nextEntrance;
    const { shown, touchAt } = hold;
    const due = touchAt + hold.delayMs;
    scheduleOnUI(() => {
      "worklet";
      // Each start arms itself: run again (its cleanup disarmed it), this effect still brings the
      // card in, as only this loop does for a prepared card, and a stopped start stays stopped.
      armed.set(run);
      const tick = (at: number): void => {
        if (armed.get() !== run) return;
        const veil = veilStarted.get() === 0;
        // A finger gone before the delay made a tap, whatever JS has yet to hear of it (#3358).
        const tapped = !fingerStays(touchAt) && (fingerLeftAt.get() < due || !revealed.get());
        if (at >= due && !(veil && tapped)) {
          if (veil) {
            veilStarted.set(at);
            veilShown.set(withTiming(1, { duration: MOTION_MS.tap, easing: easeOutExpo }));
          }
          const card = placed.get() === 1;
          if (card) {
            // One entrance, the veil's (#2396): a card laid out after the veil began joins it
            // where it has got to and ends with it, or shows at once once it has come in.
            const left = Math.max(0, veilStarted.get() + MOTION_MS.tap - at);
            if (left === 0) {
              progress.set(1);
              scheduleOnRN(entered);
            } else {
              progress.set(veilShown.get());
              progress.set(
                withTiming(1, { duration: left, easing: easeOutExpo }, (finished) => {
                  if (finished === true) scheduleOnRN(entered);
                }),
              );
            }
          }
          if (veil || card) scheduleOnRN(shown, at, card);
          if (card) return;
        }
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    return () => armed.set(0);
  }, [entry.closing, hold, armed, revealed, veilShown, veilStarted, placed, progress, entered]);
  useLayoutEffect(() => {
    if (cardHeight === null) return;
    shownHeight.set(cardHeight);
    placed.set(1);
  }, [cardHeight, placed, shownHeight]);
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

  // A measured sheet can still be transparent until the first step of its entrance.
  const [visibleSheet, setVisibleSheet] = useState<number | null>(null);
  const accessible =
    frontmost &&
    measured &&
    !hidden &&
    !entry.closing &&
    (!sheet || !screenReader || visibleSheet === entry.id);
  useEffect(() => {
    if (!screenReader || !sheet || hidden || !measured || entry.closing) return;
    let active = true;
    const check = () => {
      if (!active) return;
      if (progress.get() > 0) setVisibleSheet(entry.id);
      else requestAnimationFrame(check);
    };
    requestAnimationFrame(check);
    return () => {
      active = false;
    };
  }, [screenReader, sheet, hidden, measured, entry.id, entry.closing, progress]);

  // Screen readers move into the card as it opens; without one there is nothing to move (#1642).
  useEffect(() => {
    if (screenReader && accessible && card.current !== null) {
      AccessibilityInfo.sendAccessibilityEvent(card.current, "focus");
    }
  }, [screenReader, accessible]);

  // A prepared card's content is rendered once: opening it re-renders the card around it, not
  // its content. So is a menu's, whose content reads its own state (#1641). Any other card
  // renders it with the card, as `render` may read other state.
  const keepsContent = hold !== undefined || entry.request.keepsContent === true;
  const kept = useMemo(
    () => (keepsContent ? entry.request.render(() => closeOverlay(entry.id)) : null),
    [keepsContent, entry.request, entry.id],
  );
  const content = keepsContent ? kept : entry.request.render(() => closeOverlay(entry.id));

  // The sheet's height on screen, which its entrance rises by and a drag is measured against.
  const sheetHeight = Math.max(1, Math.min(cardHeight ?? 0, frame.maxHeight));
  const [expandableId, setExpandableId] = useState<number | null>(null);
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const expandable = expandableId === entry.id;
  const expanded = expandable && expandedId === entry.id;
  const reveal = useSharedValue(0);
  const travel = useSharedValue(grid.row);
  // The sheet's height with its extra rows folded, read as it leaves that height. Only from rest:
  // mid-fold, the height laid out last is still a taller one.
  const reducedHeight = useSharedValue(0);
  const restsReduced = useSharedValue(true);
  // Whether the menu's list is scrolled off its top.
  const scrolled = useSharedValue(false);
  // Whether the drag is past the reduced height, so the haptic marks each pass down once.
  const pulledToReduced = useSharedValue(false);
  const register = useCallback(
    (available: boolean) => {
      setExpandableId(available ? entry.id : null);
      // The shell is reused, and a menu with no extra rows never says it left.
      scrolled.set(false);
      if (!available) {
        setExpandedId(null);
        reveal.set(0);
        restsReduced.set(true);
      }
    },
    [entry.id, reveal, restsReduced, scrolled],
  );
  // A number of its own, for the sheet's worklets to capture.
  const sheetMaxHeight = frame.maxHeight;
  const leaveReduced = (): void => {
    "worklet";
    if (!restsReduced.get()) return;
    reducedHeight.set(Math.min(shownHeight.get(), sheetMaxHeight));
    restsReduced.set(false);
  };
  const menuDrag = (translationY: number) => {
    "worklet";
    return {
      translationY,
      reducedHeight: reducedHeight.get(),
      extraHeight: travel.get(),
      maxHeight: sheetMaxHeight,
    };
  };
  const settle = (open: boolean) => {
    if (open) leaveReduced();
    setExpandedId(open ? entry.id : null);
    reveal.set(
      withTiming(open ? 1 : 0, { duration: MOTION_MS.tap, easing: easeOutExpo }, (finished) => {
        "worklet";
        if (finished === true && !open) restsReduced.set(true);
      }),
    );
  };
  const endDrag = (translationY: number, velocityY: number, canceled: boolean): void => {
    if (expanded) {
      const to = canceled
        ? "expanded"
        : settleMenuSheet(Object.assign(menuDrag(translationY), { velocityY }));
      if (to === "closed") {
        dismissOverlay(entry);
        return;
      }
      settle(to === "expanded");
      dragged.set(withTiming(0, { duration: MOTION_MS.tap, easing: easeOutExpo }));
      return;
    }
    if (expandable) {
      // A short pull or an upward fling reveals the remaining rows.
      settle(!canceled && velocityY < 600 && (translationY <= -CELL * 5 || velocityY <= -600));
    }
    if (canceled || !sheetSwipeCloses({ translationY, velocityY, height: sheetHeight })) {
      dragged.set(withTiming(0, { duration: MOTION_MS.tap, easing: easeOutExpo }));
      return;
    }
    // It carries on down from where the finger left it as it leaves.
    dismissOverlay(entry);
  };
  const markReduced = (): void => void Haptics.selectionAsync();
  // One drag for the grabber and the heading (`SheetDragContext`): each makes its own gesture of
  // it, as a gesture is attached to one detector only, and both move the one sheet.
  const dragConfig: SheetDrag = {
    enabled: sheet && !idle,
    activeOffsetY: [expandable && !expanded ? -DRAG_SLOP : -1_000_000, DRAG_SLOP],
    failOffsetX: [-DRAG_SLOP, DRAG_SLOP],
    onUpdate: (event) => {
      "worklet";
      if (expanded) {
        const pull = menuSheetPull(
          Object.assign(menuDrag(event.translationY), { scrolled: scrolled.get() }),
        );
        reveal.set(pull.reveal);
        dragged.set(pull.lowered);
        if (pull.reduced && !pulledToReduced.get()) scheduleOnRN(markReduced);
        pulledToReduced.set(pull.reduced);
        return;
      }
      dragged.set(Math.max(0, event.translationY));
      if (expandable) {
        if (event.translationY < 0) leaveReduced();
        reveal.set(Math.min(1, Math.max(0, -event.translationY / travel.get())));
      }
    },
    onDeactivate: (event) => {
      "worklet";
      pulledToReduced.set(false);
      scheduleOnRN(endDrag, event.translationY, event.velocityY, event.canceled);
    },
  };
  const grab = usePanGesture(dragConfig);

  // Even if JS is busy building entries, the idle sheet can draw from the touch alone.
  const preview = useSharedValue<{
    ring: ReturnType<typeof veilRing>;
    tint: ReturnType<typeof frameOf> | undefined;
    radius: number;
  } | null>(null);
  const clock = useSharedValue(0);
  const { width, height } = veil ?? window;
  const { bottom } = insets;
  useLayoutEffect(() => {
    if (!acceptsPreview) return;
    let active = 0;
    const uninstall = installMenuPreview(
      ({ rect, radius = ORIGIN_RADIUS, onChrome, touchAt, delayMs, shown }) => {
        const token = ++nextPreview;
        active = token;
        const area = { width, height };
        const row = visibleHighlight({
          window: area,
          insets: { bottom },
          chromeBottom: chromeHeight.get(),
          rect,
          onChrome,
        });
        const shape = { ring: veilRing(area, row, radius), tint: row && frameOf(row), radius };
        const due = touchAt + delayMs;
        const report = (at: number) => {
          if (active === token) shown(at);
        };
        scheduleOnUI(() => {
          "worklet";
          clock.set(token);
          preview.set(null);
          const tick = (at: number): void => {
            // JS hears the lift late while it mounts what the tap opened (#3358).
            if (clock.get() !== token || !fingerStays(touchAt)) return;
            if (at < due) {
              requestAnimationFrame(tick);
              return;
            }
            preview.set(shape);
            scheduleOnRN(report, at);
          };
          requestAnimationFrame(tick);
        });
        return () => {
          if (active !== token) return;
          active = 0;
          clock.set(0);
          preview.set(null);
        };
      },
    );
    return () => {
      uninstall();
      active = 0;
      clock.set(0);
      preview.set(null);
    };
  }, [acceptsPreview, width, height, bottom, clock, preview]);
  const layerStyle = useAnimatedStyle(() => ({
    display: idle && preview.get() === null ? ("none" as const) : ("flex" as const),
  }));
  const ringStyle = useAnimatedStyle(() => {
    const hole = preview.get()?.ring;
    return hole
      ? { position: "absolute" as const, ...hole, borderColor: veilColour }
      : {
          position: "absolute" as const,
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          backgroundColor: veilColour,
        };
  });
  const tintColour = withOpacity(accent, ORIGIN_TINT_OPACITY);
  const tintStyle = useAnimatedStyle(() => {
    const shape = preview.get();
    return shape?.tint
      ? { ...shape.tint, borderRadius: shape.radius, backgroundColor: tintColour }
      : { width: 0, height: 0 };
  });
  const veilStyle = useAnimatedStyle(() => ({
    opacity: idle ? (preview.get() ? 1 : 0) : Math.max(progress.get(), veilShown.get()),
  }));
  // A floating card fades in at its final size, with no zoom under its glass (#1647). A sheet
  // slides up from the bottom edge as it enters and down as it leaves, a drag adding to it.
  // Reduce motion shows either at once: Reanimated's timing follows the system setting.
  const cardStyle = useAnimatedStyle(() =>
    idle
      ? { opacity: preview.get() ? 1 : 0, transform: [{ translateY: 0 }] }
      : sheet
        ? {
            opacity: progress.get() > 0 ? 1 : 0,
            pointerEvents: progress.get() > 0 && measured ? ("auto" as const) : ("none" as const),
            transform: [
              {
                translateY:
                  dragged.get() +
                  (1 - progress.get()) * Math.max(1, Math.min(shownHeight.get(), sheetMaxHeight)),
              },
            ],
          }
        : { opacity: Math.min(progress.get(), stretch(flown.get(), 0.42, 0.8)) },
  );
  // A sheet's inner padding: room for its grabber on top, the gesture bar's inset at its foot.
  const paddingTop = sheet ? (expandable ? CELL * 6 : SHEET_GRAB) : OVERLAY_PADDING.vertical;
  const paddingBottom = OVERLAY_PADDING.vertical + (frame.paddingBottom ?? 0);

  return (
    <PerfProfiler id={CARD_RENDER_COST}>
      <Animated.View
        ref={layer}
        style={[StyleSheet.absoluteFill, layerStyle]}
        pointerEvents={entry.closing || hidden ? "none" : "box-none"}
        importantForAccessibility={accessible ? "auto" : "no-hide-descendants"}
      >
        <Animated.View
          style={[StyleSheet.absoluteFill, veilStyle]}
          onLayout={
            idle
              ? undefined
              : ({ nativeEvent: { layout } }) =>
                  placeVeil({ width: layout.width, height: layout.height })
          }
        >
          {/* The whole veil closes the card, the clear highlight included. */}
          <Pressable
            style={{ flex: 1 }}
            accessibilityRole="button"
            accessibilityLabel={idle ? undefined : strings.settings.close}
            onPress={() => dismissOverlay(entry)}
          >
            {/* Plain views, drawn on the RenderThread: an SVG rasterised a window-sized bitmap on
              the UI thread in the menu's first frame (#1560). */}
            {idle ? (
              <>
                <Animated.View pointerEvents="none" style={ringStyle} />
                <Animated.View testID="preview-tint" pointerEvents="none" style={tintStyle} />
              </>
            ) : ring === undefined ? (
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
          testID="overlay-card"
          ref={card}
          accessibilityLabel={idle ? undefined : entry.request.label}
          onLayout={
            idle
              ? undefined
              : (event) => {
                  // Content that changes height later (a list that grows) re-places the card.
                  if (!contentIn) return;
                  const laidOut = event.nativeEvent.layout.height;
                  if (sheet && laidOut <= 0) return;
                  setCardHeight(
                    cardHeight === null
                      ? laidOut
                      : cardContentHeight({
                          known: cardHeight,
                          laidOut,
                          maxHeight: frame.maxHeight,
                          searching,
                        }),
                  );
                }
          }
          style={[
            {
              position: "absolute",
              left: frame.left,
              // A sheet is placed by its foot, so content that grows grows it upward.
              ...(frame.bottom === undefined ? { top: frame.top } : { bottom: frame.bottom }),
              width: frame.width,
              // The first, hidden layout is unbounded so the card shows its full height. A sheet's
              // is bounded from the start: it stands on its foot, so its height places nothing.
              ...(measured || idle || sheet ? { maxHeight: frame.maxHeight } : {}),
              ...(measured && searching ? { height: Math.min(cardHeight, frame.maxHeight) } : {}),
              // A sheet's foot sits on the bottom edge: only its top corners round.
              ...(sheet
                ? {
                    borderTopLeftRadius: RADIUS.overlay,
                    borderTopRightRadius: RADIUS.overlay,
                  }
                : { borderRadius: RADIUS.overlay }),
              overflow: "hidden",
              paddingHorizontal: OVERLAY_PADDING.horizontal,
              paddingTop,
              paddingBottom,
            },
            cardStyle,
          ]}
        >
          {sheet ? (
            // The picker sheets' glass, its rounded foot run past the sheet's and cut off there.
            <View
              pointerEvents="none"
              style={{ ...StyleSheet.absoluteFill, bottom: -RADIUS.overlay }}
            >
              <Glass backdropId={BACKDROP.root} cornerRadius={RADIUS.overlay} />
            </View>
          ) : (
            <Glass backdropId={BACKDROP.root} cornerRadius={RADIUS.overlay} />
          )}
          {sheet && (
            <GestureDetector gesture={grab}>
              {expandable ? (
                <Pressable
                  testID="menu-expansion"
                  accessibilityRole="button"
                  accessibilityLabel={
                    expanded ? strings.itemActions.collapseMenu : strings.itemActions.expandMenu
                  }
                  accessibilityState={{ expanded }}
                  onPress={() => settle(!expanded)}
                  className="flex-row items-center justify-center"
                  style={{ position: "absolute", left: 0, right: 0, top: 0, height: paddingTop }}
                >
                  <ChevronArm reveal={reveal} side={-1} />
                  <ChevronArm reveal={reveal} side={1} />
                </Pressable>
              ) : (
                <View
                  className="items-center justify-center"
                  style={{ position: "absolute", left: 0, right: 0, top: 0, height: SHEET_GRAB }}
                  accessibilityElementsHidden
                  importantForAccessibility="no-hide-descendants"
                >
                  <View
                    className="bg-tertiary"
                    style={{
                      ...GRABBER,
                      borderRadius: fullRadius(GRABBER.width, GRABBER.height),
                    }}
                  />
                </View>
              )}
            </GestureDetector>
          )}
          {entry.hosted && (
            <View
              pointerEvents="none"
              importantForAccessibility="no-hide-descendants"
              style={{ display: contentIn ? "none" : "flex" }}
            >
              {MENU_SLOTS}
            </View>
          )}
          <OnOverlayCard key={entry.id} value>
            <OverlayFlowContext value={frame.flow}>
              <CardHeadingContext value={showsHeading}>
                <SheetDragContext value={sheet ? dragConfig : null}>
                  <SheetExpansionContext
                    value={sheet ? { register, expanded, reveal, travel, scrolled } : null}
                  >
                    <OverlayId value={entry.id}>
                      <OverlayPlace value={placeNow}>
                        <OverlayContentHeight
                          value={Math.max(0, frame.maxHeight - paddingTop - paddingBottom)}
                        >
                          <OverlayContentWidth value={frame.width - OVERLAY_PADDING.horizontal * 2}>
                            {contentIn ? content : null}
                          </OverlayContentWidth>
                        </OverlayContentHeight>
                      </OverlayPlace>
                    </OverlayId>
                  </SheetExpansionContext>
                </SheetDragContext>
              </CardHeadingContext>
            </OverlayFlowContext>
          </OnOverlayCard>
        </Animated.View>
      </Animated.View>
    </PerfProfiler>
  );
}

/** Sets each of [values] to 0. */
const setToZero = (...values: readonly SharedValue<number>[]): void => {
  for (const value of values) value.set(0);
};

/** Absolute position and size of a window rect. */
const frameOf = (rect: OverlayRect) =>
  ({
    position: "absolute",
    left: rect.left,
    top: rect.top,
    width: rect.right - rect.left,
    height: rect.bottom - rect.top,
  }) as const;

/** The two halves meet in the middle and turn with the pull. */
function ChevronArm({
  reveal,
  side,
}: {
  reveal: import("react-native-reanimated").SharedValue<number>;
  side: -1 | 1;
}) {
  const angle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${side * (1 - 2 * reveal.get()) * 20}deg` }],
  }));
  return (
    <Animated.View
      pointerEvents="none"
      className="bg-secondary"
      style={[
        { width: CELL * 2.5, height: CELL / 2, borderRadius: CELL, marginHorizontal: -1 },
        angle,
      ]}
    />
  );
}
