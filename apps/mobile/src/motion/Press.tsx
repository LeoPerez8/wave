import { createLongPressIntent, splitPressStyle } from "@wave/core";
import * as Haptics from "expo-haptics";
import {
  useContext,
  useEffect,
  useRef,
  useState,
  type ComponentRef,
  type ReactNode,
  type Ref,
  type RefObject,
} from "react";
import {
  Pressable,
  StyleSheet,
  type GestureResponderEvent,
  type LayoutChangeEvent,
  type PressableProps,
  type StyleProp,
  type View,
  type ViewStyle,
} from "react-native";
import { useReducedMotion } from "react-native-reanimated";
import { withUniwind } from "uniwind";

import { OnFloatingChrome } from "@/chrome/onFloatingChrome";
import { NativePress, type NativePressHandle } from "@/glass/pressView";
import { dismissOverlaysFrom, useIsOverlayOrigin } from "@/overlay/overlay";
import { useLongPressDelayMs } from "@/settings/longPressDelay";

import { cancelHeldTouch, holdTouch, moveHeldTouch, releaseHeldTouch } from "./heldTouch";
import { measurePressed, type Measurable } from "./measureRect";
import { listenForAnchoredMenu } from "./menuRequest";
import { runPressedAt } from "./pressedRect";
import { HandOverPress } from "./pressHandle";
import { useRestIntent, type RestIntent } from "./restIntent";
import { traceLongPress } from "./longPressTrace";
import { beginLongPressTiming, cancelLongPressTiming } from "./longPressTiming";

/** Hands each `Press` its own key (`PressedElement.key`). */
let lastKey = 0;

type Props = Omit<PressableProps, "children" | "style"> & {
  className?: string;
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
  /** Haptic on press: `selection` for light taps, `impact` for actions like play/favorite. */
  haptic?: "selection" | "impact";
  /** How far the target sinks on press; large tiles sink less than small buttons. */
  depth?: number;
  /**
   * Its tap opens a card (a menu floats next to it, `pressedRect`), as a
   * long-press does: it stays highlighted while the card is open.
   */
  opensMenu?: boolean;
  /** A one-shot request to open this press's existing anchored menu. */
  menuRequestId?: string;
  /** The menu handler used by a long press and by [menuRequestId]. */
  onMenuRequest?: (() => void) | undefined;
  /** Looks pressed without a touch of its own (e.g. the menu entry a sliding finger is over). */
  highlighted?: boolean;
  /**
   * A card it opens anchors to this view, which is highlighted in its place with
   * corners rounded by `radius` (the Library | Online toggle's whole pill for either
   * segment). The view mustn't sink with the press feedback.
   */
  highlightAs?: { readonly view: RefObject<Measurable | null>; readonly radius: number };
  /**
   * Called once the finger rests still on it, before the lift (`restIntent`): a tile that
   * navigates builds its screen there (#1603). What it returns runs if a scroll takes the touch.
   */
  onIntent?: RestIntent | undefined;
};

type BoxProps = Omit<PressableProps, "style"> & {
  style?: StyleProp<ViewStyle>;
  className?: string;
  depth: number;
  highlighted: boolean;
  reduceMotion: boolean;
  pressEnabled: boolean;
  boxRef: Ref<NativePressHandle>;
  pressableRef: Ref<ComponentRef<typeof View>>;
  onLayout?: ((event: LayoutChangeEvent) => void) | undefined;
};

/**
 * A press's two views (#1610): the native box that sinks and dims on the UI thread
 * (`WavePressView`) and the plain `Pressable` inside it. The style (its classes resolved by
 * uniwind) is split between them: the box takes where the press sits, the `Pressable` how it
 * looks and lays out its children, filling the box.
 */
const PressBox = withUniwind(function PressBox({
  style,
  className: _resolved,
  depth,
  highlighted,
  reduceMotion,
  pressEnabled,
  boxRef,
  pressableRef,
  onLayout,
  ...pressable
}: BoxProps) {
  const { box, content } = splitPressStyle(
    StyleSheet.flatten(style as Parameters<typeof StyleSheet.flatten>[0]) as
      Readonly<Record<string, unknown>> | undefined,
  );
  return (
    <NativePress
      ref={boxRef}
      style={box as ViewStyle}
      onLayout={onLayout}
      depth={depth}
      highlighted={highlighted}
      reduceMotion={reduceMotion}
      pressEnabled={pressEnabled}
    >
      <Pressable {...pressable} ref={pressableRef} style={content as ViewStyle} />
    </NativePress>
  );
});

/** Tells the native box what JS heard, for a touch it may not have seen (the hit slop). */
const stampOf = ({ nativeEvent }: GestureResponderEvent): number | undefined =>
  typeof nativeEvent?.timestamp === "number" ? nativeEvent.timestamp : undefined;

/** Where a touch event's finger is in the window, if it carries one. */
const pointOf = ({ nativeEvent }: GestureResponderEvent) =>
  Number.isFinite(nativeEvent.pageX) && Number.isFinite(nativeEvent.pageY)
    ? { x: nativeEvent.pageX, y: nativeEvent.pageY }
    : undefined;

/**
 * Every tappable thing in Wave. The press sinks and dims over 140 ms, drawn by a
 * native box from the finger down (#1610); the system's reduce-motion setting
 * makes it a dim with no sink. A long-press fires
 * after the delay set in Settings (long-press delay) unless the caller passes
 * its own `delayLongPress`.
 */
export function Press({
  haptic,
  depth = 0.04,
  style: staticStyle,
  onPressIn,
  onPressOut,
  onPress,
  onLongPress,
  delayLongPress,
  opensMenu = false,
  menuRequestId,
  onMenuRequest,
  highlighted = false,
  highlightAs,
  onTouchStart,
  onTouchMove,
  onTouchEnd,
  onTouchCancel,
  children,
  accessibilityState,
  onIntent,
  ...rest
}: Props) {
  const longPressDelay = useLongPressDelayMs();
  const reduceMotion = useReducedMotion();
  // The native box draws the press feedback; JS only tells it what it may have missed.
  const box = useRef<NativePressHandle>(null);
  const view = useRef<ComponentRef<typeof View>>(null);
  // This press's finger long-pressed and is still down: it reports where it goes (`heldTouch`).
  const holding = useRef(false);
  const [intent] = useState(createLongPressIntent);
  const touchAt = useRef(0);
  // The touch's native timestamp: a menu's timing counts from the finger down (#1555).
  const touchStamp = useRef(0);
  const [key] = useState(() => ++lastKey);
  // Opened the card on screen: screen readers call it selected until the card closes.
  const origin = useIsOverlayOrigin(key);
  const onChrome = useContext(OnFloatingChrome);
  const handOver = useContext(HandOverPress);
  const restIntent = useRestIntent(onIntent);

  // A row that unmounts mid-hold can't report the finger lifting.
  useEffect(
    () => () => {
      intent.cancel();
      cancelLongPressTiming(key);
      traceLongPress(key, "unmount");
      if (holding.current) cancelHeldTouch();
    },
    [intent, key],
  );

  // Runs a handler that may open a menu, measuring where this sits first (or the
  // view it highlights as) so the menu can float next to it. The sink is the native
  // box's own, which the measure never sees: it reads the resting rect. Resolves with
  // whether it opened one.
  const runAnchored = (
    handler: () => void,
    admit = () => true,
    menuAllowed?: () => boolean,
  ): Promise<boolean> =>
    measurePressed(view.current, {
      highlight:
        highlightAs === undefined
          ? undefined
          : { view: highlightAs.view.current, radius: highlightAs.radius },
    }).then(
      ({ rect, radius }) =>
        admit() && runPressedAt(rect, handler, { key, onChrome, radius, menuAllowed }),
    );

  // Hands itself to the view around it that asked (a Design preview state), as it is now.
  const latestRunAnchored = useRef(runAnchored);
  useEffect(() => {
    latestRunAnchored.current = runAnchored;
  });
  useEffect(
    () => handOver?.({ key, run: (handler) => latestRunAnchored.current(handler) }),
    [handOver, key],
  );

  useEffect(() => {
    if (menuRequestId === undefined || onMenuRequest === undefined) return;
    return listenForAnchoredMenu(
      menuRequestId,
      () => void latestRunAnchored.current(onMenuRequest),
    );
  }, [menuRequestId, onMenuRequest]);

  // The finger stays down as a long-press menu opens and can slide onto an entry
  // (slide to choose). A long-press that opens no menu (a tab's) lets it go again.
  const longPress = (event: GestureResponderEvent): void => {
    if (onLongPress == null) return;
    const request = intent.request();
    traceLongPress(
      key,
      "threshold",
      `request=${request} elapsed=${(performance.now() - touchAt.current).toFixed(1)}`,
    );
    if (request === null) return;
    // The handler runs after a native measurement; retain the event across that await.
    event.persist();
    const point = pointOf(event);
    if (point !== undefined) {
      holding.current = true;
      holdTouch(point);
    }
    void runAnchored(
      () => onLongPress(event),
      () => {
        const admitted = intent.open(request);
        if (admitted)
          beginLongPressTiming(key, touchStamp.current, delayLongPress ?? longPressDelay);
        traceLongPress(
          key,
          admitted ? "measurement-admitted" : "measurement-discarded",
          `request=${request}`,
        );
        return admitted;
      },
      () => {
        const allowed = intent.allows(request);
        if (!allowed) cancelLongPressTiming(key);
        traceLongPress(
          key,
          allowed ? "async-menu-admitted" : "async-menu-discarded",
          `request=${request}`,
        );
        return allowed;
      },
    ).then((opened) => {
      traceLongPress(key, "handler-ended", `request=${request} cardRequested=${opened}`);
      if (!opened) cancelLongPressTiming(key);
      if (!opened && intent.cancel(request) && holding.current) {
        holding.current = false;
        cancelHeldTouch();
      }
    });
  };

  return (
    <PressBox
      {...rest}
      depth={depth}
      highlighted={highlighted}
      reduceMotion={reduceMotion}
      pressEnabled={!(rest.disabled ?? accessibilityState?.disabled ?? false)}
      boxRef={box}
      pressableRef={view}
      accessibilityState={origin ? { ...accessibilityState, selected: true } : accessibilityState}
      onPress={
        opensMenu && onPress != null ? (event) => void runAnchored(() => onPress(event)) : onPress
      }
      onLongPress={onLongPress == null ? undefined : longPress}
      delayLongPress={delayLongPress ?? longPressDelay}
      onTouchStart={(event) => {
        intent.begin();
        touchAt.current = performance.now();
        touchStamp.current = event.nativeEvent.timestamp;
        traceLongPress(key, "touch-start", `delay=${delayLongPress ?? longPressDelay}`);
        restIntent.touchStart(event);
        onTouchStart?.(event);
      }}
      onTouchMove={(event) => {
        const point = pointOf(event);
        if (holding.current && point !== undefined) moveHeldTouch(point);
        restIntent.touchMove(event);
        onTouchMove?.(event);
      }}
      onTouchEnd={(event) => {
        intent.release();
        restIntent.lifted();
        traceLongPress(key, "touch-end", `held=${holding.current}`);
        if (holding.current) {
          holding.current = false;
          const point = pointOf(event);
          if (point === undefined) cancelHeldTouch();
          else releaseHeldTouch(point);
        }
        onTouchEnd?.(event);
      }}
      onTouchCancel={(event) => {
        intent.cancel();
        restIntent.taken();
        cancelLongPressTiming(key);
        traceLongPress(key, "touch-cancel", `held=${holding.current}`);
        if (holding.current) {
          holding.current = false;
          cancelHeldTouch();
          dismissOverlaysFrom(key);
        }
        onTouchCancel?.(event);
      }}
      style={staticStyle}
      onPressIn={(event) => {
        const stamp = stampOf(event);
        if (stamp !== undefined) void box.current?.pressIn(stamp);
        if (haptic === "selection") void Haptics.selectionAsync();
        if (haptic === "impact") void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        onPressIn?.(event);
      }}
      onPressOut={(event) => {
        // Pressability forwards the responder event here. A native scroll can
        // terminate the press before React's scrollEnabled=false reaches it.
        // An ordinary slide out of the row after opening must keep the menu.
        const terminated = event.dispatchConfig?.registrationName === "onResponderTerminate";
        const cancelled = terminated ? intent.cancel() : intent.leave();
        if (terminated) restIntent.taken();
        if (cancelled) cancelLongPressTiming(key);
        traceLongPress(
          key,
          "press-out",
          `terminated=${terminated} cancelled=${cancelled} held=${holding.current}`,
        );
        if (cancelled && holding.current) {
          holding.current = false;
          cancelHeldTouch();
          if (terminated) dismissOverlaysFrom(key);
        }
        const stamp = stampOf(event);
        if (stamp !== undefined) void box.current?.release(stamp);
        onPressOut?.(event);
      }}
    >
      {handOver === undefined ? (
        children
      ) : (
        // Only the outermost Press is handed over.
        <HandOverPress value={undefined}>{children}</HandOverPress>
      )}
    </PressBox>
  );
}
