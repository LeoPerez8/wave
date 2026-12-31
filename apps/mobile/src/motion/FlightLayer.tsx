import { drawnTextSize, MOTION_MS, type OverlayRect } from "@wave/core";
import { Image } from "expo-image";
import {
  Fragment,
  useCallback,
  useEffect,
  useInsertionEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ComponentRef,
  type ReactNode,
} from "react";
import { StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import Animated, {
  interpolateColor,
  makeMutable,
  useAnimatedReaction,
  useAnimatedStyle,
  type SharedValue,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

import { Text } from "@/components/Text";
import { useDrawnTextSizes } from "@/native/drawnTextSizes";
import { useThemeColor } from "@/theme/useThemeColor";

import {
  canCarry,
  dropWaiting,
  endFlight,
  endLook,
  flightDrawn,
  flights,
  landFlight,
  leaveFlight,
  type Flight,
  type FlightDrawing,
  type FlightGoal,
  type FlightPart,
  type FlightPlace,
} from "./flight";
import { flightAt, flightFrame, homeFrom, keptUnder, type FlightLeg } from "./flightPath";
import type { Measurable } from "./measureRect";

/** The standard crossfade, for an end whose copy could not fly. */
const FADE_MS = MOTION_MS.tileCrossfade;

const WHOLE: readonly [number, number] = [0, 1];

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
        ? { width: widthOf(from), height: heightOf(from) }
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

/** One moving copy. It renders once; the UI thread does the rest. */
function Copy({
  part,
  from,
  to,
  toNow,
  tookOff,
  turned,
  ease,
  progress,
  over,
  shown,
  onDrawn,
}: {
  part: FlightPart;
  from: OverlayRect;
  to: OverlayRect;
  toNow: SharedValue<FlightGoal>;
  tookOff: SharedValue<OverlayRect> | undefined;
  turned: SharedValue<number>;
  ease: FlightLeg["ease"];
  progress: SharedValue<number>;
  /** The part it stays `under`. */
  over: Flight["parts"][string] | undefined;
  shown: SharedValue<number>;
  onDrawn: () => void;
}) {
  const { draw } = part;
  const sizes = useDrawnTextSizes();
  // Kept as it took off: a destination that moves is followed through [toNow] alone.
  const [leg] = useState(() => legOf(part, from, to, ease, (size) => drawnTextSize(sizes, size)));
  const [above] = useState(() =>
    over !== undefined && canCarry(over)
      ? {
          leg: { from: over.fromRect, window: over.window ?? WHOLE, ease },
          to: over.toNow,
        }
      : undefined,
  );
  const { width, height } = leg.base;
  const { now } = part.from;
  const style = useAnimatedStyle(() => {
    const { translateX, translateY, scaleX, scaleY, borderRadius, opacity } = flightFrame(
      flightAt(progress.get(), leg),
      leg,
      toNow.get(),
      sourceNow(now, tookOff, turned.get(), progress.get()),
    );
    const down =
      above === undefined
        ? 0
        : keptUnder(
            progress.get(),
            { leg, to: toNow.get() },
            { leg: above.leg, to: above.to.get() },
          );
    return {
      // A source that moves stands for its copy until takeoff.
      opacity:
        now !== undefined && progress.get() === 0 && turned.get() === 0 ? 0 : opacity * shown.get(),
      borderRadius,
      transform: [{ translateX }, { translateY: translateY + down }, { scaleX }, { scaleY }],
    };
  });
  const later = "image" in draw || ("node" in draw && draw.waits === true);
  useLayoutEffect(() => {
    if (!later) onDrawn();
  }, [later, onDrawn]);
  return (
    <Animated.View
      style={[
        { position: "absolute", left: 0, top: 0, width, height },
        "text" in draw ? { justifyContent: "center" } : { overflow: "hidden" },
        style,
      ]}
    >
      {"image" in draw ? (
        <Picture
          uri={draw.image}
          preview={draw.preview}
          leg={leg}
          to={to}
          toNow={toNow}
          progress={progress}
          onDrawn={onDrawn}
        />
      ) : "node" in draw ? (
        draw.node({ progress, onDrawn })
      ) : (
        <Ink draw={draw} part={part} leg={leg} progress={progress} />
      )}
    </Animated.View>
  );
}

/** The image, kept in proportion inside a box whose shape changes on the way. */
function Picture({
  uri,
  preview,
  leg,
  to,
  toNow,
  progress,
  onDrawn,
}: {
  uri: string;
  preview: string | undefined;
  leg: FlightLeg;
  to: OverlayRect;
  toNow: SharedValue<FlightGoal>;
  progress: SharedValue<number>;
  onDrawn: () => void;
}) {
  const { from, base } = leg;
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
  const reshapes = Math.abs(widthOf(from) * heightOf(to) - widthOf(to) * heightOf(from)) > 1;
  if (!reshapes) return image;
  return (
    <Reshaped leg={leg} base={base} toNow={toNow} progress={progress}>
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
  const colour = useAnimatedStyle(() => ({
    [property]: interpolateColor(flightAt(progress.get(), leg), [0, 1], [from, to]),
  }));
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
  return draw.weight === 300 ? (
    <Text variant="title1" {...words}>
      {draw.text}
    </Text>
  ) : (
    <Text variant="body" weight={draw.weight ?? 400} {...words}>
      {draw.text}
    </Text>
  );
}

/** Ends a flight a drag leads once its position rests at either end. */
function EndsAtRest({ flight, progress }: { flight: string; progress: SharedValue<number> }) {
  useAnimatedReaction(
    () => progress.get() > 0 && progress.get() < 1,
    (between, before) => {
      if (before === true && !between) scheduleOnRN(endFlight, flight);
    },
  );
  return null;
}

/** Draws the copies above everything, and nothing while none flies. Mounted once, at the root. */
export function FlightLayer() {
  const all = useSyncExternalStore(flights.subscribe, flights.get);
  const aloft = [...all].filter(([, { stage }]) => stage === "loading" || stage === "flying");
  if (aloft.length === 0) return null;
  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={StyleSheet.absoluteFill}
    >
      {aloft.map(([key, { plan, born, parts, progress, shown, turned }]) => (
        <Fragment key={`${key}:${born}`}>
          {plan.progress === undefined ? null : (
            <EndsAtRest flight={key} progress={plan.progress} />
          )}
          {Object.entries(parts).map(([name, part]) =>
            canCarry(part) ? (
              <Copy
                key={name}
                part={part}
                from={part.fromRect}
                to={part.toRect}
                toNow={part.toNow}
                tookOff={part.tookOff}
                turned={turned}
                ease={plan.ease ?? "inOut"}
                progress={progress}
                over={part.under === undefined ? undefined : parts[part.under]}
                shown={shown}
                onDrawn={() => flightDrawn(key, name)}
              />
            ) : null,
          )}
        </Fragment>
      ))}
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
  useInsertionEffect(() => {
    if (end === "to" && !stays) return () => leaveFlight(key);
    return undefined;
  }, [key, end, stays]);
  const fading = look === "fading";
  const fade = useAnimatedStyle(() => ({
    opacity: fading ? Math.min(1, (progress.get() * ms) / FADE_MS) : 1,
  }));
  return (
    // React hides it in the commit that shows or drops the copy, so the two never both leave.
    <View
      ref={view}
      collapsable={false}
      onLayout={land}
      style={[style, { opacity: look === "away" ? 0 : 1 }]}
    >
      <Animated.View style={fade}>{children}</Animated.View>
    </View>
  );
}
