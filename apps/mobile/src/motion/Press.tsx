import { createLongPressIntent, displayNames, longPressPrepareWaitMs, MOTION_MS } from "@wave/core";
import * as Haptics from "expo-haptics";
import {
  memo,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentRef,
  type ReactNode,
  type RefObject,
} from "react";
import {
  Pressable,
  type GestureResponderEvent,
  type PressableProps,
  type StyleProp,
  type View,
  type ViewStyle,
} from "react-native";
import {
  createAnimatedComponent,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import { withUniwind } from "uniwind";

import { easeOutExpo } from "@/motion/easeOutExpo";
import { OnFloatingChrome } from "@/chrome/onFloatingChrome";
import { useLocalisation } from "@/localisation/localisation";
import { countPressed } from "@/lib/interactionCounts";
import { menuPress } from "@/lib/menuPress";
import {
  dismissOverlaysFrom,
  dropPreparedFrom,
  revealPreparedFrom,
  useIsOverlayOrigin,
} from "@/overlay/overlay";
import { useLongPressDelayMs } from "@/settings/longPressDelay";

import { cancelHeldTouch, holdTouch, moveHeldTouch, releaseHeldTouch } from "./heldTouch";
import { measurePressed, type Measurable, type PressedPlace } from "./measureRect";
import { armMenuPreview } from "./menuPreview";
import { opensOnlyMenu } from "./menuLongPress";
import { listenForAnchoredMenu } from "./menuRequest";
import { runPressedAt, type PreparedHold } from "./pressedRect";
import { pointOf, useRestIntent, type RestIntent } from "./restIntent";
import { traceLongPress } from "./longPressTrace";
import {
  beginLongPressTiming,
  cancelLongPressTiming,
  cardLongPressTiming,
  veilLongPressTiming,
} from "./longPressTiming";

const AnimatedPressable = withUniwind(createAnimatedComponent(Pressable));

/** Hands each `Press` its own key (`PressedElement.key`). */
let lastKey = 0;

/** Ease-out exponential: fast to respond, quiet to settle. */

/** A press's own style. Its opacity goes in `opacity`: one here is lost to the press animation. */
export type PressStyle = StyleProp<Omit<ViewStyle, "opacity"> & { opacity?: never }>;

type Props = Omit<PressableProps, "children" | "style"> & {
  className?: string;
  /** Selection state for roles such as tabs; React Native Web forwards this as aria-selected. */
  accessibilitySelected?: boolean;
  style?: PressStyle;
  /** How opaque it is at rest; the press animation dims from here. */
  opacity?: number;
  children: ReactNode;
  /** Its label is said exactly as given, as `Text`'s `verbatim` draws words. */
  verbatim?: boolean | undefined;
  /** Haptic on press: `selection` for light taps, `impact` for actions like play/favorite. */
  haptic?: "selection" | "impact";
  /** How far the target sinks on press; large tiles sink less than small buttons. */
  depth?: number;
  /** `none` keeps virtualized controls out of Reanimated's animated-style registry. */
  motion?: "animated" | "none";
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
   * False: a card it opens leaves it under the veil, with no highlight of its own (Now
   * Playing's cover, whose hold opens the song's sheet).
   */
  menuHighlight?: boolean;
  /**
   * Its long press only opens a card (#1611): once the finger rests, `Press` runs [onLongPress]
   * early, its card prepared hidden, and the UI thread shows it at the delay. `Press` gives the
   * long press's haptic itself, at the delay. An [onLongPress] marked by `menuLongPress` does
   * the same without it (#1645).
   */
  preparesMenu?: boolean;
  /**
   * Called once the finger rests still on it, before the lift (`restIntent`): a tile that
   * navigates builds its screen there (#1603). What it returns runs if a scroll takes the touch.
   */
  onIntent?: RestIntent | undefined;
};

/** A press's animation once it has one: what it sinks by, and the style that shows it. */
interface Motion {
  readonly pressed: SharedValue<number>;
  readonly lit: SharedValue<number>;
  readonly style: ReturnType<typeof useAnimatedStyle>;
}

/**
 * A press's sink-and-dim animation, mounted the first time it is touched or
 * highlighted (#1423): a screen of tiles makes no shared values or animated
 * styles until one is. It starts towards where the press already is
 * ([pressedTarget]) and hands its values to [onReady].
 */
const PressMotion = memo(function PressMotion({
  pressedTarget,
  litAtMount,
  highlighted,
  depth,
  restingOpacity,
  reduceMotion,
  onReady,
}: {
  pressedTarget: RefObject<number>;
  litAtMount: boolean;
  highlighted: boolean;
  depth: number;
  restingOpacity: number;
  reduceMotion: boolean;
  onReady: (motion: Motion) => void;
}) {
  const pressed = useSharedValue(0);
  const lit = useSharedValue(litAtMount ? 1 : 0);
  const style = useAnimatedStyle(() => {
    const amount = Math.max(pressed.get(), lit.get());
    return {
      opacity: restingOpacity * (1 - amount * 0.35),
      transform: [{ scale: reduceMotion ? 1 : 1 - amount * depth }],
    };
  });
  useLayoutEffect(() => {
    onReady({ pressed, lit, style });
  }, [onReady, pressed, lit, style]);
  // A finger already down when this mounted sinks it now.
  useLayoutEffect(() => {
    if (pressedTarget.current !== 0)
      pressed.set(
        withTiming(pressedTarget.current, { duration: MOTION_MS.tap, easing: easeOutExpo }),
      );
  }, [pressed, pressedTarget]);
  // Highlighted sinks and dims just like a press, with the same timing.
  useEffect(() => {
    const value = highlighted ? 1 : 0;
    lit.set(withTiming(value, { duration: MOTION_MS.tap, easing: easeOutExpo }));
  }, [highlighted, lit]);
  return null;
});

/**
 * Where [PressMotion] mounts: this leaf keeps whether it has, so a first touch
 * ([arm]) re-renders only it, and `Press` renders once, when the motion hands
 * over the style to attach (#1423). Highlighted mounts it at once.
 */
const PressMotionSlot = memo(function PressMotionSlot({
  onArm,
  highlighted,
  ...motion
}: Omit<Parameters<typeof PressMotion>[0], "litAtMount"> & {
  /** Hands `Press` what mounts the motion, or null once it has. */
  onArm: (arm: (() => void) | null) => void;
}) {
  const [mounted, setMounted] = useState(highlighted);
  if (highlighted && !mounted) setMounted(true);
  const [litAtMount] = useState(highlighted);
  useLayoutEffect(() => {
    onArm(mounted ? null : () => setMounted(true));
  }, [onArm, mounted]);
  return mounted ? (
    <PressMotion {...motion} highlighted={highlighted} litAtMount={litAtMount} />
  ) : null;
});

/**
 * Every tappable thing in Wave. The press animation takes 140 ms; the system's
 * reduce-motion setting makes it an instant dim instead. A long-press fires
 * after the delay set in Settings (long-press delay) unless the caller passes
 * its own `delayLongPress`.
 */
export function Press({
  haptic,
  depth = 0.04,
  motion: motionMode = "animated",
  style: staticStyle,
  opacity = 1,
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
  menuHighlight = true,
  preparesMenu: preparesMenuProp = false,
  onTouchStart,
  onTouchMove,
  onTouchEnd,
  onTouchCancel,
  children,
  accessibilityState,
  accessibilityLabel,
  verbatim = false,
  onIntent,
  ...rest
}: Props) {
  const animate = motionMode === "animated";
  const longPressDelay = useLongPressDelayMs();
  // A handler marked as only opening a menu prepares it too (#1645).
  const preparesMenu = preparesMenuProp || opensOnlyMenu(onLongPress);
  const reduceMotion = useReducedMotion();
  const { language } = useLocalisation();
  // The animation mounts on the first touch or highlight and stays (`PressMotionSlot`).
  const armMotion = useRef<(() => void) | null>(null);
  const [onArm] = useState(() => (arm: (() => void) | null) => {
    armMotion.current = arm;
  });
  const [motion, setMotion] = useState<Motion | null>(null);
  const motionRef = useRef<Motion | null>(null);
  const pressedTarget = useRef(0);
  const [onMotionReady] = useState(() => (ready: Motion) => {
    motionRef.current = ready;
    setMotion(ready);
  });
  const view = useRef<ComponentRef<typeof View>>(null);
  // This press's finger long-pressed and is still down: it reports where it goes (`heldTouch`).
  const holding = useRef(false);
  const [intent] = useState(createLongPressIntent);
  const touchAt = useRef(0);
  // The touch's native timestamp: a menu's timing counts from the finger down (#1555).
  const touchStamp = useRef(0);
  // A menu prepared during the hold (#1611): where the finger went down and is now, the timer
  // that prepares it once the finger rests, and whether its handler opened a card (null: running).
  const touchPoint = useRef<{ x: number; y: number } | undefined>(undefined);
  const lastPoint = useRef<{ x: number; y: number } | undefined>(undefined);
  const prepareTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const preview = useRef<(() => void) | undefined>(undefined);
  const preparedOpened = useRef<boolean | null>(null);
  const delay = delayLongPress ?? longPressDelay;
  const [key] = useState(() => ++lastKey);
  // Opened the card on screen: screen readers call it selected until the card closes.
  const origin = useIsOverlayOrigin(key);
  const onChrome = useContext(OnFloatingChrome);
  const restIntent = useRestIntent(onIntent);

  // A row that unmounts mid-hold can't report the finger lifting.
  useEffect(
    () => () => {
      preview.current?.();
      intent.cancel();
      if (prepareTimer.current !== null) clearTimeout(prepareTimer.current);
      dropPreparedFrom(key);
      cancelLongPressTiming(key);
      menuPress.end(key);
      traceLongPress(key, "unmount");
      if (holding.current) cancelHeldTouch();
    },
    [intent, key],
  );

  // Where this sits now (or the view it highlights as), for a menu to float next to: read from
  // the shadow tree in this call, no native round trip (#1651). It is measured sunk by its press
  // feedback, so the rect is grown back to its resting size.
  const place = (): PressedPlace =>
    !menuHighlight
      ? { rect: undefined, radius: undefined }
      : measurePressed(view.current, {
          scale:
            reduceMotion || motionRef.current === null
              ? 1
              : 1 - Math.max(motionRef.current.pressed.get(), motionRef.current.lit.get()) * depth,
          highlight:
            highlightAs === undefined
              ? undefined
              : { view: highlightAs.view.current, radius: highlightAs.radius },
        });

  // Runs a handler that may open a menu at once, with where this sits as the pressed rect.
  // Returns whether it opened one.
  const runAnchored = (
    handler: () => void,
    admit = () => true,
    menuAllowed?: () => boolean,
    hold?: PreparedHold,
    nothingOpened?: () => void,
  ): boolean => {
    const { rect, radius } = place();
    return (
      admit() &&
      runPressedAt(rect, handler, { key, onChrome, radius, menuAllowed, hold, nothingOpened })
    );
  };

  // Keep anchored menu requests on the current handler and measured position.
  const latestRunAnchored = useRef(runAnchored);
  useEffect(() => {
    latestRunAnchored.current = runAnchored;
  });

  useEffect(() => {
    if (menuRequestId === undefined || onMenuRequest === undefined) return;
    return listenForAnchoredMenu(
      menuRequestId,
      () => void latestRunAnchored.current(onMenuRequest),
    );
  }, [menuRequestId, onMenuRequest]);

  // A long press called off: a card it prepared goes, and its timer stops.
  const stopPreview = (): void => {
    preview.current?.();
    preview.current = undefined;
  };
  const dropPrepared = (): void => {
    stopPreview();
    if (prepareTimer.current !== null) clearTimeout(prepareTimer.current);
    prepareTimer.current = null;
    dropPreparedFrom(key);
  };

  // A long press that opened no menu lets the finger go again.
  const openedNothing = (request: number): void => {
    stopPreview();
    cancelLongPressTiming(key);
    menuPress.end(key);
    if (intent.cancel(request) && holding.current) {
      holding.current = false;
      cancelHeldTouch();
    }
  };

  // The menu's handler, or the read it went on to, is over and no card comes (#2612): the shell
  // the touch alone put up goes. Before the delay, the long press still has to come and find that.
  const nothingToOpen = (request: number): void => {
    if (!intent.allows(request)) return;
    stopPreview();
    preparedOpened.current = false;
    if (!intent.hidden(request)) openedNothing(request);
  };

  // The finger rested (#1611): the menu's handler runs now, its card hidden until the delay.
  const prepare = (event: GestureResponderEvent): void => {
    prepareTimer.current = null;
    if (onLongPress == null) return;
    const request = intent.prepare();
    traceLongPress(key, "prepare", `request=${request}`);
    if (request === null) return;
    preparedOpened.current = null;
    const allowed = () => intent.allows(request);
    const hold: PreparedHold = {
      touchAt: touchStamp.current,
      delayMs: delay,
      hidden: () => intent.hidden(request),
      // The UI thread showed the veil at the delay: the long press is on, without Pressability's
      // JS timer, which began only when JS heard the touch.
      shown: (atMs, card) => {
        veilLongPressTiming(key, atMs);
        longPress();
        if (card) {
          cardLongPressTiming(key, atMs);
          // Its first frame is drawn: background work may go on (#1652).
          menuPress.end(key);
        }
      },
    };
    let opened = false;
    try {
      opened = runAnchored(
        () => onLongPress(event),
        allowed,
        allowed,
        hold,
        () => nothingToOpen(request),
      );
    } finally {
      // A handler that throws opens nothing either.
      if (opened) preparedOpened.current = true;
      else nothingToOpen(request);
      traceLongPress(key, "prepare-ended", `request=${request} cardRequested=${opened}`);
    }
  };

  // The finger stays down as a long-press menu opens and can slide onto an entry
  // (slide to choose). A long-press that opens no menu (a tab's) lets it go again.
  const longPress = (event?: GestureResponderEvent): void => {
    if (onLongPress == null) return;
    const request = intent.request();
    traceLongPress(
      key,
      "threshold",
      `request=${request} elapsed=${(performance.now() - touchAt.current).toFixed(1)}`,
    );
    if (request === null) return;
    // Only an engaged hold rules out the tap. Preparing a hidden card still allows it.
    restIntent.taken();
    if (preparesMenu) void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    if (intent.prepared(request)) {
      // Its handler ran during the hold: the card it prepared opens in place.
      const point = event === undefined ? lastPoint.current : pointOf(event);
      if (point !== undefined) {
        holding.current = true;
        holdTouch(point);
      }
      beginLongPressTiming(key, touchStamp.current, delay);
      const revealed = revealPreparedFrom(key);
      traceLongPress(key, "prepared-opened", `request=${request} revealed=${revealed}`);
      // A handler still reading opens its card once done, as it would have.
      if (preparedOpened.current === false) openedNothing(request);
      return;
    }
    if (event === undefined) return;
    // A handler may read before it opens its card; retain the event past this call.
    event.persist();
    const point = pointOf(event);
    if (point !== undefined) {
      holding.current = true;
      holdTouch(point);
    }
    let opened = false;
    try {
      opened = runAnchored(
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
        undefined,
        () => nothingToOpen(request),
      );
    } finally {
      traceLongPress(key, "handler-ended", `request=${request} cardRequested=${opened}`);
      if (!opened) openedNothing(request);
    }
  };

  // A tap of a press that prepares its menu: the UI thread may have opened the menu before JS
  // heard the finger rise. Rising after the delay keeps the menu; before it, the tap runs.
  const tap = (event: GestureResponderEvent, run: (event: GestureResponderEvent) => void): void => {
    const lift = intent.tap(event.nativeEvent.timestamp);
    traceLongPress(key, "tap", lift);
    if (lift === "menu") return;
    if (lift === "late") {
      cancelLongPressTiming(key);
      if (holding.current) {
        holding.current = false;
        cancelHeldTouch();
      }
      dropPrepared();
      dismissOverlaysFrom(key);
    }
    run(event);
  };

  const animateTo = (value: number) => {
    if (!animate) return;
    pressedTarget.current = value;
    if (motionRef.current === null) armMotion.current?.();
    else
      motionRef.current.pressed.set(
        withTiming(value, { duration: MOTION_MS.tap, easing: easeOutExpo }),
      );
  };

  return (
    <AnimatedPressable
      {...rest}
      // A label names songs' artists and albums as `Text` draws them (#2739).
      accessibilityLabel={
        verbatim || !accessibilityLabel
          ? accessibilityLabel
          : displayNames(accessibilityLabel, language)
      }
      accessibilityState={origin ? { ...accessibilityState, selected: true } : accessibilityState}
      ref={view}
      onPress={
        onPress == null
          ? onPress
          : preparesMenu
            ? (event) => tap(event, onPress)
            : opensMenu
              ? (event) => void runAnchored(() => onPress(event))
              : onPress
      }
      onLongPress={onLongPress == null ? undefined : longPress}
      delayLongPress={delay}
      onTouchStart={(event) => {
        if (animate) armMotion.current?.();
        touchAt.current = performance.now();
        touchStamp.current = event.nativeEvent.timestamp;
        intent.begin(touchStamp.current, delay);
        // Background work waits until this press ends or its menu draws (#1652).
        if (onLongPress != null) menuPress.down(key, touchStamp.current);
        traceLongPress(key, "touch-start", `delay=${delay}`);
        if (preparesMenu && onLongPress != null) {
          touchPoint.current = lastPoint.current = pointOf(event);
          dropPrepared();
          // Counted from the finger down: JS may have heard the touch late, and then a tap's lift
          // is queued behind it, so it still waits for that lift to drop it (#1645).
          const rested = longPressPrepareWaitMs(touchAt.current - touchStamp.current);
          event.persist();
          preview.current = armMenuPreview(place, {
            touchAt: touchStamp.current,
            delayMs: delay,
            onChrome,
            shown: (at) => {
              veilLongPressTiming(key, at);
              longPress(event);
            },
          });
          prepareTimer.current = setTimeout(() => prepare(event), rested);
        }
        restIntent.touchStart(event);
        onTouchStart?.(event);
      }}
      onTouchMove={(event) => {
        const point = pointOf(event);
        if (holding.current && point !== undefined) moveHeldTouch(point);
        if (preparesMenu && point !== undefined && touchPoint.current !== undefined) {
          lastPoint.current = point;
          const moved = Math.hypot(point.x - touchPoint.current.x, point.y - touchPoint.current.y);
          if (intent.moved(moved)) dropPrepared();
        }
        restIntent.touchMove(event);
        onTouchMove?.(event);
      }}
      onTouchEnd={(event) => {
        stopPreview();
        if (intent.release()) dropPrepared();
        menuPress.end(key);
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
        dropPrepared();
        menuPress.end(key);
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
      style={[staticStyle, opacity !== 1 && { opacity }, motion?.style]}
      onPressIn={(event) => {
        countPressed();
        animateTo(1);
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
        if (cancelled) {
          dropPrepared();
          cancelLongPressTiming(key);
          menuPress.end(key);
        }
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
        animateTo(0);
        onPressOut?.(event);
      }}
    >
      {children}
      {animate && (
        <PressMotionSlot
          onArm={onArm}
          pressedTarget={pressedTarget}
          highlighted={highlighted}
          depth={depth}
          restingOpacity={opacity}
          reduceMotion={reduceMotion}
          onReady={onMotionReady}
        />
      )}
    </AnimatedPressable>
  );
}
