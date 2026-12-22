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
import type { AlbumRow, SongRow as LibrarySong } from "@wave/client";
import { artworkUri } from "@wave/client/artworkUri";
import { useEffect, useMemo } from "react";
import { View } from "react-native";

import { AlbumCardRow } from "@/catalog/cards/AlbumCard";
import { CELL, grid } from "@/catalog/grid";
import { Hairline } from "@/catalog/Hairline";
import { usePreviewBarRoom } from "@/chrome/previewBarRoom";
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
import { HeldScrollView } from "@/motion/HeldScrollLock";
import { type MenuOptions, openAlbumActions, openTrackActions } from "@/playback/ActionsMenu";
import { playSongs } from "@/playback/actions";
import { showError } from "@/overlay/alert";
import { SongPreview } from "@/songs/SongList";
import { librarySongEntry, type SongListEntry } from "@/songs/songListSources";

import { useHealthContext } from "./LibraryHealthPage";
import { SECTION_GAP, SettingsEditorScreen } from "./SettingsPage";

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
  // The Look preview bar floats at the bottom: the last row scrolls clear of it.
  const previewBarRoom = usePreviewBarRoom();
  return (
    <SettingsEditorScreen title={list === "left" ? h.left : h.problems[list]}>
      <HeldScrollView
        className="flex-1"
        contentContainerStyle={{
          paddingHorizontal: grid.margin,
          paddingBottom: SECTION_GAP + previewBarRoom,
        }}
      >
        {health === null ? null : list === "left" ? (
          <LeftList health={health} />
        ) : list === "cover" ? (
          <CoverList health={health} />
        ) : (
          <SongList health={health} problem={list} />
        )}
      </HeldScrollView>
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

/** No Cover: the albums whose songs have no cover, with how many each has. */
function CoverList({ health }: { health: LibraryHealth }) {
  const { strings } = useLocalisation();
  const h = strings.libraryHealth;
  const count = useHealthCount();
  const files = count.status === "ready" ? count.files : NO_FILES;
  const albums = useMemo(() => coverAlbums(health, files), [health, files]);
  const rows =
    count.status === "ready"
      ? rowsOf(
          albums.map((album) => album.albumId),
          count.rows.albums,
        )
      : null;
  const songsOf = new Map(albums.map((album) => [album.albumId, album.songs]));
  const ids = health.counts.cover.ids;
  const albumOf = useMemo(() => new Map(files.map((file) => [file.id, file.albumId])), [files]);
  return (
    <>
      <ListHead
        problem="cover"
        health={health}
        ids={ids}
        line={h.listLine.cover(ids.length, albums.length)}
      />
      {rows?.map((album: AlbumRow) => {
        // Long press: the album's menu, ending with Leave as Is for its songs without a cover.
        const menu = () =>
          openAlbumActions(album, {
            lastEntries: [
              {
                action: "leaveAsIs",
                label: h.leaveAsIs,
                onPress: () =>
                  leaveAsIs(
                    "cover",
                    ids.filter((id) => albumOf.get(id) === album.id),
                  ),
              },
            ],
          });
        return (
          <View key={album.id}>
            <Hairline />
            <AlbumCardRow
              title={album.title}
              artist={album.albumArtist}
              line={h.albumLine(album.albumArtist, songsOf.get(album.id) ?? 0)}
              artworkUri={artworkUri(album, "thumbnail")}
              // A tap opens the album, as an album row does everywhere else.
              onPress={() => openAlbum(album.id, album)}
              onLongPress={menu}
              onIntent={() => prefetchAlbum(album.id, album)}
            />
          </View>
        );
      })}
      <Hairline />
    </>
  );
}

/** No Genre, No Lyrics, No Year or Track: the songs, each with its usual menu. */
function SongList({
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
    <>
      <ListHead problem={problem} health={health} ids={ids} line={h.listLine.songs(ids.length)} />
      <SongPreview
        data={rows ?? NO_SONGS}
        keyExtractor={songKey}
        song={songEntry}
        context={context}
        onPlay={play}
        onMenu={menu}
      />
    </>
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
  return (
    <>
      <Text variant="body" tone="secondary" style={{ paddingBottom: CELL }}>
        {h.leftCount(left.length)}
      </Text>
      {left.map(({ id, problems }) => {
        const file = files.get(id);
        if (file === undefined) return null;
        return (
          <View key={id}>
            <Hairline />
            <View className="flex-row items-center py-2" style={{ minHeight: grid.row, gap: CELL }}>
              <View className="flex-1" accessible>
                <Text numberOfLines={1} variant="body" weight={500}>
                  {file.title}
                </Text>
                <Text numberOfLines={1} variant="body" tone="secondary">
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
      })}
      <Hairline />
    </>
  );
}
