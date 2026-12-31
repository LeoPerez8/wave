import { MOTION_MS, RADIUS, readsRightToLeft, type OverlayRect } from "@wave/core";
import { subscribeAll } from "@wave/client/externalStore";
import {
  createRef,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ComponentRef,
  type ReactNode,
  type RefObject,
} from "react";
import { Dimensions, View } from "react-native";

import { Artwork } from "@/catalog/Artwork";
import { CELL, grid } from "@/catalog/grid";
import { BODY_SIZE, FOOTNOTE_SIZE, SUBHEADLINE_SIZE } from "@/components/textVariants";
import {
  canCarry,
  endFlight,
  flightNow,
  flights,
  startFlight,
  type FlightDrawing,
  type FlightPart,
  type FlightPlace,
} from "@/motion/flight";
import { measureRectNow } from "@/motion/measureRect";
import { playbackState, type PlaybackState } from "@/playback/Player";
import { queueState } from "@/playback/Queue";
import type { SongRowPresentation } from "@/songs/songListModel";
import { useThemeColor } from "@/theme/useThemeColor";

import { LINE_MARK, rowCoverRect, rowLineRects } from "./queueRowParts";
import { queueTurn } from "./queueTurn";
import { queueRowPlace, type QueuePlaces } from "./requestLanding";

const FLIGHT = "queue:next";
/** What the song before it leaves of itself, going up from the header. */
const LEAVING = "before:";

type HeaderPart = "cover" | "title" | "artist";
const PARTS: readonly HeaderPart[] = ["cover", "title", "artist"];

const ends: Record<HeaderPart, RefObject<ComponentRef<typeof View> | null>> = {
  cover: createRef(),
  title: createRef(),
  artist: createRef(),
};
/** The Queue header's text column: the room a title has, however short the one showing is. */
export const headerLines = createRef<ComponentRef<typeof View>>();

/** The song rising took over from another still on its way, so the header has shown neither. */
let tookOver = false;

/** One of the Queue header's parts, away while the next song's rises into it. */
export function NextSongEnd({ part, children }: { part: HeaderPart; children: ReactNode }) {
  const away = useSyncExternalStore(flights.subscribe, () => {
    const flight = flights.get().get(FLIGHT);
    const copy = flight?.parts[part];
    // It stays until the copies of what it shows are drawn over it.
    const covered = flight?.stage === "flying" || (flight?.stage === "loading" && tookOver);
    return covered && copy !== undefined && canCarry(copy);
  });
  return (
    <View ref={ends[part]} collapsable={false} style={{ opacity: away ? 0 : 1 }}>
      {children}
    </View>
  );
}

/**
 * The song the header shows while [item] plays. Until the next song's copies leave it is the one
 * before: the copies start with that one, and a busy phone can send them late, over a header that
 * had already changed (#3358). It changes in the commit that shows them, or that gives them up.
 */
export function useHeaderSong<Item>(item: Item): Item {
  const loading = useSyncExternalStore(
    flights.subscribe,
    () => flights.get().get(FLIGHT)?.stage === "loading",
  );
  const [shown, setShown] = useState(() => ({ item }));
  if (loading) return shown.item;
  if (shown.item !== item) setShown({ item });
  return item;
}

const headerPlaces = (secondary: string): Record<HeaderPart, FlightPlace> | null => {
  const cover = measureRectNow(ends.cover.current);
  const title = measureRectNow(ends.title.current);
  const artist = measureRectNow(ends.artist.current);
  const lines = measureRectNow(headerLines.current);
  if (!cover || !title || !artist || !lines) return null;
  const line = (rect: OverlayRect): OverlayRect => ({ ...rect, right: lines.right });
  return {
    cover: { at: cover, radius: RADIUS.row },
    title: { at: line(title), size: BODY_SIZE },
    artist: { at: line(artist), size: BODY_SIZE, colour: secondary },
  };
};

/** Null for a line that reads from the right: a copy lines up at its left edge. */
const words = (text: string | null | undefined, look: object = {}): FlightDrawing | null =>
  !text || readsRightToLeft(text) ? null : { text, ...look };

const rowDrawings = (
  row: SongRowPresentation,
  secondary: string,
): Record<HeaderPart, FlightDrawing | null> => ({
  cover: row.artworkUri
    ? { image: row.artworkUri }
    : { node: () => <Artwork uri={undefined} size={grid.rowCover} radius={RADIUS.row} /> },
  title: words(row.title, { weight: 500 }),
  artist: words(row.secondLine, { colour: secondary }),
});

const itemDrawings = (
  item: PlaybackState["item"],
  secondary: string,
): Record<HeaderPart, FlightDrawing | null> => ({
  cover: item?.artworkUri ? { image: item.artworkUri } : null,
  title: words(item?.title, { weight: 500 }),
  artist: words(item?.artist, { colour: secondary }),
});

const rise = (
  row: SongRowPresentation | null,
  before: PlaybackState["item"],
  places: QueuePlaces,
  secondary: string,
): void => {
  const known = flights.get().get(FLIGHT);
  const to = headerPlaces(secondary);
  const { top, inSight } = queueRowPlace(0, places);
  const parts: Record<string, FlightPart> = {};
  if (row !== null && to !== null && inSight) {
    const shown = itemDrawings(before, secondary);
    for (const name of PARTS) {
      const midway = flightNow(FLIGHT, name);
      const from = midway ?? to[name];
      const draw = midway ? known!.parts[name]!.draw : shown[name];
      if (draw === null) continue;
      const { left, right, top: y, bottom } = from.at as OverlayRect;
      parts[LEAVING + name] = {
        draw,
        from,
        to: {
          ...from,
          at: { left, right, top: y - CELL * 3, bottom: bottom - CELL * 3 },
          opacity: 0,
        },
        window: [0, 0.4],
      };
    }
    const { fontScale } = Dimensions.get("window");
    const { left } = to.cover.at as OverlayRect;
    const cover = rowCoverRect(left, top, places.rowHeight);
    const lines = rowLineRects({
      left: cover.right + CELL * 1.5,
      right: (to.title.at as OverlayRect).right,
      top,
      rowHeight: places.rowHeight,
      fontScale,
    });
    const mark = row.downloadedMark === "secondLine" ? LINE_MARK : 0;
    const from: Record<HeaderPart, FlightPlace> = {
      cover: { at: cover, radius: RADIUS.row },
      title: { at: lines.title, size: SUBHEADLINE_SIZE },
      artist: {
        at: { ...lines.artist, left: lines.artist.left + mark },
        size: FOOTNOTE_SIZE,
        colour: secondary,
      },
    };
    const draws = rowDrawings(row, secondary);
    for (const name of PARTS) {
      const draw = draws[name];
      if (draw !== null)
        parts[name] = { draw, from: from[name], to: to[name], window: [0.02, 0.8], lift: CELL / 2 };
    }
  }
  tookOver = known?.stage === "flying";
  endFlight(FLIGHT);
  if (Object.keys(parts).length > 0)
    startFlight(FLIGHT, { ms: MOTION_MS.nextSong, parts, onEnd: () => endFlight(FLIGHT) });
};

/**
 * Raises the first row of Up Next into the Queue's header as its song starts, when that row is in
 * sight ([places]). [songRow] is a song as its row shows it.
 */
export function useNextSong({
  active,
  settled,
  places,
  songRow,
}: {
  /** The Queue is in sight and still: nothing dragged. */
  active: boolean;
  /** The pages are at rest: turning, the header is on its way between them and just changes. */
  settled: () => boolean;
  places: () => QueuePlaces;
  songRow: (key: string) => SongRowPresentation | null;
}): void {
  const secondary = useThemeColor("secondary");
  const drawn = useRef({ places, settled, songRow, secondary });
  useLayoutEffect(() => {
    drawn.current = { places, settled, songRow, secondary };
  });
  useLayoutEffect(() => {
    if (!active) return;
    let queue = queueState.get();
    let { item } = playbackState.get();
    let turn = queueTurn(null, queue, item?.id ?? null).now;
    // The stores say it before React draws it, so the list is still where the row was seen.
    const stop = subscribeAll(
      queueState,
      playbackState,
    )(() => {
      const before = item;
      ({ item } = playbackState.get());
      if (queue === queueState.get() && item?.id === before?.id) return;
      queue = queueState.get();
      const { key } = turn;
      const { now, rises } = queueTurn(turn, queue, item?.id ?? null);
      turn = now;
      if (now.key === key) return;
      const { current } = drawn;
      if (rises && current.settled())
        rise(current.songRow(now.key!), before, current.places(), current.secondary);
      else endFlight(FLIGHT);
    });
    return () => {
      stop();
      endFlight(FLIGHT);
    };
  }, [active]);
}
