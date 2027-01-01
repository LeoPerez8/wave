import { drawnTextSize, MOTION_MS, type OverlayRect } from "@wave/core";
import { Image } from "expo-image";
import {
  Fragment,
  useCallback,
  useContext,
  useEffect,
  useInsertionEffect,
  useLayoutEffect,
  useReducer,
  useRef,
  useState,
  useSyncExternalStore,
  type ComponentRef,
  type ReactElement,
  type ReactNode,
} from "react";
import { Dimensions, StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import Animated, {
  interpolateColor,
  makeMutable,
  useAnimatedStyle,
  useSharedValue,
  type SharedValue,
} from "react-native-reanimated";

import { Text } from "@/components/Text";
import { useDrawnTextSizes } from "@/native/drawnTextSizes";
import { useThemeColor } from "@/theme/useThemeColor";

import {
  afterFlights,
  canCarry,
  dropWaiting,
  endLook,
  flightDrawn,
  flightUndrawn,
  keptFlight,
  flights,
  landFlight,
  leaveFlight,
  settleFlight,
  type Flight,
  type FlightDrawing,
  type FlightGoal,
  type FlightPart,
  type FlightPlace,
} from "./flight";
import {
  coveredAt,
  dissolvedAt,
  flightAt,
  flightFrame,
  homeFrom,
  mix,
  type FlightLeg,
} from "./flightPath";
import type { Measurable } from "./measureRect";
import { PageLeaving } from "./pageLeaving";

/** The share of its way by which a flown image has what lies over it. */
const COVERED_BY = 0.12;
/** Shares of its way in which a text changes from its source's weight to its own. */
const NEW_WEIGHT_BY = 0.04;
const OLD_WEIGHT_GOES = [0.04, 0.1] as const;

/** The standard crossfade, for an end whose copy could not fly. */
const FADE_MS = MOTION_MS.tileCrossfade;

const WHOLE: readonly [number, number] = [0, 1];

const NOWHERE = makeMutable<FlightGoal>({ left: 0, top: 0, right: 1, bottom: 1, opacity: 0 });

const useFlight = (key: string): Flight | undefined =>
  useSyncExternalStore(flights.subscribe, () => flights.get().get(key));

const widthOf = (rect: OverlayRect): number => rect.right - rect.left;
const heightOf = (rect: OverlayRect): number => rect.bottom - rect.top;

/** The path of [part] from [from] to [to], with its font sizes as this phone draws them. */
const legOf = (
  { draw, from: start, to: end, window = WHOLE, lift = 0, swing }: FlightPart,
  from: OverlayRect,
  to: OverlayRect,
  ease: FlightLeg["ease"],
  drawn: (size: number) => number,
): FlightLeg => {
  const small = start.size ?? end?.size ?? 16;
  const sized = (size: number, place: FlightPlace | undefined) =>
    place?.fixed ? size : drawn(size);
  const text =
    "text" in draw ? { from: sized(small, start), to: sized(end?.size ?? small, end) } : undefined;
  const larger = text && Math.max(text.from, text.to);
  const base =
    text && larger
      ? {
          // Room for the whole text at the roomier end, so it is cut only where both cut it.
          width:
            Math.max((widthOf(from) * larger) / text.from, (widthOf(to) * larger) / text.to) + 1,
          height: Math.max(heightOf(from), heightOf(to)),
        }
      : "node" in draw
        ? { width: draw.side ?? widthOf(from), height: draw.side ?? heightOf(from) }
        : {
            width: Math.max(widthOf(from), widthOf(to)),
            height: Math.max(heightOf(from), heightOf(to)),
          };
  return {
    from,
    base,
    text,
    radius: { from: start.radius ?? 0, to: end?.radius ?? 0 },
    opacity: { from: start.opacity ?? 1, to: end?.opacity ?? 1 },
    lift,
    swing,
    window,
    ease,
  };
};

/** Where the source of a copy counts as being now, on the UI thread; undefined for where it rests. */
const sourceNow = (
  now: (() => OverlayRect) | undefined,
  tookOff: SharedValue<OverlayRect> | undefined,
  turned: number,
  progress: number,
): OverlayRect | undefined => {
  "worklet";
  if (now === undefined || tookOff === undefined) return undefined;
  return turned > 0 ? homeFrom(progress, turned, tookOff.get(), now()) : tookOff.get();
};

/**
 * Until a copy knows where it lands it only loads, out of sight and about as large as it will be: as
 * its source when that is already large, whose picture is then in memory at that size.
 */
const loadingLeg = (part: FlightPart, from: OverlayRect, ease: FlightLeg["ease"]): FlightLeg => {
  const { width } = Dimensions.get("window");
  const side = widthOf(from) > width / 2 ? widthOf(from) : width;
  const to = { left: 0, top: 0, right: side, bottom: side };
  return legOf(part, from, "image" in part.draw ? to : from, ease, (size) => size);
};

/** One moving copy. Once it knows where it lands it renders no more; the UI thread does the rest. */
function Copy({
  part,
  from,
  toNow,
  seen,
  tookOff,
  turned,
  shown,
  ease,
  progress,
  trip,
  onDrawn,
  onGone,
}: {
  part: FlightPart & { readonly toRect: OverlayRect | undefined };
  from: OverlayRect;
  /** Undefined while its destination hasn't come. */
  toNow: SharedValue<FlightGoal> | undefined;
  /** Its source shows until it takes off. */
  seen: boolean;
  tookOff: SharedValue<OverlayRect> | undefined;
  turned: SharedValue<number>;
  shown: SharedValue<number>;
  ease: FlightLeg["ease"];
  progress: SharedValue<number>;
  trip: number;
  onDrawn: () => void;
  onGone: () => void;
}) {
  const { draw } = part;
  const sizes = useDrawnTextSizes();
  // Kept for the whole trip: a destination that moves is followed through [toNow] alone.
  const { toRect } = part;
  const goal = toNow ?? NOWHERE;
  const [taken, setTaken] = useState<{ readonly trip: number; readonly leg: FlightLeg }>();
  if (taken?.trip !== trip && toRect !== undefined)
    setTaken({ trip, leg: legOf(part, from, toRect, ease, (size) => drawnTextSize(sizes, size)) });
  const [loading] = useState(() => loadingLeg(part, from, ease));
  const leg = taken?.leg ?? loading;
  const { width, height } = leg.base;
  const { now } = part.from;
  const { dissolves = false } = part;
  const style = useAnimatedStyle(() => {
    const { translateX, translateY, scaleX, scaleY, borderRadius, opacity } = flightFrame(
      flightAt(progress.get(), leg),
      leg,
      goal.get(),
      sourceNow(now, tookOff, turned.get(), progress.get()),
    );
    return {
      // A source that moves stands for its copy until takeoff.
      opacity:
        now !== undefined && progress.get() === 0 && turned.get() === 0
          ? 0
          : shown.get() *
            opacity *
            (dissolves ? dissolvedAt(progress.get(), leg.window[1], turned.get()) : 1),
      borderRadius,
      transform: [{ translateX }, { translateY }, { scaleX }, { scaleY }],
    };
  });
  const later = loads(draw);
  useLayoutEffect(() => {
    if (!later) onDrawn();
  }, [later, onDrawn]);
  const gone = useRef(onGone);
  useEffect(() => {
    const tell = gone.current;
    return tell;
  }, []);
  const copy = (
    <Animated.View
      // As one picture: Android else fades each of its layers, and what is behind shows through them all.
      needsOffscreenAlphaCompositing={dissolves}
      style={[
        { position: "absolute", left: 0, top: 0, width, height },
        "text" in draw ? { justifyContent: "center" } : { overflow: "hidden" },
        style,
      ]}
    >
      {"image" in draw ? (
        <>
          <View style={draw.cover ? styles.footed : StyleSheet.absoluteFill}>
            <Picture
              uri={draw.image}
              preview={draw.preview}
              leg={leg}
              toNow={goal}
              progress={progress}
              onDrawn={onDrawn}
            />
          </View>
          {draw.cover && (
            <PictureCover leg={leg} progress={progress}>
              {draw.cover()}
            </PictureCover>
          )}
        </>
      ) : "node" in draw ? (
        draw.node({ progress, onDrawn })
      ) : (
        <Ink draw={draw} part={part} leg={leg} progress={progress} />
      )}
    </Animated.View>
  );
  // In the commit that hides the source.
  return <View style={[StyleSheet.absoluteFill, { opacity: seen ? 1 : 0 }]}>{copy}</View>;
}

/** What lies over a flown image, all there after the first steps: its source has none. */
function PictureCover({
  leg,
  progress,
  children,
}: {
  leg: FlightLeg;
  progress: SharedValue<number>;
  children: ReactNode;
}) {
  const shows = useAnimatedStyle(() => ({
    opacity: Math.min(1, flightAt(progress.get(), leg) / COVERED_BY),
  }));
  return (
    // A little past the box that clips it: edge on edge, the image shows through as a thin line.
    <Animated.View style={[StyleSheet.absoluteFill, { transform: [{ scale: 1.04 }] }, shows]}>
      {children}
    </Animated.View>
  );
}

/** The image, kept in proportion inside a box whose shape changes on the way. */
function Picture({
  uri,
  preview,
  leg,
  toNow,
  progress,
  onDrawn,
}: {
  uri: string;
  preview: string | undefined;
  leg: FlightLeg;
  toNow: SharedValue<FlightGoal>;
  progress: SharedValue<number>;
  onDrawn: () => void;
}) {
  const picture = (address: string) => (
    <Image
      source={{ uri: address }}
      // As `Artwork` draws it: a cover already on screen comes from memory.
      cachePolicy={address.startsWith("content://") ? "memory" : "memory-disk"}
      onLoad={onDrawn}
      style={StyleSheet.absoluteFill}
      contentFit="cover"
      accessibilityIgnoresInvertColors
    />
  );
  const image =
    preview === undefined || preview === uri ? (
      picture(uri)
    ) : (
      <>
        {picture(preview)}
        {picture(uri)}
      </>
    );
  return (
    <Reshaped leg={leg} base={leg.base} toNow={toNow} progress={progress}>
      {image}
    </Reshaped>
  );
}

/** Undoes the box's stretch, so its image covers it without being stretched itself. */
function Reshaped({
  leg,
  base,
  toNow,
  progress,
  children,
}: {
  leg: FlightLeg;
  base: FlightLeg["base"];
  toNow: SharedValue<FlightGoal>;
  progress: SharedValue<number>;
  children: ReactNode;
}) {
  const side = Math.max(base.width, base.height);
  const style = useAnimatedStyle(() => {
    const { scaleX, scaleY } = flightFrame(flightAt(progress.get(), leg), leg, toNow.get());
    const scale = Math.max(scaleX * base.width, scaleY * base.height) / side;
    return { transform: [{ scaleX: scale / scaleX }, { scaleY: scale / scaleY }] };
  });
  return (
    <Animated.View
      style={[
        {
          position: "absolute",
          left: (base.width - side) / 2,
          top: (base.height - side) / 2,
          width: side,
          height: side,
        },
        style,
      ]}
    >
      {children}
    </Animated.View>
  );
}

/** A text or a shape, whose colour may change on the way. */
function Ink({
  draw,
  part,
  leg,
  progress,
}: {
  draw: Extract<FlightDrawing, { text: string } | { shape: string }>;
  part: FlightPart;
  leg: FlightLeg;
  progress: SharedValue<number>;
}) {
  const tone = useThemeColor("shape" in draw ? "foreground" : (draw.tone ?? "foreground"));
  const own = ("shape" in draw ? draw.shape : draw.colour) ?? tone;
  const from = part.from.colour ?? own;
  const to = part.to?.colour ?? own;
  const property = "shape" in draw ? "backgroundColor" : "color";
  const { over } = part;
  const colour = useAnimatedStyle(() => {
    const along = interpolateColor(flightAt(progress.get(), leg), [0, 1], [from, to]);
    return {
      [property]:
        over === undefined
          ? along
          : interpolateColor(coveredAt(progress.get(), over.until), [0, 1], [along, over.colour]),
    };
  });
  if ("shape" in draw) return <Animated.View style={[StyleSheet.absoluteFill, colour]} />;
  const fontSize = Math.max(leg.text?.from ?? 0, leg.text?.to ?? 0);
  const words = {
    animated: true,
    verbatim: true,
    allowFontScaling: false,
    numberOfLines: 1,
    tone: "none",
    style: [
      { fontSize, lineHeight: Math.ceil(fontSize * 1.3), letterSpacing: draw.tracking ?? 0 },
      colour,
    ],
  } as const;
  // The role only lends its weight; the size is the flight's.
  const text =
    draw.weight === 300 ? (
      <Text variant="title1" {...words}>
        {draw.text}
      </Text>
    ) : (
      <Text variant="body" weight={draw.weight ?? 400} {...words}>
        {draw.text}
      </Text>
    );
  const { weight } = part.from;
  if (weight === undefined || weight === draw.weight) return text;
  return (
    <Reweighted
      leg={leg}
      progress={progress}
      before={
        <Text variant="body" weight={weight} {...words} style={[words.style, UNTRACKED]}>
          {draw.text}
        </Text>
      }
    >
      {text}
    </Reweighted>
  );
}

const UNTRACKED = { letterSpacing: 0 } as const;

/**
 * A text that leaves in its source's weight, [before], and takes its own on the way's first steps. The
 * two are as wide as each other all the while, so their letters lie on one another.
 */
function Reweighted({
  leg,
  progress,
  before,
  children,
}: {
  leg: FlightLeg;
  progress: SharedValue<number>;
  before: ReactNode;
  children: ReactNode;
}) {
  const old = useSharedValue(0);
  const own = useSharedValue(0);
  const widthNow = (): number => {
    "worklet";
    const at = Math.min(1, flightAt(progress.get(), leg) / OLD_WEIGHT_GOES[1]);
    return mix(old.get(), own.get(), at);
  };
  const comes = useAnimatedStyle(() => ({
    opacity: Math.min(1, flightAt(progress.get(), leg) / NEW_WEIGHT_BY),
    transform: [{ scaleX: own.get() === 0 || old.get() === 0 ? 1 : widthNow() / own.get() }],
  }));
  const goes = useAnimatedStyle(() => {
    const [start, end] = OLD_WEIGHT_GOES;
    const at = (flightAt(progress.get(), leg) - start) / (end - start);
    return {
      opacity: 1 - Math.max(0, Math.min(1, at)),
      transform: [{ scaleX: own.get() === 0 || old.get() === 0 ? 1 : widthNow() / old.get() }],
    };
  });
  return (
    <>
      <Animated.View
        onLayout={({ nativeEvent }) => own.set(nativeEvent.layout.width)}
        style={[styles.weighed, comes]}
      >
        {children}
      </Animated.View>
      <View style={[StyleSheet.absoluteFill, { justifyContent: "center" }]}>
        <Animated.View
          onLayout={({ nativeEvent }) => old.set(nativeEvent.layout.width)}
          style={[styles.weighed, goes]}
        >
          {before}
        </Animated.View>
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  // Under a cover that ends in the page's colour the image stops short of the foot: on the edge
  // both are clipped to, it would show through as a thin line.
  footed: { ...StyleSheet.absoluteFill, bottom: "1.5%", overflow: "hidden" },
  weighed: { alignSelf: "flex-start", transformOrigin: "left" },
});

/** Whether [draw] takes a moment to show, unlike a text or a shape. */
const loads = (draw: FlightDrawing): boolean =>
  "image" in draw || ("node" in draw && draw.waits === true);

/** What the layer draws of a flight: what flies, and from the tap on what has to load for it. */
const drawnParts = ({ parts, stage }: Flight) =>
  Object.entries(parts).flatMap(([name, part]) => {
    const { fromRect } = part;
    if (fromRect === undefined || (part.toNow === undefined && stage === "flying")) return [];
    if (!canCarry(part) && !loads(part.draw)) return [];
    return [[name, { ...part, fromRect }] as const];
  });

/** Draws the copies above everything, and nothing while none flies. Mounted once, at the root. */
export function FlightLayer() {
  const all = useSyncExternalStore(flights.subscribe, flights.get);
  const kept = keptFlight(all);
  const aloft = [...all].filter(([key, { stage }]) => stage !== "resting" || key === kept);
  if (!aloft.some(([, flight]) => drawnParts(flight).length > 0)) return null;
  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={StyleSheet.absoluteFill}
    >
      {aloft.map(([key, flight]) => {
        const { plan, born, trip, progress, turned, shown, stage } = flight;
        return (
          <Fragment key={`${key}:${born}`}>
            {drawnParts(flight).map(([name, part]) => (
              <Copy
                key={name}
                part={part}
                from={part.fromRect}
                toNow={part.toNow}
                seen={stage === "flying" || flight.towards === "from"}
                tookOff={part.tookOff}
                turned={turned}
                shown={shown}
                ease={plan.ease ?? "inOut"}
                progress={progress}
                trip={trip}
                onDrawn={() => flightDrawn(key, name)}
                onGone={() => flightUndrawn(key, name)}
              />
            ))}
          </Fragment>
        );
      })}
    </View>
  );
}

/** Whether the copy of [part] is standing in for this end of it: hide the end while it is. */
export const useFlightAway = (key: string, part: string, end: "from" | "to"): boolean =>
  useSyncExternalStore(
    flights.subscribe,
    () => endLook(flights.get().get(key), part, end) === "away",
  );

const RESTS = { 0: makeMutable(0), 1: makeMutable(1) } as const;

/**
 * How far flight [key] is, from 0 at its source to 1 at its destination, for what moves along with
 * it. Without a flight it is [rest]: 0 on the screen a flight leaves, 1 on the one it opens. It
 * runs its course too when nothing could be carried, so what follows it still eases in. [late] on a
 * page whose ends come after its first commit: the flight's own limit drops it instead.
 */
export const useFlightProgress = (key: string, rest: 0 | 1, late = false): SharedValue<number> => {
  const progress = useSyncExternalStore(flights.subscribe, () => {
    const flight = flights.get().get(key);
    return flight === undefined || flight.stage === "resting" ? RESTS[rest] : flight.progress;
  });
  // A page that opened without any end of the flight would wait at 0 for it.
  useEffect(() => {
    if (rest === 1 && !late) dropWaiting(key);
  }, [key, rest, late]);
  return progress;
};

/** Where flight [key] is heading, for what must stay on screen until it lands; "" without one. */
export const useFlightHeading = (key: string): "from" | "to" | "rest" | "" =>
  useSyncExternalStore(flights.subscribe, () => {
    const flight = flights.get().get(key);
    if (flight === undefined) return "";
    return flight.stage === "resting" ? "rest" : flight.towards;
  });

/** Whether the page [flight] opened has it landed: from the start without one, and then for good. */
export const useFlightLanded = (flight: string): boolean => {
  const [landed, setLanded] = useState(() => !flights.get().has(flight));
  useEffect(() => {
    if (landed) return;
    // It may still wait for its place: some pages are laid out before they draw it.
    const heard = () => {
      const stage = flights.get().get(flight)?.stage;
      if (stage !== undefined && stage !== "resting") return;
      stop();
      // The frame it lands in is still its own.
      requestAnimationFrame(() => setLanded(true));
    };
    const stop = flights.subscribe(heard);
    heard();
    return stop;
  }, [landed, flight]);
  return landed;
};

const onItsWay = (key: string): boolean => {
  const flight = flights.get().get(key);
  return flight?.towards === "to" && flight.stage === "flying";
};

/**
 * [page] as drawn before [flight] left, until it has landed: what a read brings meanwhile then comes
 * at once. The same element, so React doesn't render the page at all.
 */
export const useHeldInFlight = (flight: string, page: ReactElement): ReactElement => {
  "use no memo";
  const held = useRef(page);
  const [, again] = useReducer((count: number) => count + 1, 0);
  // oxlint-disable-next-line react/refs -- What the last commit drew, read only while it flies.
  const drawn = onItsWay(flight) ? held.current : page;
  useLayoutEffect(() => {
    held.current = drawn;
    if (drawn !== page) afterFlights(again);
  }, [drawn, page]);
  return drawn;
};

/**
 * A place where a [part] of a flight lands, wrapped round what belongs there. It shows its
 * children unless their copy is on its way, and sends the flight home when it unmounts. With
 * `end="from"` it only hides the source while its copy is away. [stays]: unmounting leaves the
 * flight as it is, for a page that sends it home itself and may trade this end for other content.
 */
export function FlightEnd({
  flight: key,
  part,
  end = "to",
  radius,
  size,
  fixed,
  colour,
  opacity,
  place,
  stays = false,
  style,
  children,
}: Omit<FlightPlace, "at"> & {
  flight: string;
  part: string;
  end?: "from" | "to";
  /** Where it rests, for an end that is itself moving as the flight lands on it (a rising sheet). */
  place?: ((node: Measurable | null) => OverlayRect | undefined) | undefined;
  stays?: boolean;
  style?: StyleProp<ViewStyle>;
  children?: ReactNode;
}) {
  const view = useRef<ComponentRef<typeof View>>(null);
  const page = useContext(PageLeaving);
  const flight = useFlight(key);
  const look = endLook(flight, part, end);
  // Changes with each flight that comes looking for this end.
  const awaited = flight?.stage === "waiting" ? flight.leg : 0;
  const progress = flight?.progress ?? RESTS[1];
  const ms = flight?.ms ?? 0;
  const land = useCallback(() => {
    if (end === "to")
      landFlight(key, part, {
        at: () => (place === undefined ? view.current : place(view.current)),
        radius,
        size,
        fixed,
        colour,
        opacity,
      });
  }, [key, part, end, radius, size, fixed, colour, opacity, place]);
  useLayoutEffect(land, [land, awaited]);
  // An insertion effect ends only as the view is removed. A layout effect would also end when a
  // deeper page freezes this one, and send the copy home under it.
  const inSight = useRef(false);
  useInsertionEffect(() => {
    if (end !== "to" || stays) return undefined;
    // Closed along with the page over it, it isn't what leaves the screen: nothing flies from it.
    const pageStays = () => page?.current === false;
    return () => (inSight.current ? leaveFlight(key, pageStays) : settleFlight(key));
  }, [key, end, stays, page]);
  // As it's removed, this one ends after the one above.
  useLayoutEffect(() => {
    inSight.current = true;
    return () => {
      inSight.current = false;
    };
  }, []);
  const fading = look === "fading";
  const carried = flight?.parts[part];
  // Under a copy that dissolves it shows from the moment that one has landed.
  const under =
    end === "to" && look === "away" && flight?.stage === "flying" && carried?.dissolves === true;
  const landed = carried?.window?.[1] ?? 1;
  const fade = useAnimatedStyle(() => ({
    opacity: fading
      ? Math.min(1, (progress.get() * ms) / FADE_MS)
      : under && progress.get() < landed
        ? 0
        : 1,
  }));
  return (
    // React hides it in the commit that shows or drops the copy, so the two never both leave.
    <View
      ref={view}
      // Android finds a closing page's pictures by it (PageClose.kt, in the react-native-screens
      // patch). A text fades with its page instead.
      nativeID={end === "to" && size === undefined ? "flight-end" : undefined}
      collapsable={false}
      onLayout={land}
      style={[style, { opacity: look === "away" && !under ? 0 : 1 }]}
    >
      <Animated.View style={fade}>{children}</Animated.View>
    </View>
  );
}
