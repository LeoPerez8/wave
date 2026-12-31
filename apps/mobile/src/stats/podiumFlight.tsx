import {
  drawnTextSize,
  genreFamilyName,
  MOTION_MS,
  RADIUS,
  type GenreFamily,
  type OverlayRect,
  type statsGenrePodium,
} from "@wave/core";
import {
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ComponentRef,
  type ReactNode,
} from "react";
import { Dimensions, type View } from "react-native";
import Animated, { interpolateColor, useAnimatedStyle } from "react-native-reanimated";

import { CELL } from "@/catalog/grid";
import { useOverlayHeaderHeight } from "@/components/ScreenHeader";
import { Text } from "@/components/Text";
import { FOOTNOTE_SIZE, LARGE_TITLE_SIZE } from "@/components/textVariants";
import { TITLE_CONTROL } from "@/components/titleMenu";
import { statsGenreSubject } from "@/library/routes";
import { useLocalisation } from "@/localisation/localisation";
import { endFlight, flights } from "@/motion/flight";
import { useFlightAway } from "@/motion/FlightLayer";
import { coveredAt, mix } from "@/motion/flightPath";
import { inSight, samePlace, startSceneFlight, useSceneProgress } from "@/motion/flightScene";
import { measureRectNow } from "@/motion/measureRect";
import { sceneStep } from "@/motion/sceneStep";
import { useDrawnTextSizes } from "@/native/drawnTextSizes";
import { useThemeColor } from "@/theme/useThemeColor";

import {
  CARRIES,
  podiumCardAt,
  podiumGroundAt,
  podiumInkUntil,
  podiumWeightAt,
  type PodiumFace,
} from "./podiumPath";

export type PodiumBar = ReturnType<typeof statsGenrePodium>[number];

type Until = ReturnType<typeof podiumInkUntil>;

/** What shows of [bar] on a podium standing at [podium], inside its [edge]. */
const faceOf = (bar: PodiumBar, podium: OverlayRect, edge: number): PodiumFace => {
  const right = bar.visibleLeft + bar.visibleWidth;
  // A neighbour in front brings its own edge.
  const free = { left: bar.visibleLeft === bar.left, right: right === bar.left + bar.width };
  return {
    rect: {
      left: podium.left + bar.visibleLeft + (free.left ? edge : 0),
      right: podium.left + right - (free.right ? edge : 0),
      top: podium.bottom - bar.height + edge,
      bottom: podium.bottom,
    },
    corners: { left: free.left ? RADIUS.tile : 0, right: free.right ? RADIUS.tile : 0 },
  };
};

/** The tapped bar as a card that takes its name to the page's title. The podium stays with its page. */
function PodiumScene({
  flight,
  bar,
  face,
  header,
  until,
  background,
  foreground,
}: {
  flight: string;
  bar: PodiumBar;
  face: PodiumFace;
  /** The page's header row, for a page whose title isn't the bar's name. */
  header: OverlayRect;
  until: Until;
  background: string;
  foreground: string;
}) {
  const { strings } = useLocalisation();
  const progress = useSceneProgress();
  const name = useSyncExternalStore(flights.subscribe, () => flights.get().get(flight)?.parts.name);
  const [from, to] = [name?.fromRect, name?.toRect];
  const carried = to === undefined ? undefined : from;
  const title = to ?? header;
  const card = useAnimatedStyle(() => ({
    ...podiumCardAt(progress.get(), face, carried, title, RADIUS.tile),
    backgroundColor: interpolateColor(
      podiumGroundAt(progress.get()),
      [0, 1],
      [bar.fill, background],
    ),
  }));
  const rank = useAnimatedStyle(() => ({ opacity: 1 - sceneStep(progress.get(), 0, 0.25) }));
  return (
    <>
      <Animated.View style={[{ position: "absolute", overflow: "hidden" }, card]}>
        <Animated.View style={[{ alignItems: "center", paddingTop: CELL }, rank]}>
          <Rank bar={bar} />
        </Animated.View>
      </Animated.View>
      {carried !== undefined && (
        <OwnWeight from={carried} to={title} until={until} inks={[foreground, bar.ink]}>
          {genreFamilyName(bar.family.name, strings)}
        </OwnWeight>
      )}
    </>
  );
}

/** The name in the weight it has under its bar, giving way to the title's as the two fly as one. */
function OwnWeight({
  from,
  to,
  until,
  inks,
  children,
}: {
  from: OverlayRect;
  to: OverlayRect;
  until: Until;
  inks: [string, string];
  children: ReactNode;
}) {
  const progress = useSceneProgress();
  const sizes = useDrawnTextSizes();
  const grown = drawnTextSize(sizes, LARGE_TITLE_SIZE) / drawnTextSize(sizes, FOOTNOTE_SIZE);
  const middle = { from: (from.top + from.bottom) / 2, to: (to.top + to.bottom) / 2 };
  const moves = useAnimatedStyle(() => {
    const at = sceneStep(progress.get(), CARRIES[0], CARRIES[1]);
    return {
      opacity: podiumWeightAt(progress.get()),
      transform: [
        { translateX: mix(from.left, to.left, at) },
        { translateY: mix(middle.from, middle.to, at) - (from.bottom - from.top) / 2 },
        { scale: mix(1, grown, at) },
      ],
    };
  });
  const ink = useAnimatedStyle(() => ({
    color: interpolateColor(coveredAt(progress.get(), until), [0, 1], inks),
  }));
  return (
    <Animated.View
      style={[{ position: "absolute", left: 0, top: 0, transformOrigin: "left center" }, moves]}
    >
      <Text variant="footnote" weight={500} tone="none" numberOfLines={1} animated style={ink}>
        {children}
      </Text>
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
 * The flight from a podium's bar to its genre's page: the bar takes its name to the title, turning
 * into the page's ground. Back brings it home while it still stands there.
 */
export function usePodiumFlight(bars: readonly PodiumBar[], edge: number) {
  const { strings } = useLocalisation();
  const ceiling = useOverlayHeaderHeight();
  const [foreground, background] = useThemeColor(["foreground", "background"]);
  const podium = useRef<ComponentRef<typeof View>>(null);
  const [names] = useState(() => new Map<string, ComponentRef<typeof View> | null>());
  const [flown, setFlown] = useState({ key: "", family: "" });
  const barAway = useFlightAway(flown.key, "scene", "from");
  const nameAway = useFlightAway(flown.key, "name", "from");
  const latest = useRef(bars);
  useLayoutEffect(() => {
    latest.current = bars;
  }, [bars]);

  const fly = (family: GenreFamily): void => {
    const tapped = bars.find((bar) => bar.family.key === family.key);
    const place = measureRectNow(podium.current);
    if (tapped === undefined || place === undefined) return;
    const face = faceOf(tapped, place, edge);
    // Part of it under the header would come out over it.
    if (!inSight(face.rect) || face.rect.top < ceiling) return;
    // One still on its way home gives its bar back to the new one.
    if (flights.get().has(flown.key)) endFlight(flown.key);
    const until = podiumInkUntil({ ...tapped, foreground, background });
    // A name on two lines has no one line to travel as: the page's title fades in instead.
    const name = () => {
      const rect = measureRectNow(names.get(family.key));
      const { fontScale } = Dimensions.get("window");
      const lines = rect && (rect.bottom - rect.top) / (FOOTNOTE_SIZE * fontScale);
      return lines !== undefined && lines < 2 && inSight(rect) ? rect : null;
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
      draw: (flight) => (
        <PodiumScene
          flight={flight}
          bar={tapped}
          face={face}
          header={{
            left: face.rect.left,
            right: face.rect.right,
            top: ceiling - TITLE_CONTROL,
            bottom: ceiling,
          }}
          until={until}
          background={background}
          foreground={foreground}
        />
      ),
      parts: {
        name: {
          // The title's weight; the label's own goes with it (`OwnWeight`).
          draw: { text: genreFamilyName(tapped.family.name, strings), weight: 300 },
          from: { at: name, size: FOOTNOTE_SIZE, opacity: 0 },
          window: CARRIES,
          over: { colour: tapped.ink, until },
        },
      },
    });
    if (key !== undefined) setFlown({ key, family: family.key });
  };

  return {
    podium,
    /** Marks a name's text as where a copy of it leaves from. */
    name: (family: string) => (view: ComponentRef<typeof View> | null) => {
      names.set(family, view);
    },
    /** What of [family] has left the podium. */
    away: (family: string) => ({
      bar: barAway && flown.family === family,
      name: nameAway && flown.family === family,
    }),
    fly,
  };
}
