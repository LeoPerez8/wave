import { MOTION_MS } from "@wave/core";
import { useRef, type ComponentRef, type ReactNode } from "react";
import { StyleSheet, type View as RNView, View } from "react-native";
import Animated, { interpolate, useAnimatedStyle } from "react-native-reanimated";

import { CATALOG_SIZE, FOOTNOTE_SIZE, SUBHEADLINE_SIZE } from "@/components/textVariants";
import { FlightEnd, useFlightProgress } from "@/motion/FlightLayer";
import { useFlightSource, usePartAway } from "@/motion/flightSource";
import { startPageFlight } from "@/motion/pageFlight";
import { useThemeColor } from "@/theme/useThemeColor";

import { COUNT_WINDOW, genrePageSubject, PAGE_WINDOW } from "./genrePage";
import { grid } from "./grid";

/** The row's own parts are across before the page has settled. */
const CROSSING = [0, 0.8] as const;

/**
 * A genre's row whose [name] becomes its page's title, its [count] the count line and its bar the
 * line under Find. Undefined [opens]: its tap opens no genre.
 */
export function useGenreSource(opens: number | undefined, name: string, count: string) {
  const title = useRef<ComponentRef<typeof RNView>>(null);
  const figure = useRef<ComponentRef<typeof RNView>>(null);
  const bar = useRef<ComponentRef<typeof RNView>>(null);
  const [accent, secondary] = useThemeColor(["accent", "secondary"]);
  const { key, from, left } = useFlightSource(opens);
  const nameAway = usePartAway(key, "name");
  const countAway = usePartAway(key, "count");
  const barAway = usePartAway(key, "bar");
  /** Call it as the tap happens, before the page is pushed. */
  const fly = () => {
    if (opens === undefined) return;
    left(
      startPageFlight(
        genrePageSubject(opens),
        {
          ms: MOTION_MS.genreToPage,
          underChrome: true,
          parts: {
            name: {
              draw: { text: name, weight: 400 },
              from: { at: from(title), size: SUBHEADLINE_SIZE },
              window: CROSSING,
            },
            count: {
              draw: { text: count, colour: secondary },
              from: { at: from(figure), size: FOOTNOTE_SIZE },
              window: CROSSING,
            },
            bar: { draw: { shape: accent }, from: { at: from(bar) }, window: CROSSING },
          },
        },
        "name",
      ),
    );
  };
  return { title, figure, bar, nameAway, countAway, barAway, fly };
}

/** What shows on the genre page during [window] of [flight]; there already without one. */
function Arriving({
  flight,
  window,
  fills = false,
  children,
}: {
  flight: string;
  window: readonly [number, number];
  fills?: boolean;
  children: ReactNode;
}) {
  const progress = useFlightProgress(flight, 1, true);
  const style = useAnimatedStyle(() => ({
    opacity: interpolate(progress.get(), window, [0, 1], "clamp"),
  }));
  return <Animated.View style={[fills && styles.fills, style]}>{children}</Animated.View>;
}

/** The genre page's count line, where the row's number lands: the word comes in after it. */
export function CountEnd({ flight, children }: { flight: string; children: ReactNode }) {
  return (
    <View>
      <FlightEnd flight={flight} part="count" size={CATALOG_SIZE} style={StyleSheet.absoluteFill} />
      <Arriving flight={flight} window={COUNT_WINDOW}>
        {children}
      </Arriving>
    </View>
  );
}

/**
 * The genre page under its title. The row's bar lands on the line under Find, [lineAbove] this, or
 * fades out at the page's top while Find waits out of sight (undefined).
 */
export function GenrePageBody({
  flight,
  lineAbove,
  children,
}: {
  flight: string;
  lineAbove: number | undefined;
  children: ReactNode;
}) {
  const separator = useThemeColor("separator");
  return (
    <>
      <Arriving flight={flight} window={PAGE_WINDOW} fills>
        {children}
      </Arriving>
      <FlightEnd
        flight={flight}
        part="bar"
        colour={separator}
        opacity={lineAbove === undefined ? 0 : 1}
        style={[styles.line, { top: -(lineAbove ?? 0) }]}
      />
    </>
  );
}

const styles = StyleSheet.create({
  fills: { flex: 1 },
  line: {
    position: "absolute",
    left: grid.margin,
    right: grid.margin,
    height: StyleSheet.hairlineWidth,
  },
});
