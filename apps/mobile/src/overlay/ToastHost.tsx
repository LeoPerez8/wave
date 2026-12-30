import { useLocalisation } from "@/localisation/localisation";
import { RETURN_SPRINGS, toastDuration, toastSwipeDismisses, RADIUS, MOTION_MS } from "@wave/core";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ComponentRef,
  type ReactElement,
} from "react";
import { AccessibilityInfo, View } from "react-native";
import {
  GestureDetector,
  useExclusiveGestures,
  usePanGesture,
  useTapGesture,
} from "react-native-gesture-handler";
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { scheduleOnRN } from "react-native-worklets";

import { CELL, grid } from "@/catalog/grid";
import { BACKDROP, chrome } from "@/chrome/chrome";
import { Text } from "@/components/Text";
import { Glass } from "@/glass/Glass";
import { countInteraction } from "@/lib/interactionCounts";
import { useBounceSpring } from "@/motion/bounce";
import { measureRectNow, type Measurable } from "@/motion/measureRect";

import { currentToast, dismissToast, removeToast, runToastAction, type Toast } from "./toast";
import { ToastPlace } from "./toastPlace";
import { useEnterAndLeave } from "./useEnterAndLeave";

/** How far the toast drops as it comes in, in dp. */
const DROP = CELL * 2;

/** Travel before a drag takes over from a tap, in dp. */
const DRAG_SLOP = CELL * 1.5;

/** A line longer than this many lines is cut. */
const MAX_LINES = 3;

/** The pill's padding at either end, in dp. */
const PADDING_X = CELL * 2.5;

/** The gap between the line and the action, in dp. */
const ACTION_GAP = CELL * 2;

/** A pill with an action is at least a touch target tall, in dp. */
const ACTION_MIN_HEIGHT = CELL * 6;

/** How far the action's touch area reaches past the pill's end and bottom, in dp. */
const ACTION_REACH = CELL * 2;

/**
 * Draws the toast (`showToast`) at the top of the screen, over everything:
 * Now Playing, open cards and menus. Render it at the app root, after the
 * cards and outside the backdrop its glass shows through: `OverlayHost` does.
 */
export function ToastHost() {
  const toast = useSyncExternalStore(currentToast.subscribe, currentToast.get);
  // Wave closed while playback keeps its JavaScript alive: the toast showing is gone with it.
  useEffect(
    () => () => {
      const showing = currentToast.get();
      if (showing !== null) removeToast(showing.id);
    },
    [],
  );
  const reduceMotion = useReducedMotion();
  // A newer toast comes in while the one it replaced fades away from where it was.
  const [last, setLast] = useState(toast);
  const [replaced, setReplaced] = useState<readonly Toast[]>([]);
  if (last !== toast) {
    setLast(toast);
    if (last !== null && toast !== null && last.id !== toast.id && !reduceMotion)
      setReplaced([...replaced, { ...last, leaving: true }]);
  }
  const remove = useCallback((id: number) => {
    setReplaced((all) =>
      all.some((one) => one.id === id) ? all.filter((one) => one.id !== id) : all,
    );
    removeToast(id);
  }, []);
  // One list, so a pill keeps its place in the tree, and its own fade, as it is replaced.
  return (toast === null ? replaced : [...replaced, toast]).map((each) => (
    <ToastPill key={each.id} toast={each} remove={remove} />
  ));
}

/**
 * The line on a glass pill, centred a gap under the status bar and clear of
 * any camera cutout (the safe area's insets, which follow the rotation). It
 * leaves after Core's `toastDuration` (longer when Android's accessibility
 * timeout asks), on a tap, or on a swipe up. An action sits at its end, under a
 * touch area larger than the pill: from the line's end to past the pill's end,
 * up to the status bar and below the pill. A tap there runs it.
 */
function ToastPill({ toast, remove }: { toast: Toast; remove: (id: number) => void }) {
  const { strings } = useLocalisation();
  const insets = useSafeAreaInsets();
  const reduceMotion = useReducedMotion();
  // A swipe up let go short springs back as far past rest as the Bounce amount says.
  const spring = useBounceSpring(RETURN_SPRINGS.toast);
  const [height, setHeight] = useState<number | null>(null);
  const size = useRef({ height: 1 });
  // The same height, for the animated style on the UI thread.
  const pillHeight = useSharedValue(1);
  const dragging = useRef(false);
  const expired = useRef(false);
  // How far it's dragged up, in dp: zero or negative.
  const offsetY = useSharedValue(0);
  // Where the action's touch area starts across the pill, in dp, once laid out.
  const [actionStart, setActionStart] = useState<number | null>(null);
  const { id, text, action, icon, leaving } = toast;
  // The pill moves inside its place, so it rests at the place's own top.
  const slot = useRef<ComponentRef<typeof View>>(null);
  const pill = useRef<ComponentRef<typeof View>>(null);
  const resting = useCallback((node: Measurable | null) => {
    const [rect, at, from] = [node, slot.current, pill.current].map(measureRectNow);
    if (!rect || !at || !from) return undefined;
    const by = at.top - from.top;
    return { ...rect, top: rect.top + by, bottom: rect.bottom + by };
  }, []);

  // Screen readers say the line as it shows, and the action it offers.
  const spoken = action === null ? text : `${text}, ${action.label}`;
  useEffect(() => AccessibilityInfo.announceForAccessibility(spoken), [spoken]);

  // Leaves on its own; a toast held under a finger waits for the finger to lift.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let cancelled = false;
    const duration = toastDuration(text, { withAction: action !== null });
    void AccessibilityInfo.getRecommendedTimeoutMillis(duration).then((timeout) => {
      if (cancelled) return;
      timer = setTimeout(() => {
        expired.current = true;
        if (!dragging.current) dismissToast(id);
      }, timeout);
    });
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [id, text, action]);

  // Comes in once it knows its size, goes when leaving, then is taken off.
  const progress = useEnterAndLeave({ id, ready: height !== null, leaving, remove });

  const startDrag = () => {
    dragging.current = true;
  };

  const settle = () => {
    dragging.current = false;
    offsetY.set(withSpring(0, spring));
    if (expired.current) dismissToast(id);
  };

  const endDrag = (translationY: number, velocityY: number, canceled: boolean) => {
    if (!canceled) countInteraction("swipe");
    if (canceled || !toastSwipeDismisses({ translationY, velocityY, ...size.current })) {
      settle();
      return;
    }
    dragging.current = false;
    // It carries on up, off the top, as it fades.
    offsetY.set(withTiming(-size.current.height * 2, { duration: MOTION_MS.rowRemoval }));
    dismissToast(id);
  };

  const style = useAnimatedStyle(() => {
    const away = -offsetY.get() / (pillHeight.get() * 2);
    return {
      opacity: progress.get() * (1 - Math.min(1, away) * 0.8),
      transform: [{ translateY: offsetY.get() - (reduceMotion ? 0 : (1 - progress.get()) * DROP) }],
    };
  });

  // Fully round on one line, an overlay card's corners on more.
  const radius = Math.min((height ?? 0) / 2, RADIUS.overlay);

  return (
    <View
      ref={slot}
      pointerEvents="box-none"
      className="absolute items-center"
      style={{
        left: insets.left + grid.margin,
        right: insets.right + grid.margin,
        top: insets.top + chrome.gap,
      }}
    >
      <Animated.View
        pointerEvents={leaving ? "none" : "box-none"}
        importantForAccessibility={leaving ? "no-hide-descendants" : "auto"}
        style={style}
      >
        <TapOrSwipe
          offsetY={offsetY}
          onDragStart={startDrag}
          onDragEnd={endDrag}
          onTap={() => dismissToast(id)}
        >
          <View
            ref={pill}
            accessible
            accessibilityLabel={spoken}
            accessibilityHint={strings.settings.dismisses}
            accessibilityActions={[
              { name: "activate" },
              ...(action === null ? [] : [{ name: "action", label: action.label }]),
            ]}
            onAccessibilityAction={(event) =>
              event.nativeEvent.actionName === "action" ? runToastAction(id) : dismissToast(id)
            }
            onLayout={({ nativeEvent: { layout } }) => {
              size.current = { height: Math.max(1, layout.height) };
              pillHeight.set(size.current.height);
              setHeight(layout.height);
            }}
            style={{
              borderRadius: radius,
              overflow: "hidden",
              flexDirection: "row",
              alignItems: "center",
              paddingHorizontal: PADDING_X,
              paddingVertical: CELL * 1.5,
              minHeight: action === null ? undefined : ACTION_MIN_HEIGHT,
            }}
          >
            <Glass backdropId={BACKDROP.root} cornerRadius={radius} />
            {icon == null ? null : (
              <View
                accessible={false}
                importantForAccessibility="no-hide-descendants"
                style={{ marginRight: CELL * 1.5, flexShrink: 0 }}
              >
                <ToastPlace value={resting}>{icon}</ToastPlace>
              </View>
            )}
            <Text
              numberOfLines={MAX_LINES}
              variant="subheadline"
              weight={500}
              className="shrink text-center"
            >
              {text}
            </Text>
            {action === null ? null : (
              <Text
                numberOfLines={1}
                onLayout={({ nativeEvent: { layout } }) => {
                  setActionStart(layout.x - ACTION_GAP);
                }}
                variant="body"
                weight={500}
                tone="accent"
                // The line wraps before the action is cut (font scale 1.3).
                style={{ marginLeft: ACTION_GAP, flexShrink: 0 }}
              >
                {action.label}
              </Text>
            )}
          </View>
        </TapOrSwipe>
        {actionStart === null ? null : (
          <TapOrSwipe
            offsetY={offsetY}
            onDragStart={startDrag}
            onDragEnd={endDrag}
            onTap={() => runToastAction(id)}
          >
            {/* A view of its own, not hit slop: the pill clips, and the screen under it would get the touch too. */}
            <View
              collapsable={false}
              importantForAccessibility="no"
              className="absolute"
              style={{
                left: actionStart,
                right: -ACTION_REACH,
                top: -chrome.gap,
                bottom: -ACTION_REACH,
              }}
            />
          </TapOrSwipe>
        )}
      </Animated.View>
    </View>
  );
}

/** A part of the toast: a tap runs [onTap], and a swipe up drags the whole toast by [offsetY]. */
function TapOrSwipe({
  offsetY,
  onDragStart,
  onDragEnd,
  onTap,
  children,
}: {
  offsetY: SharedValue<number>;
  onDragStart: () => void;
  onDragEnd: (translationY: number, velocityY: number, canceled: boolean) => void;
  onTap: () => void;
  children: ReactElement;
}) {
  const pan = usePanGesture({
    // Up only: down points into the screen, and sideways is no swipe.
    activeOffsetY: [-DRAG_SLOP, 1_000_000],
    failOffsetX: [-DRAG_SLOP, DRAG_SLOP],
    onActivate: () => {
      "worklet";
      scheduleOnRN(onDragStart);
    },
    onUpdate: (event) => {
      "worklet";
      offsetY.set(Math.min(0, event.translationY));
    },
    onDeactivate: (event) => {
      "worklet";
      scheduleOnRN(onDragEnd, event.translationY, event.velocityY, event.canceled);
    },
  });
  const tap = useTapGesture({ runOnJS: true, onActivate: onTap });
  return <GestureDetector gesture={useExclusiveGestures(pan, tap)}>{children}</GestureDetector>;
}
