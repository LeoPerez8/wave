import { MOTION_MS } from "@wave/core";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ComponentRef,
  type ReactNode,
  type RefObject,
} from "react";
import { StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";

import { dropPart, dropWaiting, flightBrings, type FlightPart, type FlightPlace } from "./flight";
import { FlightFade } from "./FlightFade";
import { FlightEnd } from "./FlightLayer";
import { useFlightSource, usePartAway } from "./flightSource";
import { headInSight } from "./measureRect";
import { startPageFlight, usePageFlight } from "./pageFlight";

/**
 * A row that opens a page with the row's own name: the name rises and grows into the page's title,
 * and its number, if it has one, goes to the count line.
 *
 *   // The row. [opens] is the path `pushPage` is given; undefined while a tap opens nothing.
 *   const page = useRowPage(opens, { name: { text: label, size: TITLE3_SIZE } });
 *   <View ref={page.title} collapsable={false} style={page.nameAway && AWAY}>…</View>
 *   onPress={() => { page.fly(); onPress(); }}
 *   // The page. `ScreenHeader`, a pushed `LargeTitle` and `CountLine` take them in by themselves.
 *   <PageBody>…</PageBody>
 */

type Place = RefObject<ComponentRef<typeof View> | null>;

interface RowText {
  readonly text: string;
  readonly size: number;
}

interface Row {
  readonly name: RowText;
  readonly count?: RowText | undefined;
  /** The part without which nothing flies; the name when left out. */
  readonly lead?: string | undefined;
  readonly ms?: number | undefined;
  /** The part of the flight its words move in. */
  readonly window?: readonly [number, number] | undefined;
  /** The part its words stay under (`FlightPart`). */
  readonly under?: string | undefined;
  /** What else goes along, each from a place of the row. */
  readonly more?:
    ((from: (place: Place) => FlightPlace["at"]) => Record<string, FlightPart>) | undefined;
}

/** The row's own parts are across before the page has settled. */
export const CROSSING = [0, 0.8] as const;
/** The page comes in under its title once the list's rows have stepped aside. */
const PAGE_WINDOW = [0.22, 0.85] as const;
/** The word after the count shows as the number lands beside it. */
const COUNT_WINDOW = [0.7, 1] as const;

export function useRowPage(opens: string | undefined, row: Row) {
  const title = useRef<ComponentRef<typeof View>>(null);
  const figure = useRef<ComponentRef<typeof View>>(null);
  const { key, from, left } = useFlightSource(opens);
  const nameAway = usePartAway(key, "name");
  const countAway = usePartAway(key, "count");
  /** Call it as the tap happens, before the page is pushed. */
  const fly = () => {
    if (opens === undefined) return;
    const { name, count, window = CROSSING, under } = row;
    left(
      startPageFlight(
        opens,
        {
          ms: row.ms ?? MOTION_MS.rowToPage,
          underChrome: true,
          parts: {
            ...row.more?.(from),
            name: {
              draw: { text: name.text, weight: 400 },
              from: { at: from(title), size: name.size },
              window,
              under,
            },
            ...(count && {
              count: {
                draw: { text: count.text, tone: "secondary" },
                from: { at: from(figure), size: count.size },
                window,
                under,
              },
            }),
          },
        },
        row.lead ?? "name",
      ),
    );
  };
  return { key, title, figure, nameAway, countAway, fly };
}

/**
 * Whether the page's end of [part] takes in the text that flies, by whether it [reads] so. Kept: a
 * flight forgotten since doesn't move this place. Once the page's text changes, the old one stays
 * here on Back, where the row shows its own.
 */
const useTextLands = (flight: string, part: string, reads: (text: string) => boolean): boolean => {
  const [lands] = useState(() => flightBrings(flight, part, reads));
  useEffect(() => {
    if (lands && flightBrings(flight, part, (text) => !reads(text))) dropPart(flight, part);
  }, [lands, flight, part, reads]);
  return lands;
};

/** The page's [title], where the name of the row tapped lands when the two read the same. */
export function TitleEnd({
  title,
  size,
  oneLine = false,
  style,
  children,
}: {
  title: string;
  size: number;
  /** It never wraps, whatever the height of [children]. */
  oneLine?: boolean;
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
}) {
  const flight = usePageFlight();
  const reads = useCallback((name: string) => name.toLowerCase() === title.toLowerCase(), [title]);
  const lands = useTextLands(flight, "name", reads);
  // Nothing on the page waits for a name that isn't its own. A flight without one isn't the title's.
  useEffect(() => {
    if (!lands && flightBrings(flight, "name", () => true)) dropWaiting(flight);
  }, [lands, flight]);
  return lands ? (
    <FlightEnd
      flight={flight}
      part="name"
      size={size}
      oneLine={oneLine}
      place={headInSight}
      style={style}
    >
      {children}
    </FlightEnd>
  ) : (
    <View style={style}>{children}</View>
  );
}

/** A count [line], where the number of the row tapped lands when it begins with it: the words follow. */
export function CountEnd({
  line,
  size,
  dissolves = false,
  children,
}: {
  line: string;
  size: number;
  /** It fades into the line instead of landing in it, for a line in other letters than the row's. */
  dissolves?: boolean;
  children: ReactNode;
}) {
  const flight = usePageFlight();
  const reads = useCallback(
    (count: string) => /^\s/.test(line.slice(count.length)) && line.startsWith(count),
    [line],
  );
  const lands = useTextLands(flight, "count", reads);
  if (!lands) return children;
  return (
    <View>
      <FlightEnd
        flight={flight}
        part="count"
        size={size}
        opacity={dissolves ? 0 : 1}
        place={headInSight}
        style={StyleSheet.absoluteFill}
      />
      <FlightFade flight={flight} window={COUNT_WINDOW}>
        {children}
      </FlightFade>
    </View>
  );
}

/** A page under its title, which comes in behind what flies to it. */
export function PageBody({ children }: { children: ReactNode }) {
  return (
    <FlightFade flight={usePageFlight()} window={PAGE_WINDOW} fills>
      {children}
    </FlightFade>
  );
}
