import {
  ONLINE_PROBLEMS,
  coverAlbums,
  healthLeaveChoices,
  healthLeftSongs,
  healthRow,
  type HealthProblem,
  type LibraryHealth,
  type QueueContext,
} from "@wave/core";
import { LegendList } from "@legendapp/list/react-native";
import type { AlbumRow, SongRow as LibrarySong } from "@wave/client";
import { artworkUri } from "@wave/client/artworkUri";
import { memo, useEffect, useMemo } from "react";
import { StyleSheet, useWindowDimensions, View } from "react-native";

import { useLegendListRef } from "@/lib/legendListRef";
import { AlbumCardRow } from "@/catalog/cards/AlbumCard";
import { CELL, grid, twoLineRowHeight } from "@/catalog/grid";
import { Hairline } from "@/catalog/Hairline";
import { Text } from "@/components/Text";
import { TextButton } from "@/components/TextButton";
import { useScreenContent } from "@/lib/screenTiming";
import {
  ensureLibraryHealth,
  fixFromHealth,
  healthCountStore,
  leaveAsIs,
  undoLeaveAsIs,
  useHealthCount,
  type HealthFile,
} from "@/library/libraryHealth";
import { openAlbum, prefetchAlbum } from "@/library/routes";
import { currentLocalisation, useLocalisation } from "@/localisation/localisation";
import { heldListScroll } from "@/motion/HeldScrollLock";
import { type MenuOptions, openAlbumActions, openTrackActions } from "@/playback/ActionsMenu";
import { playSongs } from "@/playback/actions";
import { showError } from "@/overlay/alert";
import { SongList as SongRows } from "@/songs/SongList";
import { librarySongEntry, type SongListEntry } from "@/songs/songListSources";
import { useStagedRows } from "@/songs/stagedRows";

import { useListBottomRoom } from "./BottomAction";
import { useHealthContext } from "./LibraryHealthPage";
import { SettingsEditorScreen } from "./SettingsPage";

/**
 * One problem's list: No Cover lists albums (a cover is an album's; a tap opens it), the others
 * songs (a tap plays the list from it). A long press opens the usual menu, which ends with Leave
 * as Is. On top, Fix and the count. Left as Is lists the songs set aside, each with Undo. Every
 * row comes from the count in memory: nothing is read as a list opens (#1599).
 */
export function LibraryHealthList({
  list,
}: {
  list: Exclude<HealthProblem, "duplicates" | "videos"> | "left";
}) {
  const { strings } = useLocalisation();
  const h = strings.libraryHealth;
  const count = useHealthCount();
  useEffect(() => ensureLibraryHealth(), []);
  const health = count.status === "ready" ? count.health : null;
  useScreenContent(health !== null);
  return (
    <SettingsEditorScreen title={list === "left" ? h.left : h.problems[list]}>
      {health === null ? null : list === "cover" ? (
        <CoverList health={health} />
      ) : list === "left" ? (
        <LeftList health={health} />
      ) : (
        <HealthSongList health={health} problem={list} />
      )}
    </SettingsEditorScreen>
  );
}

/** The line under the title and Fix [n], while a lookup would still find something. */
function ListHead({
  problem,
  line,
  ids,
  health,
}: {
  problem: HealthProblem;
  line: string;
  ids: readonly number[];
  health: LibraryHealth;
}) {
  const { strings } = useLocalisation();
  const h = strings.libraryHealth;
  const { context } = useHealthContext(health);
  if (context === null) return null;
  const row = healthRow(problem, ids.length, context);
  const fixes =
    ONLINE_PROBLEMS.includes(problem) && (row.action === "fix" || row.action === "retry");
  return (
    <View style={{ paddingBottom: CELL }}>
      <Text variant="body" tone="secondary">
        {context.lookedUp.includes(problem) ? h.listLine.notFound(ids.length) : line}
      </Text>
      {fixes && (
        <View className="items-start">
          <TextButton
            label={h.fixCount(health.counts[problem].ids.length)}
            disabled={row.disabled}
            onPress={() => fixFromHealth([problem])}
          />
        </View>
      )}
    </View>
  );
}

/** The rows of [ids] the count read with it, in the count's order. */
const rowsOf = <R,>(ids: readonly number[], rows: ReadonlyMap<number, R>): R[] =>
  ids.flatMap((id) => {
    const row = rows.get(id);
    return row === undefined ? [] : [row];
  });

const NO_FILES: readonly HealthFile[] = [];

/** An album without a cover, with how many of its songs are counted. */
interface CoverRow {
  readonly album: AlbumRow;
  readonly songs: number;
}

/** A row of No Cover: its rule over the album's row (`CardRow`), one height for every album. */
const coverRowHeight = (fontScale: number): number =>
  twoLineRowHeight(fontScale) + StyleSheet.hairlineWidth;
const coverRowKey = ({ album }: CoverRow): string => String(album.id);
const renderCoverRow = ({ item }: { item: CoverRow }) => <CoverAlbumRow {...item} />;

/**
 * No Cover: the albums whose songs have no cover, with how many each has. A virtualized list: a
 * Library without embedded covers lists every album here, and drawing them all before the first
 * frame held it for seconds (#2625).
 */
function CoverList({ health }: { health: LibraryHealth }) {
  const { strings } = useLocalisation();
  const h = strings.libraryHealth;
  const count = useHealthCount();
  const files = count.status === "ready" ? count.files : NO_FILES;
  const albumRows = count.status === "ready" ? count.rows.albums : null;
  const albums = useMemo(() => coverAlbums(health, files), [health, files]);
  const rows = useMemo(
    () =>
      albums.flatMap(({ albumId, songs }): CoverRow[] => {
        const album = albumRows?.get(albumId);
        return album === undefined ? [] : [{ album, songs }];
      }),
    [albums, albumRows],
  );
  const { height, fontScale } = useWindowDimensions();
  const rowHeight = coverRowHeight(fontScale);
  const shown = useStagedRows(rows, true, height, fontScale);
  const bottomRoom = useListBottomRoom();
  const ids = health.counts.cover.ids;
  const list = useLegendListRef();
  return (
    <LegendList
      ref={list}
      className="flex-1"
      renderScrollComponent={heldListScroll}
      data={shown}
      keyExtractor={coverRowKey}
      renderItem={renderCoverRow}
      estimatedItemSize={rowHeight}
      getFixedItemSize={() => rowHeight}
      recycleItems
      contentContainerStyle={{ paddingHorizontal: grid.margin, paddingBottom: bottomRoom }}
      ListHeaderComponent={
        <ListHead
          problem="cover"
          health={health}
          ids={ids}
          line={h.listLine.cover(ids.length, albums.length)}
        />
      }
      ListFooterComponent={shown === rows ? <Hairline /> : null}
    />
  );
}

/** One album without a cover: a tap opens it, as an album row does everywhere else. */
const CoverAlbumRow = memo(function CoverAlbumRow({ album, songs }: CoverRow) {
  const { strings } = useLocalisation();
  return (
    <View>
      <Hairline />
      <AlbumCardRow
        title={album.title}
        artist={album.albumArtist}
        line={strings.libraryHealth.albumLine(album.albumArtist, songs)}
        artworkUri={artworkUri(album, "thumbnail")}
        onPress={() => openAlbum(album.id, album)}
        onLongPress={() => openHealthAlbumMenu(album)}
        onIntent={() => prefetchAlbum(album.id, album)}
      />
    </View>
  );
});

/**
 * An album's long-press menu in No Cover: its usual entries, ending with Leave as Is for its songs
 * without a cover. From the count in memory.
 */
const openHealthAlbumMenu = (album: AlbumRow): void =>
  openAlbumActions(album, {
    lastEntries: [
      {
        action: "leaveAsIs",
        label: currentLocalisation().strings.libraryHealth.leaveAsIs,
        onPress: () => {
          const state = healthCountStore.get();
          if (state.status !== "ready") return;
          const albumOf = new Map(state.files.map((file) => [file.id, file.albumId]));
          leaveAsIs(
            "cover",
            state.health.counts.cover.ids.filter((id) => albumOf.get(id) === album.id),
          );
        },
      },
    ],
  });

/** No Genre, No Lyrics, No Year or Track: the songs, each with its usual menu. */
function HealthSongList({
  health,
  problem,
}: {
  health: LibraryHealth;
  problem: "genre" | "lyrics" | "place";
}) {
  const { strings } = useLocalisation();
  const h = strings.libraryHealth;
  const ids = health.counts[problem].ids;
  const count = useHealthCount();
  const rows = useMemo(
    () => (count.status === "ready" ? rowsOf(ids, count.rows.songs) : null),
    [count, ids],
  );
  const context = useMemo((): QueueContext => ({ kind: HEALTH_CONTEXT, id: problem }), [problem]);
  const bottomRoom = useListBottomRoom();
  // A tap plays the list from the song, as any song list does.
  const play = (song: LibrarySong) => {
    const songs = rows ?? NO_SONGS;
    playSongs(songs, Math.max(0, songs.indexOf(song)), context).catch((error: unknown) =>
      showError(strings.playbackText.couldntPlayTheSong, error),
    );
  };
  const menu = (song: LibrarySong, options?: MenuOptions) =>
    openHealthSongMenu(problem, song, options);
  return (
    <SongRows
      className="flex-1"
      data={rows ?? NO_SONGS}
      keyExtractor={songKey}
      song={songEntry}
      context={context}
      onPlay={play}
      onMenu={menu}
      stagedRows
      ListHeaderComponent={
        <ListHead problem={problem} health={health} ids={ids} line={h.listLine.songs(ids.length)} />
      }
      contentContainerStyle={{ paddingHorizontal: grid.margin, paddingBottom: bottomRoom }}
    />
  );
}

/**
 * A song's long-press menu in [problem]'s list: its usual entries, ending with Leave as Is, and
 * Leave Album as Is when another song of its album has the same problem. From the count in
 * memory.
 */
export const openHealthSongMenu = (
  problem: "genre" | "lyrics" | "place",
  song: LibrarySong,
  options?: MenuOptions,
): void => {
  const state = healthCountStore.get();
  if (state.status !== "ready") return;
  const h = currentLocalisation().strings.libraryHealth;
  const choices = healthLeaveChoices(state.health, state.files, problem, song.id);
  const album = choices.album;
  openTrackActions(song, {
    ...options,
    lastEntries: [
      { action: "leaveAsIs", label: h.leaveAsIs, onPress: () => leaveAsIs(problem, choices.song) },
      ...(album === null
        ? []
        : [
            {
              action: "leaveAsIs" as const,
              label: h.leaveAlbumAsIs,
              detail: h.leftCount(album.length),
              onPress: () => leaveAsIs(problem, album),
            },
          ]),
    ],
  });
};

const NO_SONGS: readonly LibrarySong[] = [];
/** What a list's songs play from: Library Health's list of that problem. */
const HEALTH_CONTEXT = "libraryHealth";
const songKey = (song: LibrarySong): string => String(song.id);
const songEntry = (song: LibrarySong): SongListEntry =>
  librarySongEntry(song, { leading: { kind: "cover" } });

/** One row of Left as Is: its song, the problems it was left for, and Undo. */
interface LeftRow {
  readonly id: number;
  readonly problems: ReturnType<typeof healthLeftSongs>[number]["problems"];
  readonly file: HealthFile;
}

const leftRowKey = ({ id }: LeftRow): string => String(id);
const renderLeftRow = ({ item }: { item: LeftRow }) => <LeftSongRow {...item} />;

const LeftSongRow = memo(function LeftSongRow({ id, problems, file }: LeftRow) {
  const { strings } = useLocalisation();
  const h = strings.libraryHealth;
  return (
    <View>
      <Hairline />
      <View className="flex-row items-center py-2" style={{ minHeight: grid.row, gap: CELL }}>
        <View className="flex-1" accessible>
          <Text numberOfLines={1} variant="subheadline" weight={500}>
            {file.title}
          </Text>
          <Text numberOfLines={1} variant="footnote" tone="secondary">
            {h.leftLine(problems, file.artist)}
          </Text>
        </View>
        <TextButton
          label={h.undo}
          accessibilityLabel={h.undoFor(file.title)}
          onPress={() => undoLeaveAsIs(id)}
        />
      </View>
    </View>
  );
});

/** Left as Is: the songs set aside, the problems each was left for first, and Undo. */
function LeftList({ health }: { health: LibraryHealth }) {
  const { strings } = useLocalisation();
  const h = strings.libraryHealth;
  const count = useHealthCount();
  const left = useMemo(() => healthLeftSongs(health), [health]);
  const all = count.status === "ready" ? count.files : NO_FILES;
  const files = useMemo(
    () => new Map(all.map((file): [number, HealthFile] => [file.id, file])),
    [all],
  );
  const rows = useMemo(
    () =>
      left.flatMap(({ id, problems }): LeftRow[] => {
        const file = files.get(id);
        return file === undefined ? [] : [{ id, problems, file }];
      }),
    [left, files],
  );
  const { height, fontScale } = useWindowDimensions();
  const shown = useStagedRows(rows, true, height, fontScale);
  const bottomRoom = useListBottomRoom();
  const list = useLegendListRef();
  return (
    <LegendList
      ref={list}
      className="flex-1"
      renderScrollComponent={heldListScroll}
      data={shown}
      keyExtractor={leftRowKey}
      renderItem={renderLeftRow}
      estimatedItemSize={twoLineRowHeight(fontScale)}
      contentContainerStyle={{ paddingHorizontal: grid.margin, paddingBottom: bottomRoom }}
      ListHeaderComponent={
        <Text variant="body" tone="secondary" style={{ paddingBottom: CELL }}>
          {h.leftCount(left.length)}
        </Text>
      }
      ListFooterComponent={<Hairline />}
    />
  );
}
