import { useRef, type ComponentRef, type ReactNode } from "react";
import { StyleSheet, type View } from "react-native";

import { FOOTNOTE_SIZE, SUBHEADLINE_SIZE } from "@/components/textVariants";
import { FlightEnd } from "@/motion/FlightLayer";
import { usePartAway } from "@/motion/flightSource";
import { usePageFlight } from "@/motion/pageFlight";
import { CROSSING, PageBody, useRowPage } from "@/motion/rowPage";
import { useThemeColor } from "@/theme/useThemeColor";

import { genrePageSubject } from "./genrePage";
import { grid } from "./grid";

/**
 * A genre's row whose [name] becomes its page's title, its [count] the count line and its bar the
 * line under Find. Undefined [opens]: its tap opens no genre.
 */
export function useGenreSource(opens: number | undefined, name: string, count: string) {
  const bar = useRef<ComponentRef<typeof View>>(null);
  const accent = useThemeColor("accent");
  const { key, ...page } = useRowPage(opens === undefined ? undefined : genrePageSubject(opens), {
    name: { text: name, size: SUBHEADLINE_SIZE },
    count: { text: count, size: FOOTNOTE_SIZE },
    more: (from) => ({
      bar: { draw: { shape: accent }, from: { at: from(bar) }, window: CROSSING },
    }),
  });
  return { ...page, bar, barAway: usePartAway(key, "bar") };
}

/**
 * The genre page under its title. The row's bar lands on the line under Find, [lineAbove] this, or
 * fades out at the page's top while Find waits out of sight (undefined).
 */
export function GenrePageBody({
  lineAbove,
  children,
}: {
  lineAbove: number | undefined;
  children: ReactNode;
}) {
  const separator = useThemeColor("separator");
  const flight = usePageFlight();
  return (
    <>
      <PageBody>{children}</PageBody>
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
  line: {
    position: "absolute",
    left: grid.margin,
    right: grid.margin,
    height: StyleSheet.hairlineWidth,
  },
});
