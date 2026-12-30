import { MOTION_MS, type ListedFamily } from "@wave/core";
import type { GenreRow } from "@wave/client";
import { useEffect, useId, useMemo, type ComponentProps, type ReactNode } from "react";
import { Dimensions, View } from "react-native";
import Animated, { interpolate, useAnimatedStyle } from "react-native-reanimated";

import { familyGenreBars, familySegments, PLAY_WINDOW, splitWindows } from "@/catalog/genreBars";
import { GenreBarRow } from "@/catalog/GenreBarRow";
import { chromeReach } from "@/chrome/chromeReach";
import { endFlight, flights, returnFlight, startFlight } from "@/motion/flight";
import { useFlightAway, useFlightProgress } from "@/motion/FlightLayer";
import { measureRectNow, type Measurable } from "@/motion/measureRect";
import { useThemeColor } from "@/theme/useThemeColor";

type Family = Pick<ListedFamily<GenreRow>, "key" | "genres">;

/** The families of the list [list], whose segments are drawn in [accent]. */
const createSplit = (list: string, accent: string) => {
  const rows = new Map<string, Measurable>();
  let last = "";
  const flightOf = (family: { readonly key: string }) => `family:${list}:${family.key}`;
  return {
    flightOf,
    /** A closed or open family's row, for as long as it shows [key]. */
    place: (key: string) => (view: Measurable | null) => {
      if (view !== null) rows.set(key, view);
      return () => {
        if (rows.get(key) === view) rows.delete(key);
      };
    },
    open: (family: Family, share: number, fontScale: number): void => {
      const { key, genres } = family;
      const at = () => {
        const view = rows.get(key);
        const row = view && measureRectNow(view);
        return row && { row, genres, share, fontScale };
      };
      const now = at();
      if (now === undefined) return;
      const floor = Dimensions.get("window").height - chromeReach.get();
      const ends = familyGenreBars(now);
      // A segment whose genre is out of sight stays in its bar.
      const falling = familySegments(now).filter((_, index) => ends[index]!.bottom <= floor);
      if (falling.length === 0) return;
      last = flightOf(family);
      startFlight(last, {
        ms: MOTION_MS.familySplit,
        underChrome: true,
        parts: Object.fromEntries(
          falling.map(({ shade }, index) => [
            index,
            {
              draw: { shape: accent },
              from: {
                at: () => {
                  const family = at();
                  return family && familySegments(family)[index]?.rect;
                },
                opacity: shade,
              },
              to: {
                at: () => {
                  const family = at();
                  return family && familyGenreBars(family)[index];
                },
              },
              window: splitWindows(index).bar,
            },
          ]),
        ),
      });
    },
    close: (family: Family): void => {
      last = flightOf(family);
      returnFlight(last);
    },
    /** The list moved under the segments on their way: each is where it was going. */
    drop: (): void => {
      const stage = flights.get().get(last)?.stage;
      if (stage !== undefined && stage !== "resting") endFlight(last);
    },
  };
};

/**
 * Library › Genres' families opening: each segment of the family's bar drops and stretches into
 * the bar of its own genre, and goes back as the family closes. Both ends are worked out from the
 * rows' sizes, so the list changes with the tap and nothing waits for the genres' rows. [entries]
 * is what the list shows besides what is unfolded: once it changes, nothing is left in the air.
 */
export function useFamilySplit(entries: unknown) {
  const list = useId();
  const accent = useThemeColor("accent");
  const split = useMemo(() => createSplit(list, accent), [list, accent]);
  useEffect(() => split.drop, [split, entries]);
  return split;
}

/** What an open family's split brings in during [window] of it; there already without one. */
export function SplitFade({
  flight,
  window = PLAY_WINDOW,
  children,
}: {
  flight: string;
  window?: readonly [number, number];
  children: ReactNode;
}) {
  const progress = useFlightProgress(flight, 1, true);
  const style = useAnimatedStyle(() => ({
    opacity: interpolate(progress.get(), window, [0, 1], "clamp"),
  }));
  return <Animated.View style={style}>{children}</Animated.View>;
}

/** The [index]th genre of an open family: its row fades in once its bar has left the family's. */
export function SplitGenreRow({
  flight,
  index,
  ...row
}: ComponentProps<typeof GenreBarRow> & { flight: string; index: number }) {
  const barAway = useFlightAway(flight, String(index), "to");
  return (
    <SplitFade flight={flight} window={splitWindows(index).row}>
      <GenreBarRow {...row} inFamily barAway={barAway} />
    </SplitFade>
  );
}

/** A family's row, which its split measures. */
export function FamilyPlace({
  split,
  family,
  children,
}: {
  split: ReturnType<typeof useFamilySplit>;
  family: string;
  children: ReactNode;
}) {
  const ref = useMemo(() => split.place(family), [split, family]);
  return (
    <View ref={ref} collapsable={false}>
      {children}
    </View>
  );
}
