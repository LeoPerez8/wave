import {
  isSongTrack,
  songRowShape,
  type AlbumCredit,
  type AlbumPageItem,
  type QueueContext,
} from "@wave/core";
import type { SongRow } from "@wave/client";
import { useFocusEffect } from "expo-router";
import {
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  type ComponentRef,
  type ReactNode,
} from "react";
import { useWindowDimensions, View } from "react-native";
import Animated, { useAnimatedStyle } from "react-native-reanimated";

import { chromeReach } from "@/chrome/chromeReach";
import { useOverlayHeaderHeight } from "@/components/ScreenHeader";
import { FOOTNOTE_SIZE, SUBHEADLINE_SIZE } from "@/components/textVariants";
import { flights, landFlight, settleFlight } from "@/motion/flight";
import { useFlightProgress } from "@/motion/FlightLayer";
import { measureRectNow } from "@/motion/measureRect";
import { usePageFlight } from "@/motion/pageFlight";
import type { NativeYtSong } from "@/native/waveYtMusic";
import { albumFlight, albumPageSubject } from "@/nowPlaying/albumFlight";
import { mixedSongEntry } from "@/songs/mixedSongs";
import { useThemeColor } from "@/theme/useThemeColor";

import { albumSongPlace } from "./albumLandingPlace";
import { CELL, discHeadHeight, grid, songRowHeight } from "./grid";

type Item = AlbumPageItem<NativeYtSong, SongRow>;

/** The gap between a row's number and its title (`SongRow`). */
const ROW_GAP = CELL * 1.5;
const LINE = 1.33;
/** When the song's copy is in its row (`albumDeparture.tsx`), and the rest of the row joins it. */
const SONG_LANDS = 0.74;

/** The YouTube Music song a downloaded track came from, as an album's rows know it. */
const videoOf = (track: SongRow): string | null =>
  "videoId" in track && typeof track.videoId === "string" ? track.videoId : null;

const plays = ({ entry: { song } }: Extract<Item, { type: "song" }>, trackId: string): boolean =>
  isSongTrack(
    trackId,
    song.source === "library"
      ? { libraryId: song.track.id, videoId: videoOf(song.track) }
      : { libraryId: null, videoId: song.song.videoId },
  );

/** The song's row, blank until its title is there. */
function LandingRow({ flight, children }: { flight: string; children: ReactNode }) {
  const progress = useFlightProgress(flight, 1, true);
  const style = useAnimatedStyle(() => ({
    opacity: Math.max(0, Math.min(1, (progress.get() - SONG_LANDS) / (1 - SONG_LANDS))),
  }));
  return <Animated.View style={style}>{children}</Animated.View>;
}

/**
 * The album page's side of the player's flight to it (#3333): the cover, title and artist land in
 * its head (`AlbumBackCover`, given [flight]), and the song in its row, or at the edge of the list
 * when that is out of sight. [head] goes round what the list draws over its rows.
 */
export function useAlbumLanding(
  items: readonly Item[],
  credit: AlbumCredit | undefined,
  context: QueueContext,
) {
  const flight = usePageFlight(
    albumPageSubject(context.kind, "id" in context ? String(context.id) : ""),
  );
  const { width, height, fontScale } = useWindowDimensions();
  const top = useOverlayHeaderHeight();
  const colour = useThemeColor("highlight");
  const view = useRef<ComponentRef<typeof View>>(null);
  const heights = useMemo(() => {
    const { key, trackId } = albumFlight.get();
    if (flight === "" || flight !== key || trackId === null) return [];
    const at = items.findIndex((item) => item.type === "song" && plays(item, trackId));
    return items.slice(0, at + 1).map((item, index) => {
      if (item.type === "disc") return discHeadHeight(index, fontScale);
      const { source, state } = mixedSongEntry(item.entry.song, { album: credit });
      return songRowHeight(songRowShape(source, state).oneLine, fontScale);
    });
  }, [flight, items, credit, fontScale]);
  const landing = items[heights.length - 1];
  const twoLines = useMemo(() => {
    if (landing?.type !== "song") return false;
    const { source, state } = mixedSongEntry(landing.entry.song, { album: credit });
    return !songRowShape(source, state).oneLine;
  }, [landing, credit]);
  const land = useCallback(() => {
    if (flight === "" || !flights.get().has(flight)) return;
    const over = measureRectNow(view.current);
    if (over === undefined) return;
    const { at, opacity } = albumSongPlace({
      start: over.bottom,
      heights,
      top,
      bottom: height - chromeReach.get(),
      left: grid.margin + grid.stateCell + ROW_GAP,
      right: width - grid.margin,
      line: SUBHEADLINE_SIZE * fontScale * LINE,
      raised: twoLines ? (FOOTNOTE_SIZE * fontScale * LINE) / 2 : 0,
    });
    landFlight(flight, "title", { at, opacity, size: SUBHEADLINE_SIZE, colour });
  }, [flight, heights, top, height, width, fontScale, twoLines, colour]);
  useLayoutEffect(land, [land]);

  // Its places move under a finger, and another page covers them: what still flies is there at once.
  const settle = useCallback(() => settleFlight(flight), [flight]);
  useFocusEffect(useCallback(() => settle, [settle]));
  const head = (children: ReactNode) => (
    <View ref={view} collapsable={false} onLayout={land}>
      {children}
    </View>
  );
  const row = useCallback(
    (item: Item, children: ReactNode) =>
      item === landing ? <LandingRow flight={flight}>{children}</LandingRow> : children,
    [landing, flight],
  );
  return { flight, head, row, settle };
}
