import { artworkUri } from "@wave/client/artworkUri";
import { makeExternalStore } from "@wave/client/externalStore";
import { MOTION_MS, RADIUS, type OverlayRect } from "@wave/core";
import {
  use,
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
  type ComponentRef,
} from "react";
import { View } from "react-native";

import { Artwork } from "@/catalog/Artwork";
import { CELL } from "@/catalog/grid";
import {
  canCarry,
  endFlight,
  fadeFlight,
  flightNow,
  flights,
  landFlight,
  startFlight,
  type FlightPart,
  type FlightPlace,
} from "@/motion/flight";
import { FlightEnd, useFlightAway } from "@/motion/FlightLayer";
import { measureRectNow, type Measurable } from "@/motion/measureRect";
import { ToastPlace } from "@/overlay/toastPlace";
import { showUndoToast } from "@/overlay/undoToast";
import { queueTracks } from "@/playback/queueTracks";

import { rowCoverRect } from "./queueRowParts";
import { queueRowPlace, type QueuePlaces } from "./requestLanding";

/** To the toast, and back to the row. */
const OUT = "removed:";
const BACK = "restored:";
/** More covers than this are a stack nobody can tell apart. */
const STACK = 3;
const SIZE = CELL * 4;
/** What each cover under the first shows of itself. */
const STEP = CELL * 1.5;

interface Cover {
  readonly key: string;
  readonly uri: string | undefined;
  /** Its place in the queue, while its row is in sight. */
  readonly from: OverlayRect | undefined;
}

interface Removal {
  readonly id: number;
  readonly keys: readonly string[];
  readonly covers: readonly Cover[];
}

let ids = 0;
/** The covers of the toasts on screen, by removal and entry. */
const waiting = new Map<string, Measurable>();
/** Where a row's cover is in the Queue; null while the Queue isn't in sight. */
let coverInSight: ((key: string) => OverlayRect | undefined) | null = null;

/** The removal Undo has just taken back, until its toast is gone. */
const undone = makeExternalStore<
  (Removal & { readonly from: ReadonlyMap<string, OverlayRect> }) | null
>(null);

/**
 * The covers the toast may show of [entries], about to leave the queue: read before it changes.
 * Each one measures the list, so a long selection reads no more than the stack holds, and one
 * for the playing song, which stays.
 */
export const coversOf = (
  entries: readonly { readonly key: string; readonly trackId: string }[],
): ReadonlyMap<string, Cover> =>
  new Map(
    entries.slice(0, STACK + 1).map(({ key, trackId }) => {
      const track = queueTracks.get().get(trackId);
      return [key, { key, uri: artworkUri(track, "thumbnail"), from: coverInSight?.(key) }];
    }),
  );

const drawing = ({ uri }: Cover): FlightPart["draw"] =>
  uri === undefined
    ? { node: () => <Artwork uri={undefined} size={SIZE} radius={RADIUS.row} /> }
    : { image: uri };

/** The first cover on top: copies are drawn in order, the last over the others. */
const stacked = (
  covers: readonly Cover[],
  part: (cover: Cover) => FlightPart | undefined,
): Record<string, FlightPart> =>
  Object.fromEntries(
    [...covers].reverse().flatMap((cover) => {
      const made = part(cover);
      return made === undefined ? [] : [[cover.key, made]];
    }),
  );

/**
 * Says [text], that the songs with [keys] left the queue, on a toast where up to three of their
 * [covers] wait beside Undo, which runs [undo].
 */
export const showRemoved = (
  text: string,
  keys: readonly string[],
  covers: ReadonlyMap<string, Cover>,
  undo: () => void,
): void => {
  const id = ++ids;
  const removal: Removal = {
    id,
    keys,
    covers: keys.slice(0, STACK).flatMap((key) => covers.get(key) ?? []),
  };
  const parts = stacked(
    removal.covers,
    (cover) => cover.from && { draw: drawing(cover), from: { at: cover.from, radius: RADIUS.row } },
  );
  if (Object.keys(parts).length > 0) startFlight(OUT + id, { ms: MOTION_MS.coverToToast, parts });
  void showUndoToast(
    text,
    () => {
      if (coverInSight !== null) {
        const places = removal.covers.flatMap(({ key }) => {
          const place = measureRectNow(waiting.get(`${id}:${key}`));
          return place === undefined ? [] : [[key, place] as const];
        });
        undone.set({ ...removal, from: new Map(places) });
      }
      undo();
    },
    <RemovedCovers removal={removal} />,
  ).then(() => {
    fadeFlight(OUT + id);
    if (undone.get()?.id === id) undone.set(null);
  });
};

function RemovedCovers({ removal: { id, covers } }: { removal: Removal }) {
  return (
    <View
      style={{
        width: SIZE + STEP * (covers.length - 1),
        height: SIZE,
        // Taller than the line beside it, and the pill keeps its height.
        marginVertical: -CELL / 2,
      }}
    >
      {covers
        .map((cover, at) => <WaitingCover key={cover.key} id={id} cover={cover} left={STEP * at} />)
        .reverse()}
    </View>
  );
}

function WaitingCover({ id, cover, left }: { id: number; cover: Cover; left: number }) {
  const place = use(ToastPlace);
  const gone = useFlightAway(BACK + id, cover.key, "from");
  const name = `${id}:${cover.key}`;
  const view = useCallback(
    (node: ComponentRef<typeof View> | null) => {
      if (node === null) waiting.delete(name);
      else waiting.set(name, node);
    },
    [name],
  );
  return (
    <View
      ref={view}
      collapsable={false}
      style={{ position: "absolute", left, top: 0, opacity: gone ? 0 : 1 }}
    >
      <FlightEnd flight={OUT + id} part={cover.key} radius={RADIUS.row} place={place} stays>
        <Artwork uri={cover.uri} size={SIZE} radius={RADIUS.row} />
      </FlightEnd>
    </View>
  );
}

/** The covers on their way back to their rows. */
const returning = (): string[] =>
  [...flights.get()].flatMap(([flight, { stage, parts }]) =>
    flight.startsWith(BACK) && (stage === "loading" || stage === "flying")
      ? Object.entries(parts).flatMap(([key, part]) => (canCarry(part) ? key : []))
      : [],
  );

const endReturns = (): void => {
  for (const flight of flights.get().keys()) if (flight.startsWith(BACK)) endFlight(flight);
};

const NOBODY: ReadonlySet<string> = new Set();

/**
 * The Queue's side of a removed cover's trip: where each row's is, and the way back once Undo has
 * put the rows in the queue again. [away] are the rows whose cover isn't back yet, [restored] those
 * coming in now, and [end] shows them all, as when the list scrolls from under them.
 */
export function useRemovedCovers({
  entries,
  active,
  places,
  left,
}: {
  entries: readonly { readonly key: string }[];
  /** The Queue is in sight and still: nothing dragged. */
  active: boolean;
  places: () => QueuePlaces;
  /** Where the rows' covers start, in the window. */
  left: () => number | undefined;
}): {
  readonly away: ReadonlySet<string>;
  readonly restored: ReadonlySet<string>;
  readonly end: () => void;
} {
  const flying = useSyncExternalStore(flights.subscribe, () => returning().join());
  const away = useMemo(() => (flying === "" ? NOBODY : new Set(flying.split(","))), [flying]);
  const back = useSyncExternalStore(undone.subscribe, undone.get);
  const restored = useMemo(() => (back === null ? NOBODY : new Set(back.keys)), [back]);
  const measured = useRef({ entries, places, left });
  useLayoutEffect(() => {
    measured.current = { entries, places, left };
  });

  const brought = useRef(0);
  /** A row's cover, or the edge its row is past, where a copy fades. */
  const coverAt = useCallback((key: string): (FlightPlace & { at: OverlayRect }) | undefined => {
    const now = measured.current;
    const index = now.entries.findIndex((entry) => entry.key === key);
    const x = now.left();
    if (index < 0 || x === undefined) return undefined;
    const list = now.places();
    const { top, inSight } = queueRowPlace(index, list);
    const row = inSight
      ? top
      : top < list.top + list.bar
        ? list.top + list.bar - list.rowHeight
        : list.bottom;
    return {
      at: rowCoverRect(x, row, list.rowHeight),
      radius: RADIUS.row,
      opacity: inSight ? 1 : 0,
    };
  }, []);

  useLayoutEffect(() => {
    if (!active) return;
    const inSight = (key: string) => {
      const cover = coverAt(key);
      return cover?.opacity === 1 ? cover.at : undefined;
    };
    coverInSight = inSight;
    return () => {
      if (coverInSight === inSight) coverInSight = null;
      undone.set(null);
      endReturns();
    };
  }, [active, coverAt]);

  useLayoutEffect(() => {
    // Another change moved the rows meanwhile.
    for (const [flight, { parts }] of flights.get())
      if (flight.startsWith(BACK))
        for (const key of Object.keys(parts)) {
          const to = coverAt(key);
          if (to === undefined) endFlight(flight);
          else landFlight(flight, key, to);
        }
    if (back === null || back.id === brought.current) return;
    if (!entries.some(({ key }) => restored.has(key))) return;
    brought.current = back.id;
    const out = OUT + back.id;
    const parts = stacked(back.covers, (cover) => {
      const waited = back.from.get(cover.key);
      // One still on its way to the toast turns round where it is.
      const from = flightNow(out, cover.key) ?? (waited && { at: waited, radius: RADIUS.row });
      const to = coverAt(cover.key);
      return from && to && { draw: drawing(cover), from, to };
    });
    endFlight(out);
    if (active && Object.keys(parts).length > 0)
      startFlight(BACK + back.id, {
        ms: MOTION_MS.coverToToast,
        parts,
        onEnd: () => endFlight(BACK + back.id),
      });
  }, [entries, back, restored, active, coverAt]);

  return { away, restored, end: endReturns };
}
