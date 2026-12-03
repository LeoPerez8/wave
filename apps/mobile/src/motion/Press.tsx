import { createLongPressIntent, longPressPrepareWaitMs } from "@wave/core";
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
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import { withUniwind } from "uniwind";

import { OnFloatingChrome } from "@/chrome/onFloatingChrome";
import { menuPress } from "@/lib/menuPress";
import {
  dismissOverlaysFrom,
  dropPreparedFrom,
  revealPreparedFrom,
  useIsOverlayOrigin,
} from "@/overlay/overlay";
import { useLongPressDelayMs } from "@/settings/longPressDelay";

import { cancelHeldTouch, holdTouch, moveHeldTouch, releaseHeldTouch } from "./heldTouch";
import { armMenuVeil, disarmMenuVeil } from "@/overlay/menuVeil";

import { measurePressed, type Measurable, type PressedPlace } from "./measureRect";
import { opensOnlyMenu } from "./menuLongPress";
import { listenForAnchoredMenu } from "./menuRequest";
import { runPressedAt, type PreparedHold } from "./pressedRect";
import { HandOverPress } from "./pressHandle";
import { useRestIntent, type RestIntent } from "./restIntent";
import { traceLongPress } from "./longPressTrace";
import {
  beginLongPressTiming,
  cancelLongPressTiming,
  cardLongPressTiming,
  veilLongPressTiming,
} from "./longPressTiming";
import { TAP_ANIMATION_MS } from "./timing";

const AnimatedPressable = withUniwind(createAnimatedComponent(Pressable));

/** Hands each `Press` its own key (`PressedElement.key`). */
let lastKey = 0;

/** Ease-out exponential: fast to respond, quiet to settle. */
const EASE = Easing.out(Easing.exp);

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
   * Its long press only opens a card (#1611): once the finger rests, `Press` runs [onLongPress]
   * early, its card prepared hidden, and the UI thread shows it at the delay. `Press` gives the
   * long press's haptic itself, at the delay. An [onLongPress] marked by `menuLongPress` does
   * the same without it (#1645).
   */
  preparesMenu?: boolean;
  /**
   * Its long press opens a menu card (an item's actions) without preparing it: the host's veil is
   * armed as the finger goes down and shows at the delay, before JS opens the card (#1648). A long
   * press that then opens nothing takes the veil away.
   */
  longPressMenu?: boolean;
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
  reduceMotion,
  onReady,
}: {
  pressedTarget: RefObject<number>;
  litAtMount: boolean;
  highlighted: boolean;
  depth: number;
  reduceMotion: boolean;
  onReady: (motion: Motion) => void;
}) {
  const pressed = useSharedValue(0);
  const lit = useSharedValue(litAtMount ? 1 : 0);
  const style = useAnimatedStyle(() => {
    const amount = Math.max(pressed.get(), lit.get());
    return {
      opacity: 1 - amount * 0.35,
      transform: [{ scale: reduceMotion ? 1 : 1 - amount * depth }],
    };
  });
  useLayoutEffect(() => {
    onReady({ pressed, lit, style });
  }, [onReady, pressed, lit, style]);
  // A finger already down when this mounted sinks it now.
  useLayoutEffect(() => {
    if (pressedTarget.current !== 0)
      pressed.set(withTiming(pressedTarget.current, { duration: TAP_ANIMATION_MS, easing: EASE }));
  }, [pressed, pressedTarget]);
  // Highlighted sinks and dims just like a press, with the same timing.
  useEffect(() => {
    const value = highlighted ? 1 : 0;
    lit.set(withTiming(value, { duration: TAP_ANIMATION_MS, easing: EASE }));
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

/** Where a touch event's finger is in the window, if it carries one. */
const pointOf = ({ nativeEvent }: GestureResponderEvent) =>
  Number.isFinite(nativeEvent.pageX) && Number.isFinite(nativeEvent.pageY)
    ? { x: nativeEvent.pageX, y: nativeEvent.pageY }
    : undefined;

/**
 * Every tappable thing in Wave. The press animation takes 140 ms; the system's
 * reduce-motion setting makes it an instant dim instead. A long-press fires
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
  preparesMenu: preparesMenuProp = false,
  longPressMenu = false,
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
  // A handler marked as only opening a menu prepares it too (#1645).
  const preparesMenu = preparesMenuProp || opensOnlyMenu(onLongPress);
  const reduceMotion = useReducedMotion();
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
  const preparedOpened = useRef<boolean | null>(null);
  // The request whose handler ran during the hold, and this touch's arm of the host's veil
  // (#1648): a newer touch or a call-off makes an older arm's measurement stale.
  const preparing = useRef<number | null>(null);
  const arming = useRef(0);
  // The veil showed at the delay this touch; the card's own frame needn't time it again.
  const veilTimed = useRef(false);
  // The finger down of a `longPressMenu` press, kept: its veil showing opens the menu with it.
  const touchEvent = useRef<GestureResponderEvent | null>(null);
  const delay = delayLongPress ?? longPressDelay;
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
      if (prepareTimer.current !== null) clearTimeout(prepareTimer.current);
      dropPreparedFrom(key);
      disarmMenuVeil(key);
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
    measurePressed(view.current, {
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
  ): boolean => {
    const { rect, radius } = place();
    return admit() && runPressedAt(rect, handler, { key, onChrome, radius, menuAllowed, hold });
  };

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

  // A long press called off: a card it prepared goes, its timer stops, and so does its veil.
  const dropPrepared = (): void => {
    if (prepareTimer.current !== null) clearTimeout(prepareTimer.current);
    prepareTimer.current = null;
    preparing.current = null;
    arming.current += 1;
    dropPreparedFrom(key);
    disarmMenuVeil(key);
  };

  // The finger went down on a row whose long press opens a menu (#1648): the host's veil is
  // armed around the row, and the UI thread shows it at the delay. Nothing runs yet.
  const armVeil = (): void => {
    const arm = arming.current;
    veilTimed.current = false;
    // The row isn't sunk yet: its place is read now, in this call (#1651).
    const { rect, radius } = place();
    armMenuVeil({
      key,
      touchAt: touchStamp.current,
      delayMs: delay,
      rect,
      radius,
      onChrome,
      shown: (atMs) => {
        if (arming.current !== arm) return;
        veilTimed.current = true;
        veilLongPressTiming(key, atMs);
        // A menu prepared during the hold opens now. A tile's or row's menu that isn't prepared
        // opens now too: Pressability's timer runs on the frame the veil was just drawn in, so it
        // would fire a frame later (#1648). A prepared row's menu not yet prepared opens on it.
        const request = preparing.current;
        if (request !== null && intent.hidden(request)) longPress();
        else if (request === null && touchEvent.current !== null) longPress(touchEvent.current);
      },
    });
  };

  // A long press that opened no menu lets the finger go again, and its veil goes.
  const openedNothing = (request: number): void => {
    disarmMenuVeil(key);
    cancelLongPressTiming(key);
    menuPress.end(key);
    if (intent.cancel(request) && holding.current) {
      holding.current = false;
      cancelHeldTouch();
    }
  };

  // The finger rested (#1611): the menu's handler runs now, its card hidden until the delay.
  const prepare = (event: GestureResponderEvent): void => {
    prepareTimer.current = null;
    if (onLongPress == null) return;
    const request = intent.prepare();
    traceLongPress(key, "prepare", `request=${request}`);
    if (request === null) return;
    preparedOpened.current = null;
    preparing.current = request;
    const allowed = () => intent.allows(request);
    const opened = runAnchored(() => onLongPress(event), allowed, allowed, {
      touchAt: touchStamp.current,
      delayMs: delay,
      hidden: () => intent.hidden(request),
      // The UI thread showed the veil at the delay: the long press is on, without Pressability's
      // JS timer, which began only when JS heard the touch.
      shown: (atMs, card) => {
        if (!veilTimed.current) veilLongPressTiming(key, atMs);
        veilTimed.current = true;
        longPress();
        if (card) {
          cardLongPressTiming(key, atMs);
          // Its first frame is drawn: background work may go on (#1652).
          menuPress.end(key);
        }
      },
    });
    preparedOpened.current = opened;
    traceLongPress(key, "prepare-ended", `request=${request} cardRequested=${opened}`);
    // Past the delay already, and nothing to show.
    if (!opened && intent.allows(request) && !intent.hidden(request)) openedNothing(request);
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
    // Opened from the kept finger down: where the finger is now.
    const point = (event === touchEvent.current ? lastPoint.current : undefined) ?? pointOf(event);
    if (point !== undefined) {
      holding.current = true;
      holdTouch(point);
    }
    const opened = runAnchored(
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
    );
    traceLongPress(key, "handler-ended", `request=${request} cardRequested=${opened}`);
    if (!opened) openedNothing(request);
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
    pressedTarget.current = value;
    if (motionRef.current === null) armMotion.current?.();
    else
      motionRef.current.pressed.set(
        withTiming(value, { duration: TAP_ANIMATION_MS, easing: EASE }),
      );
  };

  return (
    <AnimatedPressable
      {...rest}
      accessibilityState={origin ? { ...accessibilityState, selected: true } : accessibilityState}
      ref={view}
      onPress={
        onPress == null
          ? onPress
          : preparesMenu || longPressMenu
            ? (event) => tap(event, onPress)
            : opensMenu
              ? (event) => void runAnchored(() => onPress(event))
              : onPress
      }
      onLongPress={onLongPress == null ? undefined : longPress}
      delayLongPress={delay}
      onTouchStart={(event) => {
        armMotion.current?.();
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
          prepareTimer.current = setTimeout(() => prepare(event), rested);
          armVeil();
        } else if (longPressMenu && onLongPress != null) {
          // A tile or row whose menu isn't prepared: the veil still shows at the delay, and
          // Pressability's timer opens the menu, which takes the veil over.
          touchPoint.current = lastPoint.current = pointOf(event);
          dropPrepared();
          event.persist();
          touchEvent.current = event;
          armVeil();
        }
        restIntent.touchStart(event);
        onTouchStart?.(event);
      }}
      onTouchMove={(event) => {
        const point = pointOf(event);
        if (holding.current && point !== undefined) moveHeldTouch(point);
        if (
          (preparesMenu || longPressMenu) &&
          point !== undefined &&
          touchPoint.current !== undefined
        ) {
          lastPoint.current = point;
          const moved = Math.hypot(point.x - touchPoint.current.x, point.y - touchPoint.current.y);
          if (intent.moved(moved)) dropPrepared();
        }
        restIntent.touchMove(event);
        onTouchMove?.(event);
      }}
      onTouchEnd={(event) => {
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
      style={[staticStyle, motion?.style]}
      onPressIn={(event) => {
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
      {handOver === undefined ? (
        children
      ) : (
        // Only the outermost Press is handed over.
        <HandOverPress value={undefined}>{children}</HandOverPress>
      )}
      <PressMotionSlot
        onArm={onArm}
        pressedTarget={pressedTarget}
        highlighted={highlighted}
        depth={depth}
        reduceMotion={reduceMotion}
        onReady={onMotionReady}
      />
    </AnimatedPressable>
  );
}
