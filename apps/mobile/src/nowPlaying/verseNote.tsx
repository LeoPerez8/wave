import {
  geniusLineReferents,
  geniusNoteLines,
  MOTION_MS,
  RADIUS,
  readsRightToLeft,
  type GeniusPlacement,
  type GeniusReferent,
  type OverlayRect,
} from "@wave/core";
import {
  use,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ComponentRef,
  type RefObject,
} from "react";
import { StyleSheet, View, type TextLayoutEvent } from "react-native";
import Animated, { useAnimatedStyle } from "react-native-reanimated";

import { CELL } from "@/catalog/grid";
import { Text } from "@/components/Text";
import { SUBHEADLINE_SIZE } from "@/components/textVariants";
import {
  endFlight,
  flights,
  returnFlight,
  startFlight,
  type FlightDrawing,
  type FlightPart,
} from "@/motion/flight";
import { FlightEnd, useFlightProgress } from "@/motion/FlightLayer";
import { measureRectNow, type Measurable } from "@/motion/measureRect";
import { openOverlay, OverlayId, OverlayPlace, whenOverlayCloses } from "@/overlay/overlay";
import { useThemeColor } from "@/theme/useThemeColor";

import { AnnotationCard, annotationLabel } from "./GeniusAnnotations";
import { stretch } from "./playerMorphGeometry";

/**
 * A held lyric line becomes the title of its Genius note and goes back to its place as the card
 * closes. A line may wrap, so each of its rows travels as a copy of its own.
 */
const FLIGHT = "verse-note";
const BOX = "card";
const rowPart = (at: number): string => `row${at}`;

interface Row {
  readonly text: string;
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

/** What a line with notes draws, kept for a hold on it: its text's view and rows. */
export interface VerseSource {
  readonly view: (line: number, text: Measurable | null) => void;
  readonly rows: (line: number, event: TextLayoutEvent) => void;
}

/** One row of the words in the card's title, and how to find it in the lyrics. */
interface TitleRow {
  readonly line: number;
  readonly text: string;
  readonly at: () => OverlayRect | undefined;
}

/** The lines the open note has taken, by the lyrics they are from. */
let taken: { readonly lyrics: object; readonly lines: readonly number[] } | null = null;

/** Whether a line is on its way back, so its place must hold still. */
export const verseComesBack = (): boolean => flights.get().get(FLIGHT)?.heading === "from";

const linesAway = (lyrics: object): string => {
  const flight = flights.get().get(FLIGHT);
  if (taken?.lyrics !== lyrics || flight === undefined) return "";
  // They stay until their copies are drawn over them.
  const leaving = flight.stage === "waiting" || flight.stage === "loading";
  return leaving && flight.heading === "to" ? "" : taken.lines.join();
};

const NONE: ReadonlySet<number> = new Set();

/**
 * The lyrics' side of a held note: [source] keeps what each line draws, [hold] opens the note on a
 * line, and [away] are the lines in the card. [settle] is how far a scroll under way still has to
 * take them up.
 */
export function useVerseNotes({
  lyrics,
  annotations,
  viewport,
  size,
  colourOf,
  settle,
}: {
  /** These lyrics' lines, which say whose they are. */
  lyrics: object;
  annotations: Pick<GeniusPlacement, "lines"> | null;
  viewport: RefObject<Measurable | null>;
  /** The words' font size now, before the phone's own. */
  size: () => number;
  /** A line's colour now; the ink when left out. */
  colourOf?: ((line: number) => string | undefined) | undefined;
  settle?: (() => number) | undefined;
}): {
  readonly source: VerseSource;
  readonly hold: (line: number) => void;
  readonly away: ReadonlySet<number>;
} {
  const drawn = useRef(
    new Map<number, { view?: Measurable | null | undefined; rows?: readonly Row[] }>(),
  );
  const [source] = useState<VerseSource>(() => ({
    view: (line, view) => {
      const { current } = drawn;
      if (view === null) current.delete(line);
      else current.set(line, { ...current.get(line), view });
    },
    rows: (line, { nativeEvent: { lines } }) => {
      const { current } = drawn;
      current.set(line, {
        ...current.get(line),
        rows: lines.map(({ text, x, y, width, height }) => ({
          text: text.trim(),
          left: x,
          top: y,
          right: x + width,
          bottom: y + height,
        })),
      });
    },
  }));
  const now = useRef({ lyrics, annotations, size, colourOf, settle });
  useLayoutEffect(() => {
    now.current = { lyrics, annotations, size, colourOf, settle };
  });

  const hold = useCallback(
    (held: number) => {
      const { annotations: notes, size: sizeNow } = now.current;
      if (notes === null) return;
      const lines = geniusNoteLines(notes, held);
      const place = (line: number, at: number): OverlayRect | undefined => {
        // Another song's lines are there by now.
        if (now.current.lyrics !== lyrics) return undefined;
        const view = measureRectNow(drawn.current.get(line)?.view);
        const row = drawn.current.get(line)?.rows?.[at];
        const shown = measureRectNow(viewport.current);
        if (!view || !row || !shown) return undefined;
        const top = view.top - (now.current.settle?.() ?? 0);
        const rect = {
          left: view.left + row.left,
          right: view.left + row.right,
          top: top + row.top,
          bottom: top + row.bottom,
        };
        // A row the list cuts would come out whole over the header.
        return rect.top >= shown.top - 1 && rect.bottom <= shown.bottom + 1 ? rect : undefined;
      };
      const rows = lines.flatMap((line) =>
        (drawn.current.get(line)?.rows ?? []).flatMap(({ text }, at): TitleRow[] =>
          text === "" ? [] : [{ line, text, at: () => place(line, at) }],
        ),
      );
      const drawings = (): Record<string, FlightDrawing> =>
        Object.fromEntries(
          rows.map(({ line, text }, at) => [
            rowPart(at),
            { text, weight: 500, colour: now.current.colourOf?.(line) },
          ]),
        );
      const draws = drawings();
      const box = (): OverlayRect | undefined => {
        const rects = rows.flatMap((row) => row.at() ?? []);
        if (rects.length === 0) return undefined;
        return {
          left: Math.min(...rects.map(({ left }) => left)) - CELL,
          right: Math.max(...rects.map(({ right }) => right)) + CELL,
          top: Math.min(...rects.map(({ top }) => top)) - CELL,
          bottom: Math.max(...rects.map(({ bottom }) => bottom)) + CELL,
        };
      };
      const parts: Record<string, FlightPart> = {
        [BOX]: {
          draw: { node: () => <OpeningCard /> },
          from: { at: box, radius: CELL },
          window: [0.04, 0.86],
        },
      };
      rows.forEach(({ text, at: spot }, at) => {
        // A copy lines up at its left edge, where a right-to-left row has its end.
        if (readsRightToLeft(text)) return;
        parts[rowPart(at)] = {
          draw: draws[rowPart(at)]!,
          from: { at: spot, size: sizeNow() },
          window: [0, 0.8],
          lift: CELL,
        };
      });
      endFlight(FLIGHT);
      taken = { lyrics, lines };
      startFlight(FLIGHT, { ms: MOTION_MS.verseToNote, parts });
      const referents = geniusLineReferents(notes.lines[held]!);
      openOverlay({
        label: annotationLabel(referents),
        ...(flights.get().has(FLIGHT) ? { flight: FLIGHT } : {}),
        render: (close) => (
          <VerseNote rows={rows} referents={referents} drawings={drawings} close={close} />
        ),
      });
    },
    [lyrics, viewport],
  );
  const key = useSyncExternalStore(flights.subscribe, () => linesAway(lyrics));
  const away = useMemo(() => (key === "" ? NONE : new Set(key.split(",").map(Number))), [key]);
  return { source, hold, away };
}

/** The card's own shape on its way, which gives over to its glass before it lands. */
function OpeningCard() {
  const progress = useFlightProgress(FLIGHT, 1);
  const shown = useAnimatedStyle(() => ({
    opacity: stretch(progress.get(), 0.04, 0.3) * (1 - stretch(progress.get(), 0.6, 0.86)),
  }));
  return <Animated.View className="bg-surface" style={[StyleSheet.absoluteFill, shown]} />;
}

function VerseNote({
  rows,
  referents,
  drawings,
  close,
}: {
  rows: readonly TitleRow[];
  referents: readonly GeniusReferent[];
  /** The rows as the lyrics draw them by now: the song has moved on. */
  drawings: () => Record<string, FlightDrawing>;
  close: () => void;
}) {
  const id = use(OverlayId);
  const placeOf = use(OverlayPlace);
  const foreground = useThemeColor("foreground");
  const card = useRef<ComponentRef<typeof View>>(null);
  const latest = useRef(drawings);
  useEffect(() => {
    if (id !== undefined)
      return whenOverlayCloses(id, () => void returnFlight(FLIGHT, latest.current()));
    return undefined;
  }, [id]);
  // Scrolled out of the card by the time it closes, a row leaves from where it first was.
  const inCard = useCallback(
    (node: Measurable | null) => {
      const rect = placeOf?.(node);
      const bounds = measureRectNow(card.current);
      return rect && bounds && rect.top >= bounds.top && rect.bottom <= bounds.bottom
        ? rect
        : undefined;
    },
    [placeOf],
  );
  return (
    <>
      <FlightEnd
        flight={FLIGHT}
        part={BOX}
        radius={RADIUS.overlay}
        place={placeOf}
        stays
        style={StyleSheet.absoluteFill}
      >
        <View ref={card} collapsable={false} style={{ height: "100%" }} />
      </FlightEnd>
      <AnnotationCard
        referents={referents}
        close={close}
        title={
          rows.length === 0 ? undefined : (
            <View accessible accessibilityLabel={rows.map(({ text }) => text).join(" ")}>
              {rows.map(({ text }, at) => (
                <FlightEnd
                  key={at}
                  flight={FLIGHT}
                  part={rowPart(at)}
                  size={SUBHEADLINE_SIZE}
                  colour={foreground}
                  place={inCard}
                  stays
                  style={{ alignSelf: "flex-start" }}
                >
                  <Text verbatim variant="subheadline" weight={500}>
                    {text}
                  </Text>
                </FlightEnd>
              ))}
            </View>
          )
        }
      />
    </>
  );
}
