import {
  MOTION_MS,
  storageSliceAt,
  storageSliceLabel,
  type OverlayRect,
  type StoragePart,
  type StorageSlice,
} from "@wave/core";
import {
  createRef,
  use,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ComponentRef,
  type ReactNode,
} from "react";
import { Dimensions, View } from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import Animated, {
  createAnimatedComponent,
  makeMutable,
  useAnimatedProps,
  useAnimatedStyle,
  useDerivedValue,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import Svg, { Path, type PathProps } from "react-native-svg";
import { scheduleOnRN } from "react-native-worklets";

import { CELL } from "@/catalog/grid";
import { chromeReach } from "@/chrome/chromeReach";
import { useLocalisation } from "@/localisation/localisation";
import {
  endFlight,
  endLook,
  flights,
  landFlight,
  returnFlight,
  startFlight,
  type FlightDrawing,
} from "@/motion/flight";
import { useFlightProgress } from "@/motion/FlightLayer";
import { flightAt } from "@/motion/flightPath";
import { measureRectNow } from "@/motion/measureRect";
import { motionDuration, timingConfig } from "@/motion/motionDuration";
import { MotionPresence } from "@/motion/MotionPresence";
import { OverlayId, OverlayPlace, whenOverlayCloses } from "@/overlay/overlay";
import { useThemeColor } from "@/theme/useThemeColor";

import {
  BAR_STROKE,
  PICKED_STROKE,
  RING_SIZE,
  unrolledSlice,
  unrollHeight,
  unrollMiddle,
  unrollStroke,
  UNROLL_PAD,
  type Middle,
} from "./storageUnroll";

const AnimatedPath = createAnimatedComponent(Path);

const FLIGHT = "storage";
const PART = "bar";
const WHOLE = [0, 1] as const;
const COLOURS = {
  wave: "accent",
  songs: "foreground",
  other: "tertiary",
  free: "separator",
} as const;
/** No slice under a finger. */
const NONE = -1;

const RING = makeMutable(0);
const BAR = makeMutable(1);
const UNPICKED = makeMutable(NONE);

/** Room for a finger on the bar. */
const TOUCH = CELL * 5;

/** One line of [slices], [at] of the way from a ring to a bar [width] wide. */
function Line({
  slices,
  at,
  width,
  picked = UNPICKED,
}: {
  slices: readonly StorageSlice[];
  at: SharedValue<number>;
  width: number;
  picked?: SharedValue<number>;
}) {
  const starts = slices.map((_, index) =>
    slices.slice(0, index).reduce((sum, slice) => sum + slice.width, 0),
  );
  return (
    <Svg
      width={width + 2 * UNROLL_PAD}
      height={unrollHeight(width) + 2 * UNROLL_PAD}
      pointerEvents="none"
    >
      {slices.map((slice, index) => (
        <SlicePath
          key={slice.part}
          index={index}
          part={slice.part}
          start={starts[index]!}
          end={index === slices.length - 1 ? 1 : starts[index]! + slice.width}
          last={index === slices.length - 1}
          at={at}
          width={width}
          picked={picked}
        />
      ))}
    </Svg>
  );
}

function SlicePath({
  index,
  part,
  start,
  end,
  last,
  at,
  width,
  picked,
}: {
  index: number;
  part: StoragePart;
  start: number;
  end: number;
  last: boolean;
  at: SharedValue<number>;
  width: number;
  picked: SharedValue<number>;
}) {
  const colour = useThemeColor(COLOURS[part]);
  const ms = motionDuration(MOTION_MS.tap);
  const lift = useDerivedValue(() => withTiming(picked.get() === index ? 1 : 0, timingConfig(ms)));
  const animatedProps = useAnimatedProps<PathProps>(() => ({
    d: unrolledSlice(at.get(), width, start, end, last),
    strokeWidth: unrollStroke(at.get()) + PICKED_STROKE * lift.get(),
  }));
  return <AnimatedPath fill="none" stroke={colour} animatedProps={animatedProps} />;
}

/** The ring in the row, while Settings draws it. */
const ringView = createRef<ComponentRef<typeof View>>();
/** Where the line's top middle rests at each end, read as the copy leaves for the other. */
const middles: { ring: Middle; bar: Middle; width: number } = {
  ring: { x: 0, y: 0 },
  bar: { x: 0, y: 0 },
  width: 0,
};

/** The copy bends as it goes, so its box is the whole window and it draws its own place. */
const wholeWindow = (): OverlayRect => {
  const { width, height } = Dimensions.get("window");
  return { left: 0, top: 0, right: width, bottom: height };
};

const fromRing = (): OverlayRect | undefined => {
  const rect = measureRectNow(ringView.current);
  const window = wholeWindow();
  if (rect === undefined || rect.top < 0 || rect.bottom > window.bottom - chromeReach.get())
    return undefined;
  middles.ring = { x: (rect.left + rect.right) / 2, y: rect.top + unrollStroke(0) / 2 };
  return window;
};

const placeBar = (rect: OverlayRect): void => {
  middles.bar = { x: (rect.left + rect.right) / 2, y: (rect.top + rect.bottom) / 2 };
  middles.width = rect.right - rect.left;
};

const drawing = (slices: readonly StorageSlice[]): FlightDrawing => ({
  node: () => <Unrolling slices={slices} {...middles} />,
});

/** The line on its way, above the row and the sheet. */
function Unrolling({
  slices,
  ring,
  bar,
  width,
}: typeof middles & { slices: readonly StorageSlice[] }) {
  const progress = useFlightProgress(FLIGHT, 1, true);
  const at = useDerivedValue(() => flightAt(progress.get(), { window: WHOLE, ease: "inOut" }));
  const place = useAnimatedStyle(() => {
    const { x, y } = unrollMiddle(at.get(), ring, bar);
    return {
      transform: [{ translateX: x - width / 2 - UNROLL_PAD }, { translateY: y - UNROLL_PAD }],
    };
  });
  return (
    <Animated.View style={[{ position: "absolute", left: 0, top: 0 }, place]}>
      <Line slices={slices} at={at} width={width} />
    </Animated.View>
  );
}

/** Storage was tapped: the ring leaves for the sheet about to open. */
export const unrollStorage = (slices: readonly StorageSlice[] | null): void => {
  // A ring with nothing to say yet has nothing to unroll.
  if (slices === null) endFlight(FLIGHT);
  else
    startFlight(FLIGHT, {
      ms: MOTION_MS.ringToBar,
      parts: { [PART]: { draw: drawing(slices), from: { at: fromRing } } },
    });
};

/** The ring is in the sheet, or on its way there or back. */
const ringAway = (): boolean => {
  const flight = flights.get().get(FLIGHT);
  if (flight === undefined || flight.stage === "waiting") return false;
  return flight.stage !== "loading" || flight.towards === "from";
};

/** The space used, small, at the end of Settings' Storage row; a quiet track until it's known. */
export function StorageRing({ slices }: { slices: readonly StorageSlice[] | null }) {
  const away = useSyncExternalStore(flights.subscribe, ringAway);
  return (
    <View
      ref={ringView}
      collapsable={false}
      style={{ width: RING_SIZE, height: RING_SIZE, opacity: away ? 0 : 1 }}
    >
      <Track known={slices !== null} radius={RING_SIZE / 2} thickness={unrollStroke(0)}>
        <View
          style={{
            position: "absolute",
            left: -UNROLL_PAD,
            top: unrollStroke(0) / 2 - UNROLL_PAD,
          }}
        >
          {slices !== null && <Line slices={slices} at={RING} width={RING_SIZE} />}
        </View>
      </Track>
    </View>
  );
}

/** What stands where the slices will be, which fade in over it once they're known. */
function Track({
  known,
  radius,
  thickness,
  children,
}: {
  known: boolean;
  /** A ring's; a bar has square ends. */
  radius?: number;
  thickness: number;
  children: ReactNode;
}) {
  return (
    <>
      <MotionPresence
        shown={!known}
        fades
        className="absolute inset-0 border-separator"
        style={{ borderRadius: radius, borderWidth: thickness }}
      >
        {null}
      </MotionPresence>
      <MotionPresence shown={known} fades className="absolute inset-0">
        {children}
      </MotionPresence>
    </>
  );
}

/**
 * The bar in Storage's sheet, which the ring unrolls into and which rolls up again as the sheet
 * closes. A finger on it picks a slice ([onPick], null as it lifts); [picked] says so to the rows.
 */
export function StorageBar({
  slices,
  picked,
  onPick,
}: {
  slices: readonly StorageSlice[] | null;
  picked: SharedValue<number>;
  onPick: (index: number | null) => void;
}) {
  const { language } = useLocalisation();
  const id = use(OverlayId);
  const placeOf = use(OverlayPlace);
  const view = useRef<ComponentRef<typeof View>>(null);
  const [width, setWidth] = useState(0);
  const latest = useRef(slices);
  useLayoutEffect(() => {
    latest.current = slices;
  });
  const place = useCallback((): boolean => {
    const rect = placeOf?.(view.current);
    if (rect !== undefined) placeBar(rect);
    return rect !== undefined;
  }, [placeOf]);
  const land = useCallback(() => {
    if (place()) landFlight(FLIGHT, PART, { at: wholeWindow });
  }, [place]);
  useLayoutEffect(land, [land]);
  useEffect(() => {
    if (id === undefined) return undefined;
    return whenOverlayCloses(id, () => {
      place();
      if (latest.current === null) endFlight(FLIGHT);
      else returnFlight(FLIGHT, { [PART]: drawing(latest.current) });
    });
  }, [id, place]);
  const away = useSyncExternalStore(flights.subscribe, () => {
    const flight = flights.get().get(FLIGHT);
    return flight?.stage === "waiting" || endLook(flight, PART, "to") === "away";
  });
  const pick = (x: number): void => {
    "worklet";
    if (slices === null || width === 0) return;
    const next = storageSliceAt(slices, x / width);
    if (next === picked.get()) return;
    picked.set(next);
    scheduleOnRN(onPick, next);
  };
  const pan = usePanGesture({
    minDistance: 0,
    onBegin: (event) => {
      "worklet";
      pick(event.x);
    },
    onUpdate: (event) => {
      "worklet";
      pick(event.x);
    },
    onFinalize: () => {
      "worklet";
      if (picked.get() === NONE) return;
      picked.set(NONE);
      scheduleOnRN(onPick, null);
    },
  });
  return (
    <GestureDetector gesture={pan}>
      <View
        ref={view}
        collapsable={false}
        accessible={slices !== null}
        accessibilityRole="image"
        accessibilityLabel={slices?.map((slice) => storageSliceLabel(slice, language)).join(", ")}
        onLayout={(event) => {
          setWidth(event.nativeEvent.layout.width);
          land();
        }}
        style={{ height: TOUCH, justifyContent: "center", opacity: away ? 0 : 1 }}
      >
        <View style={{ height: BAR_STROKE }}>
          <Track known={slices !== null} thickness={BAR_STROKE / 2}>
            <View
              style={{
                position: "absolute",
                left: -UNROLL_PAD,
                top: BAR_STROKE / 2 - UNROLL_PAD,
              }}
            >
              {slices !== null && width > 0 && (
                <Line slices={slices} at={BAR} width={width} picked={picked} />
              )}
            </View>
          </Track>
        </View>
      </View>
    </GestureDetector>
  );
}

/** What the bar's slices light: whole, or dimmed while a finger is on another [slice]. */
export function LitBy({
  slice,
  picked,
  children,
}: {
  slice: number;
  picked: SharedValue<number>;
  children: ReactNode;
}) {
  const ms = motionDuration(MOTION_MS.tap);
  const lit = useAnimatedStyle(() => {
    const at = picked.get();
    return { opacity: withTiming(at === NONE || at === slice ? 1 : 0.32, timingConfig(ms)) };
  });
  return <Animated.View style={lit}>{children}</Animated.View>;
}
