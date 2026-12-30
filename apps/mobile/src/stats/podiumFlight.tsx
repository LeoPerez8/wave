import {
  genreFamilyName,
  MOTION_MS,
  RADIUS,
  type GenreFamily,
  type statsGenrePodium,
} from "@wave/core";
import { useLayoutEffect, useRef, useState, type ComponentRef } from "react";
import { Dimensions, View } from "react-native";
import Animated, { useAnimatedStyle } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { CELL } from "@/catalog/grid";
import { Text } from "@/components/Text";
import { CAPTION_SIZE, FOOTNOTE_SIZE } from "@/components/textVariants";
import { statsGenreSubject } from "@/library/routes";
import { useLocalisation } from "@/localisation/localisation";
import { endFlight, flights } from "@/motion/flight";
import { useFlightAway } from "@/motion/FlightLayer";
import { inSight, samePlace, startSceneFlight, useSceneProgress } from "@/motion/flightScene";
import { measureRectNow } from "@/motion/measureRect";
import { sceneStep } from "@/motion/sceneStep";
import { useThemeColor } from "@/theme/useThemeColor";

import { NAME_OVER_BAR, podiumBarAt, podiumDropAt, type PodiumBox } from "./podiumPath";

export type PodiumBar = ReturnType<typeof statsGenrePodium>[number];

/** How far the light reaches down the genre's page, under its title. */
const LIGHT = 118;

/** The podium as the flight draws it: the tapped bar over the page, the others sinking. */
function PodiumScene({
  bars,
  tapped,
  podium,
  edge,
  background,
  light,
}: {
  bars: readonly PodiumBar[];
  tapped: PodiumBar;
  podium: PodiumBox;
  edge: number;
  background: string;
  light: PodiumBox;
}) {
  const progress = useSceneProgress();
  const from = {
    left: podium.left + tapped.visibleLeft + edge,
    top: podium.top + podium.height - tapped.height + edge,
    width: tapped.visibleWidth - 2 * edge,
    height: tapped.height - edge,
  };
  const grows = useAnimatedStyle(() => podiumBarAt(progress.get(), from, light, RADIUS.tile));
  const rank = useAnimatedStyle(() => ({ opacity: 1 - sceneStep(progress.get(), 0, 0.25) }));
  return (
    <>
      <View style={{ position: "absolute", overflow: "hidden", ...podium }}>
        {bars
          .filter((bar) => bar !== tapped)
          .sort((a, b) => a.layer - b.layer)
          .map((bar, order) => (
            <SinkingBar
              key={bar.family.key}
              bar={bar}
              order={order}
              edge={edge}
              background={background}
            />
          ))}
      </View>
      <Animated.View
        style={[
          { position: "absolute", overflow: "hidden", backgroundColor: tapped.fill },
          { alignItems: "center", paddingTop: CELL },
          grows,
        ]}
      >
        <Animated.View style={rank}>
          <Rank bar={tapped} />
        </Animated.View>
      </Animated.View>
    </>
  );
}

function SinkingBar({
  bar,
  order,
  edge,
  background,
}: {
  bar: PodiumBar;
  order: number;
  edge: number;
  background: string;
}) {
  const progress = useSceneProgress();
  const sinks = useAnimatedStyle(() => ({
    transform: [{ translateY: podiumDropAt(progress.get(), order) * bar.height }],
  }));
  return (
    <Animated.View
      style={[
        { position: "absolute", bottom: 0, left: bar.left, width: bar.width, height: bar.height },
        sinks,
      ]}
    >
      <View style={podiumBarPaint(bar, edge, background)}>
        <Rank bar={bar} />
      </View>
    </Animated.View>
  );
}

/** A bar's paint, over the whole of the box it stands in. */
export const podiumBarPaint = (bar: PodiumBar, edge: number, background: string) =>
  ({
    flex: 1,
    alignItems: "center",
    paddingTop: CELL,
    // The rank centres on the part its neighbours leave showing.
    paddingLeft: bar.visibleLeft - bar.left,
    paddingRight: bar.left + bar.width - (bar.visibleLeft + bar.visibleWidth),
    backgroundColor: bar.fill,
    borderColor: background,
    borderWidth: edge,
    borderBottomWidth: 0,
    borderTopLeftRadius: RADIUS.tile,
    borderTopRightRadius: RADIUS.tile,
  }) as const;

export function Rank({ bar }: { bar: PodiumBar }) {
  return (
    <Text variant="title2" weight={500} tone="none" tabular style={{ color: bar.ink }}>
      {bar.rank}
    </Text>
  );
}

/**
 * The flight from a podium's bar to its genre's page: the bar grows into the top of the page and
 * carries its name and share, as the others sink. Back brings it home while it still stands there.
 */
export function usePodiumFlight(bars: readonly PodiumBar[], edge: number) {
  const { strings } = useLocalisation();
  const insets = useSafeAreaInsets();
  const background = useThemeColor("background");
  const podium = useRef<ComponentRef<typeof View>>(null);
  const [labels] = useState(() => new Map<string, ComponentRef<typeof View> | null>());
  const [flown, setFlown] = useState({ key: "", family: "" });
  const barsAway = useFlightAway(flown.key, "scene", "from");
  const labelAway = useFlightAway(flown.key, "title", "from");
  const latest = useRef(bars);
  useLayoutEffect(() => {
    latest.current = bars;
  }, [bars]);

  const fly = (family: GenreFamily): void => {
    const tapped = bars.find((bar) => bar.family.key === family.key);
    const place = measureRectNow(podium.current);
    if (tapped === undefined || place === undefined) return;
    const top = place.bottom - tapped.height;
    if (!inSight({ ...place, top })) return;
    // One still on its way home gives its bars back to the new one.
    if (flights.get().has(flown.key)) endFlight(flown.key);
    const { width } = Dimensions.get("window");
    const box = {
      left: place.left,
      top: place.top,
      width: place.right - place.left,
      height: place.bottom - place.top,
    };
    const light = { left: 0, top: 0, width, height: Math.max(LIGHT, insets.top + LIGHT / 2) };
    // A name on two lines has no one line to travel as: the page's title fades in instead.
    const text = (part: string, size: number) => () => {
      const rect = measureRectNow(labels.get(`${part}:${family.key}`));
      const lines = rect && (rect.bottom - rect.top) / (size * Dimensions.get("window").fontScale);
      return lines !== undefined && lines < 2 ? rect : null;
    };
    const stands = () =>
      latest.current.some(
        (bar) =>
          bar.family.key === family.key &&
          bar.left === tapped.left &&
          bar.height === tapped.height &&
          bar.share === tapped.share,
      );
    const key = startSceneFlight(statsGenreSubject(family.key), {
      ms: MOTION_MS.barToGenre,
      still: () => stands() && samePlace(measureRectNow(podium.current), place),
      draw: () => (
        <PodiumScene
          bars={bars}
          tapped={tapped}
          podium={box}
          edge={edge}
          background={background}
          light={light}
        />
      ),
      parts: {
        title: {
          draw: { text: genreFamilyName(tapped.family.name, strings), weight: 400 },
          from: { at: text("name", FOOTNOTE_SIZE), size: FOOTNOTE_SIZE },
          window: [0.05, 0.7],
          over: { colour: tapped.ink, until: NAME_OVER_BAR },
        },
        share: {
          draw: { text: strings.stats.genrePercent(tapped.share), weight: 500 },
          from: { at: text("share", CAPTION_SIZE), size: CAPTION_SIZE },
          window: [0.05, 0.7],
        },
      },
    });
    if (key !== undefined) setFlown({ key, family: family.key });
  };

  return {
    podium,
    /** Marks a label's text as where a copy of it leaves from. */
    label: (part: "name" | "share", family: string) => (view: ComponentRef<typeof View> | null) => {
      labels.set(`${part}:${family}`, view);
    },
    barsAway,
    away: (family: string) => labelAway && flown.family === family,
    fly,
  };
}
