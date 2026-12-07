import { type LegendListRef } from "@legendapp/list/react-native";
import { useScrollToTop } from "expo-router";
import {
  songSpineKeys,
  type Catalogue,
  type MixedSong,
  type QueueContext,
  type SongSort,
  type YtSong,
} from "@wave/core";
import { useCallback, useMemo, useRef, type ReactElement, type ReactNode } from "react";
import { Text, View } from "react-native";

import { usePositions } from "@/lib/usePositions";
import { CatalogLine } from "@/catalog/CatalogLine";
import { CELL, grid } from "@/catalog/grid";
import { PlayShuffle, type LastListAction, type LineToggle } from "@/catalog/PlayShuffle";
import { useChromeInset } from "@/chrome/chrome";
import { useRenderCount } from "@/perf/perf";
import { playSongs } from "@/playback/actions";
import { openTrackActions } from "@/playback/ActionsMenu";
import type { ActionItems } from "@/playback/actionTargets";
import { usePlayPage } from "@/playback/hooks";
import { runTrackSwipe } from "@/playback/rowSwipe";
import { useListSelection } from "@/selection/useListSelection";
import { SongList } from "@/songs/SongList";
import { librarySongEntry } from "@/songs/songListSources";

import { FindFrame, FindHead, librarySongText, useFindInLegendList } from "./FindInPlaylist";
import type { SongRow } from "@wave/client";
import { useSpine } from "./useSpine";

/** A list's song count on its opening line ("12 songs"), in [strings]' language. */
export const songCount = (count: number, strings: Catalogue): string =>
  strings.library.songCount(count);

/**
 * A list's opening: a catalog line (the count, a path…) over Play and Shuffle
 * (and the Library | Online toggle, if any), with the list's sort control (if
 * any) on the right.
 */
export function ListIntro({
  line,
  songs,
  mixed,
  context,
  sortControl,
  toggle,
  last,
}: {
  /** The catalog line over Play and Shuffle; none where the head shows its own count line. */
  line?: string;
  /**
   * In the order the list shows them: Play and Shuffle play them so.
   * Undefined while they load: a press then plays them once read.
   */
  songs: readonly SongRow[] | undefined;
  /**
   * A page that can be integrated (an artist's): its whole list, the Library's
   * songs and YouTube Music's in page order, played instead of [songs] (by
   * `playPage`, so streams only in an integrated view).
   */
  mixed?: readonly MixedSong<YtSong, SongRow>[] | undefined;
  context: QueueContext;
  sortControl?: ReactNode;
  /** The Library | Online toggle after Play and Shuffle (an artist's page, YT Music on). */
  toggle?: LineToggle | null;
  last?: LastListAction | null;
}) {
  const library = useMemo(
    () => songs?.map((track) => ({ source: "library" as const, track })),
    [songs],
  );
  const play = usePlayPage(mixed ?? library, context);
  return (
    <ListIntroLayout
      line={line}
      onPlay={() => play(false)}
      onShuffle={() => play(true)}
      sortControl={sortControl}
      toggle={toggle}
      last={last}
    />
  );
}

/**
 * What `ListIntro` draws: [line] over Play and Shuffle (and the Library |
 * Online toggle, if any), [sortControl] (if any) on the right.
 */
/**
 * Prototype for #1704: a detail page's count line under its title, the same on an album, an
 * artist, a playlist and a genre ("17 songs · 56 min"): footnote, secondary, tabular figures.
 */
export function CountLine({ children }: { children: string }) {
  return (
    <Text
      className="font-sans text-footnote text-secondary"
      style={{ fontVariant: ["tabular-nums"] }}
    >
      {children}
    </Text>
  );
}

export function ListIntroLayout({
  line,
  onPlay,
  onShuffle,
  sortControl,
  toggle,
  last,
}: {
  line?: string;
  onPlay: () => void;
  onShuffle: () => void;
  sortControl?: ReactNode;
  toggle?: LineToggle | null;
  last?: LastListAction | null;
}) {
  return (
    <View style={{ gap: CELL, paddingBottom: CELL }}>
      {line !== undefined && <CatalogLine>{line}</CatalogLine>}
      <View className="flex-row items-center justify-between">
        <PlayShuffle onPlay={onPlay} onShuffle={onShuffle} toggle={toggle} last={last} />
        {sortControl !== undefined && (
          // Its glyph sits on the right margin, like Back on the left.
          <View className="-mr-3">{sortControl}</View>
        )}
      </View>
    </View>
  );
}

const NO_KEYS: readonly string[] = [];

const keyExtractor = (song: SongRow): string => String(song.id);
const songId = (song: SongRow): number => song.id;

/** The actions in selection mode act on the checked songs. */
const tracksOf = (songs: readonly SongRow[]): ActionItems => ({
  kind: "track",
  items: songs.map((song) => ({ song })),
});

type Props = {
  songs: readonly SongRow[];
  /** What tapping a row plays: this whole list, from the row. */
  context: QueueContext;
  header?: ReactElement;
  /**
   * The sort the songs are in; the A–Z spine follows it (none for the date and
   * file-name sorts). Without it the list goes without a spine.
   */
  sort?: SongSort | undefined;
  /**
   * Find in Playlist (Favorites): its field waits above [header] until the
   * list is pulled down, and narrows the list as you type.
   */
  findable?: boolean;
  /**
   * The rows are song cards (Favorites, a genre's songs): a play disc on each
   * cover, and "Song · " before each artist.
   */
  songCards?: boolean;
};

/**
 * Tracks with thumbnails (Songs, a genre, an artist's songs),
 * virtualised for tens of thousands of rows. Tap plays the list from the row;
 * long-press opens the track's menu, whose Select starts selection mode: then
 * every row shows a check cell and taps check and uncheck.
 */
export function TrackList({
  songs,
  context,
  header,
  sort,
  findable = false,
  songCards = false,
}: Props) {
  useRenderCount("TrackList");
  const list = useRef<LegendListRef>(null);
  useScrollToTop(list);
  const bottomInset = useChromeInset();
  const listSelection = useListSelection({
    items: songs,
    keyOf: keyExtractor,
    target: tracksOf,
  });
  const sortKeys = useMemo(
    () => (sort === undefined ? NO_KEYS : (songSpineKeys(songs, sort) ?? NO_KEYS)),
    [sort, songs],
  );
  const spine = useSpine(sortKeys, list);
  const find = useFindInLegendList(list, songs, librarySongText, findable);
  const { found, shown } = find;

  const source = useCallback(
    (song: SongRow) =>
      librarySongEntry(song, {
        leading: { kind: songCards ? "playDisc" : "artwork" },
        kindLine: songCards,
      }),
    [songCards],
  );
  const positions = usePositions(songs, songId);

  return (
    <FindFrame find={find} inset={spine.paddingRight}>
      <SongList
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        ref={list}
        className="flex-1"
        data={shown}
        keyExtractor={keyExtractor}
        song={source}
        context={context}
        selection={listSelection}
        onPlay={(song) => playSongs(songs, positions.get(song.id), context)}
        onMenu={(song, options) => openTrackActions(song, options)}
        onSongSwipe={(song, shown) => runTrackSwipe({ kind: "track", items: [{ song }] }, shown)}
        spine={found === null ? spine : undefined}
        contentContainerStyle={{
          paddingLeft: grid.margin,
          paddingRight: spine.paddingRight,
          // Lets the last row scroll out from under the floating mini player (or selection bar).
          paddingBottom: bottomInset,
          minHeight: findable ? find.minHeight : undefined,
        }}
        initialScrollOffset={findable ? find.initialScrollOffset : undefined}
        ListHeaderComponent={findable ? <FindHead find={find} header={header} /> : header}
      />
    </FindFrame>
  );
}
