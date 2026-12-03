import { useLocalisation } from "@/localisation/localisation";
import {
  cardContentHeight,
  cardKeepsKeyboard,
  cardShowsHeading,
  veilRing,
  visibleHighlight,
  withOpacity,
  type OverlayRect,
} from "@wave/core";
import {
  startTransition,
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
import { BACKDROP, FloatingChromeHeight, floatingChromeHeight } from "@/chrome/chrome";
import { Glass } from "@/glass/Glass";
import { PerfProfiler, useRenderCost } from "@/lib/renderCost";
import { useScreenReader } from "@/lib/screenReader";
import { timingBackPressed, timingMenuEntered, timingMenuShown } from "@/lib/timing";
import { TAP_ANIMATION_MS } from "@/motion/timing";
import { useThemeColor } from "@/theme/useThemeColor";

import {
  closeOverlay,
  OverlayId,
  OverlayContentHeight,
  dismissOverlay,
  dismissTopOverlay,
  hostCards,
  onHostCardsChange,
  removeOverlay,
  overlayEntered,
  type HostCards,
  type OverlayEntry,
} from "./overlay";
import { CardHeadingContext } from "./CardHeading";
import { adoptMenuVeil, menuVeilClosed, menuVeilOpened, setMenuVeilHost } from "./menuVeil";
import { OverlayFlowContext } from "./flow";
import { useKeyboardHeight } from "./keyboard";
import { useOverlayCardFrame } from "./useOverlayCardFrame";
import { ToastHost } from "./ToastHost";
import { useEnterAndLeave } from "./useEnterAndLeave";

/** Rounded corners of a dialog card. */
export const OVERLAY_RADIUS = CELL * 3;

/** Inner padding of a dialog card; content lays out inside it. */
export const OVERLAY_PADDING = { horizontal: CELL * 3, vertical: CELL * 2 } as const;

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
export function OverlayHost({ children }: { children: ReactNode }) {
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

  // One card shell, mounted at start and kept, takes every menu in turn (#1648): opening one
  // fills it rather than mounting a card and its glass. Until a menu comes it holds the idle card.
  const [slot, setSlot] = useState<number | null>(null);
  const nextSlot = slotFor(slot, entries, prepared);
  if (nextSlot !== slot) setSlot(nextSlot);
  const cards = [...entries, ...(prepared === null ? [] : [prepared])];
  const occupant = cards.find((entry) => entry.id === nextSlot);
  // A menu still fading out when a newer one takes the shell goes at once.
  const shown = cards.filter((entry) => entry === occupant || !evicted(entry, nextSlot));
  useEffect(() => {
    for (const entry of entries) if (evicted(entry, nextSlot)) removeOverlay(entry.id);
  }, [entries, nextSlot]);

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
      <FloatingChromeHeight />
      <MenuVeil />
      {/* One list, so a prepared card keeps its mount (and its rendered content) as it opens. */}
      {(occupant === undefined ? [IDLE, ...shown] : shown).map((entry) => (
        <OverlayCard
          key={entry === occupant || entry === IDLE ? SLOT : entry.id}
          entry={entry}
          hidden={entry === prepared || entry === IDLE}
          idle={entry === IDLE}
          frontmost={entry === frontmost || entry === prepared}
          screenReader={screenReader}
        />
      ))}
      <ToastHost />
    </>
  );
}

/** For a store the idle shell doesn't follow. */
const subscribeNothing = (): (() => void) => () => {};

/** The key of the card shell every menu reuses (#1648). */
const SLOT = "slot";

/** What the shell holds with no menu in it: nothing, hidden and untouchable. */
const IDLE: OverlayEntry = {
  id: 0,
  request: { label: "", render: () => null },
  closing: false,
  origin: undefined,
};

/** A menu, prepared or opened beside its row: the cards the shell takes. */
const inSlot = (entry: OverlayEntry): boolean => entry.request.anchor !== undefined;

/**
 * The card in the shell: the one it holds until it goes, unless a newer menu comes while it
 * fades out. Null leaves the shell idle.
 */
const slotFor = (
  slot: number | null,
  entries: readonly OverlayEntry[],
  prepared: OverlayEntry | null,
): number | null => {
  const newest = prepared ?? entries.findLast((entry) => !entry.closing && inSlot(entry));
  const held =
    slot === null
      ? undefined
      : prepared?.id === slot
        ? prepared
        : entries.find((entry) => entry.id === slot);
  if (held !== undefined && (!held.closing || newest === undefined)) return held.id;
  return newest?.id ?? null;
};

/** A menu fading out of the shell that a newer one took. */
const evicted = (entry: OverlayEntry, slot: number | null): boolean =>
  entry.closing && inSlot(entry) && entry.id !== slot;

/** The host's cards, every change rendered at once: a late prepared card commits urgently (#1648). */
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

const EASE = Easing.out(Easing.exp);

/**
 * The name a card's render goes by in Wave's log (#1641): a JS block spent rendering a menu says
 * "by rendering OverlayCard", and perf profiler builds count its commits under it.
 */
export const CARD_RENDER_COST = "OverlayCard";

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
  idle = false,
  screenReader,
}: {
  entry: OverlayEntry;
  frontmost: boolean;
  hidden: boolean;
  /** The shell with no menu in it (#1648). */
  idle?: boolean;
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
  const card = useRef<ComponentRef<typeof View>>(null);
  const layer = useRef<ComponentRef<typeof View>>(null);
  const [cardHeightState, setCardHeight] = useState<number | null>(null);
  const anchor = entry.request.anchor;
  // The idle shell reads no route: the kept host renders nothing as Wave navigates (#1648).
  const chromeBottom = useSyncExternalStore(
    idle ? subscribeNothing : floatingChromeHeight.subscribe,
    floatingChromeHeight.get,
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
  const veilColour = withOpacity(scrim, SCRIM_OPACITY);
  // Settled as the card opens, from the veil's frame like the highlight: its heading never
  // comes or goes under a sliding finger. Null until the veil is measured.
  const [settledHeadingState, setSettledHeading] = useState<boolean | null>(null);

  // What is settled as a card opens. The shell is kept across menus (#1648), so each card that
  // comes into it starts these again, in the render it comes in.
  const startOpen = () => {
    const hold = hidden ? entry.hold : undefined;
    return {
      id: entry.id,
      // The window and origin as the card opens, which settle the heading.
      opening: { window, origin },
      // The heading the hidden layout draws, before the veil settles it.
      drawnHeading: highlight === undefined,
      // Only as the card opens: a card someone types into above it may bring the keyboard back.
      closeKeyboard: !idle && !keepsKeyboard && Keyboard.isVisible(),
      // A card prepared during a hold commits its veil and frame at once, and its content in a
      // background render after (#1611), so the UI thread's timer runs from the first. Prepared
      // past its delay, it is late: it commits whole, at once (#1648).
      deferContent: hold !== undefined && performance.now() < hold.touchAt + hold.delayMs,
      // A long press's menu is timed to its first frame and its entrance's end (#1555).
      originKey: entry.origin?.key,
      hold,
      // A prepared card's content is rendered once: opening it re-renders the card around it,
      // not its content. So is a menu's, whose content reads its own state (#1641). Any other
      // card renders it with the card, as `render` may read other state.
      keepsContent: hidden || entry.request.keepsContent === true,
      // The veil its press armed is already up, or coming at the delay: the card draws none.
      adopted: !idle && adoptMenuVeil(entry.id, entry.origin?.key),
    };
  };
  const [openState, setOpenState] = useState(startOpen);
  let open = openState;
  if (open.id !== entry.id) {
    open = startOpen();
    setOpenState(open);
    setCardHeight(null);
    setSettledHeading(null);
  }
  const fresh = open !== openState;
  const cardHeight = fresh ? null : cardHeightState;
  const measured = cardHeight !== null;
  const settledHeading = fresh ? null : settledHeadingState;
  const showsHeading = settledHeading ?? highlight === undefined;
  const { opening, drawnHeading, closeKeyboard, deferContent, originKey, hold, keepsContent } =
    open;
  // Draws its own veil unless its press's veil is up for it (#1648); the idle shell draws none.
  const ownVeil = !open.adopted && !idle;

  const frame = useOverlayCardFrame(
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

  useEffect(() => {
    if (closeKeyboard && !hidden) Keyboard.dismiss();
  }, [closeKeyboard, hidden]);

  // Fabric lays the card out before this runs and answers measurements synchronously, so
  // the hidden, unbounded first layout is read here and the card re-renders in place
  // before anything is drawn: no wait for `onLayout` to come back through JS.
  // The veil is read first: the heading it settles may change the card's height. When it
  // settles the heading the hidden layout drew, the card's height is read at once, so one
  // render places the card (#1560); otherwise it's read after the heading changes.
  // A deferred card's height is read once its content is in; opened, it is in at once.
  const [contentReady, setContentReady] = useState<number | null>(null);
  const contentIn = !deferContent || !hidden || contentReady === entry.id;
  useLayoutEffect(() => {
    if (contentIn) return;
    const id = entry.id;
    startTransition(() => setContentReady(id));
  }, [contentIn, entry.id]);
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

  const entered = useMemo(() => {
    const id = entry.id;
    return () => {
      overlayEntered(id);
      timingMenuEntered(originKey);
    };
  }, [entry.id, originKey]);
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
  // The card whose hold the UI thread counts; 0 counts none.
  const armed = useSharedValue(0);
  // The kept shell goes back to rest as a menu leaves it (#1648), off the next menu's path: a card
  // coming into the idle shell writes nothing to the UI thread before its entrance, as each write
  // there is a UI-thread commit beside the card's own. One taking the shell straight from another
  // starts from rest here.
  const occupant = useRef<number | null>(null);
  useLayoutEffect(() => {
    const before = occupant.current;
    occupant.current = entry.id;
    if (before === null || before === IDLE.id) return;
    progress.set(0);
    veilShown.set(0);
    veilStarted.set(0);
    placed.set(0);
    armed.set(0);
  }, [entry.id, progress, veilShown, veilStarted, placed, armed]);
  // The veil its press armed is the card's: it shows with the card and goes with it (#1648).
  const { adopted } = open;
  useLayoutEffect(() => {
    if (!adopted) return undefined;
    const id = entry.id;
    return () => menuVeilClosed(id);
  }, [adopted, entry.id]);
  useLayoutEffect(() => {
    if (adopted && measured && !hidden && !entry.closing) menuVeilOpened(entry.id);
    if (adopted && entry.closing) menuVeilClosed(entry.id);
  }, [adopted, measured, hidden, entry.closing, entry.id]);
  useLayoutEffect(() => {
    if (hold === undefined) return undefined;
    const due = hold.touchAt + hold.delayMs;
    const { shown } = hold;
    // Its press's veil shows itself at the delay; the card then shows only itself.
    const withVeil = !adopted;
    const id = entry.id;
    armed.set(id);
    scheduleOnUI(() => {
      "worklet";
      const tick = (at: number): void => {
        if (armed.get() !== id) return;
        if (at >= due) {
          const veil = withVeil && veilStarted.get() === 0;
          if (veil) {
            veilStarted.set(1);
            veilShown.set(withTiming(1, { duration: TAP_ANIMATION_MS, easing: EASE }));
          }
          const card = placed.get() === 1;
          if (card) progress.set(withTiming(1, { duration: TAP_ANIMATION_MS, easing: EASE }));
          if (veil || card) scheduleOnRN(shown, at, card);
          if (card) return;
        }
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    return () => armed.set(0);
  }, [hold, adopted, entry.id, armed, veilShown, veilStarted, placed, progress]);
  // Only a hold's count reads these: a card opened by JS writes neither (#1648).
  const counted = hold !== undefined;
  useLayoutEffect(() => {
    if (measured && counted) placed.set(1);
  }, [measured, counted, placed]);
  // Opened by JS: its own entrance takes over from the UI thread's.
  useLayoutEffect(() => {
    if (!hidden && counted) armed.set(0);
  }, [hidden, counted, armed]);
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
            {!ownVeil ? null : ring === undefined ? (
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
            {highlight !== undefined && frontmost && ownVeil && (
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
          accessibilityLabel={idle ? undefined : entry.request.label}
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
              borderRadius: OVERLAY_RADIUS,
              overflow: "hidden",
              paddingHorizontal: OVERLAY_PADDING.horizontal,
              paddingVertical: OVERLAY_PADDING.vertical,
            },
            cardStyle,
          ]}
        >
          {/* The idle shell records nothing: a glass at no opacity still records each frame. */}
          <Glass backdropId={idle ? null : BACKDROP.root} cornerRadius={OVERLAY_RADIUS} />
          <OnOverlayCard value>
            <OverlayFlowContext value={frame.flow}>
              <CardHeadingContext value={showsHeading}>
                <OverlayId value={entry.id}>
                  <OverlayContentHeight
                    value={Math.max(0, frame.maxHeight - OVERLAY_PADDING.vertical * 2)}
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

/** Where the press's veil sits and what it draws: the same keys always, so none goes stale. */
interface VeilShape {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
  readonly borderWidth: number;
  readonly borderRadius: number;
  readonly borderColor: string;
  readonly backgroundColor: string;
  readonly tint: TintShape;
}
interface TintShape {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
  readonly borderRadius: number;
  readonly backgroundColor: string;
}
const CLEAR = "transparent";
const NO_TINT: TintShape = {
  left: 0,
  top: 0,
  width: 0,
  height: 0,
  borderRadius: 0,
  backgroundColor: CLEAR,
};
const NO_VEIL: VeilShape = {
  left: 0,
  top: 0,
  width: 0,
  height: 0,
  borderWidth: 0,
  borderRadius: 0,
  borderColor: CLEAR,
  backgroundColor: CLEAR,
  tint: NO_TINT,
};

/** The view id of the press's veil. */
export const MENU_VEIL_ID = "menuVeil";
/** How long at most a finger rests before its veil is laid out: half the delay, up to this. */
const VEIL_REST_MAX_MS = 150;

/**
 * The long-press menu's veil, mounted with the host and armed by the press itself (#1648). A
 * press that opens a menu arms it as the finger goes down: JS places it around the row, and the
 * UI thread shows it at the delay, counted from the touch on the frame clock, whatever JS is
 * doing then. The menu that press opens draws no veil of its own and takes this one away.
 */
function MenuVeil() {
  const window = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const scrim = useThemeColor("scrim");
  const accent = useThemeColor("accent");
  // What arming reads, kept current without rendering the arm again. The floating chrome is
  // read as it arms: following it would render the veil on every navigation.
  const now = useRef({ window, insets, scrim, accent });
  useLayoutEffect(() => {
    now.current = { window, insets, scrim, accent };
  });
  // The veil's own size: the window, unless edge-to-edge drawing makes it taller.
  const size = useRef<Size | null>(null);
  // Where the veil sits for the arm known as `arm`, laid out by React once the finger rests: at
  // the delay the UI thread then only shows it. A layout committed there by the UI thread took
  // ~100 ms of it on the weak emulator, and the anchor's measurement and the card waited behind
  // it (#1648). A tap lifts before the rest, so it lays nothing out.
  const [laid, setLaid] = useState<{ readonly arm: number; readonly shape: VeilShape }>({
    arm: 0,
    shape: NO_VEIL,
  });
  const shown = useSharedValue(0);
  // The arm the UI thread counts the delay for; 0 counts none.
  const live = useSharedValue(0);
  // The arm whose shape React has committed: the UI thread shows only that one.
  const placed = useSharedValue(0);
  useLayoutEffect(() => {
    if (laid.arm !== 0) placed.set(laid.arm);
  }, [laid.arm, placed]);
  useLayoutEffect(() => {
    let arms = 0;
    // The arm the UI thread counts for, told in JS when its veil shows.
    let told: { readonly mine: number; readonly shown: (atMs: number) => void } | null = null;
    let rest: ReturnType<typeof setTimeout> | null = null;
    const onShown = (mine: number, frame: number): void => {
      if (told?.mine === mine) told.shown(frame);
    };
    const fade = (to: number) => {
      "worklet";
      return withTiming(to, { duration: TAP_ANIMATION_MS, easing: EASE });
    };
    // Worklets made once, so a touch sends only its numbers to the UI thread.
    const count = (mine: number, due: number): void => {
      "worklet";
      if (shown.get() !== 0) shown.set(0);
      live.set(mine);
      const tick = (frame: number): void => {
        if (live.get() !== mine) return;
        // Past the delay, it shows in the first frame its layout is in.
        if (frame < due || placed.get() !== mine) {
          requestAnimationFrame(tick);
          return;
        }
        live.set(0);
        // At once: a fade would commit on the UI thread every frame while JS opens the card.
        shown.set(1);
        scheduleOnRN(onShown, mine, frame);
      };
      requestAnimationFrame(tick);
    };
    // A veil never shown stops counting; one shown fades out.
    const stop = (): void => {
      "worklet";
      live.set(0);
      if (shown.get() !== 0) shown.set(fade(0));
    };
    const showNow = (): void => {
      "worklet";
      live.set(0);
      if (shown.get() !== 1) shown.set(1);
    };
    const stopRest = (): void => {
      if (rest !== null) clearTimeout(rest);
      rest = null;
    };
    setMenuVeilHost({
      arm: (arm) => {
        const at = now.current;
        const room = size.current ?? at.window;
        const highlight = visibleHighlight({
          window: room,
          insets: at.insets,
          chromeBottom: floatingChromeHeight.get(),
          rect: arm.rect,
          onChrome: arm.onChrome,
        });
        const radius = arm.radius ?? ORIGIN_RADIUS;
        const ring = veilRing(room, highlight, radius);
        const colour = withOpacity(at.scrim, SCRIM_OPACITY);
        const next: VeilShape =
          ring === undefined || highlight === undefined
            ? { ...NO_VEIL, width: room.width, height: room.height, backgroundColor: colour }
            : {
                ...ring,
                borderColor: colour,
                backgroundColor: CLEAR,
                tint: {
                  left: highlight.left,
                  top: highlight.top,
                  width: highlight.right - highlight.left,
                  height: highlight.bottom - highlight.top,
                  borderRadius: radius,
                  backgroundColor: withOpacity(at.accent, ORIGIN_TINT_OPACITY),
                },
              };
        arms += 1;
        const mine = arms;
        told = { mine, shown: arm.shown };
        scheduleOnUI(count, mine, arm.touchAt + arm.delayMs);
        stopRest();
        rest = setTimeout(
          () => {
            rest = null;
            if (told?.mine === mine) setLaid({ arm: mine, shape: next });
          },
          Math.min(arm.delayMs / 2, VEIL_REST_MAX_MS),
        );
      },
      hide: () => {
        told = null;
        stopRest();
        scheduleOnUI(stop);
      },
      show: () => scheduleOnUI(showNow),
    });
    return () => {
      stopRest();
      setMenuVeilHost(null);
    };
  }, [shown, live, placed]);

  const veilStyle = useAnimatedStyle(() => ({ opacity: shown.get() }));
  const { tint, ...frame } = laid.shape;
  return (
    <Animated.View
      nativeID={MENU_VEIL_ID}
      pointerEvents="none"
      style={[StyleSheet.absoluteFill, veilStyle]}
      onLayout={({ nativeEvent: { layout } }) => {
        size.current = { width: layout.width, height: layout.height };
      }}
    >
      {/* Plain views, drawn on the RenderThread, as a card's own veil (#1560). */}
      <View style={{ position: "absolute", ...frame }} />
      <View style={{ position: "absolute", ...tint }} />
    </Animated.View>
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
