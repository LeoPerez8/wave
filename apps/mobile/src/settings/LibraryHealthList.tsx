import {
  ONLINE_PROBLEMS,
  coverAlbums,
  healthRow,
  type HealthProblem,
  type LibraryHealth,
  type QueueContext,
} from "@wave/core";
import type { AlbumRow, SongRow as LibrarySong } from "@wave/client";
import { artworkUri } from "@wave/client/artworkUri";
import { useEffect, useMemo, useState } from "react";
import { ScrollView, View } from "react-native";

import { AlbumCardRow } from "@/catalog/cards/AlbumCard";
import { CELL, grid } from "@/catalog/grid";
import { Hairline } from "@/catalog/Hairline";
import { Text } from "@/components/Text";
import { TextButton } from "@/components/TextButton";
import { useScreenContent } from "@/lib/screenTiming";
import { useFixSongsRun } from "@/library/findLyricsAndGenre";
import {
  ensureLibraryHealth,
  fixFromHealth,
  healthFiles,
  healthRun,
  leaveAsIs,
  leftAsIs,
  readHealthAlbums,
  undoLeaveAsIs,
  useHealthCount,
  useHealthOnline,
  useHealthView,
  type HealthFile,
} from "@/library/libraryHealth";
import { songsWithIds } from "@/library/sectionSongs";
import { useLocalisation } from "@/localisation/localisation";
import { type MenuOptions, openAlbumActions, openTrackActions } from "@/playback/ActionsMenu";
import { SongPreview } from "@/songs/SongList";
import { librarySongEntry, type SongListEntry } from "@/songs/songListSources";
import { useLyricsAndGenreLookupsEnabled } from "@/settings/lyricsAndGenre";

import { SECTION_GAP, SettingsEditorScreen } from "./SettingsPage";

/**
 * One problem's list: No Cover lists albums (a cover is an album's), the others songs, each
 * with its usual menu plus Leave as Is. On top, Fix and the count. Left as Is lists the songs
 * set aside, each with Undo.
 */
export function LibraryHealthList({
  list,
}: {
  list: Exclude<HealthProblem, "duplicates" | "videos"> | "left";
}) {
  const { strings } = useLocalisation();
  const h = strings.libraryHealth;
  const count = useHealthCount();
  useEffect(() => void ensureLibraryHealth(), []);
  const health = count.status === "ready" ? count.health : null;
  useScreenContent(health !== null);
  return (
    <SettingsEditorScreen title={list === "left" ? h.left : h.problems[list]}>
      <ScrollView
        className="flex-1"
        contentContainerStyle={{ paddingHorizontal: grid.margin, paddingBottom: SECTION_GAP }}
      >
        {health === null ? null : list === "left" ? (
          <LeftList health={health} />
        ) : list === "cover" ? (
          <CoverList health={health} />
        ) : (
          <SongList health={health} problem={list} />
        )}
      </ScrollView>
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
  const view = useHealthView();
  const online = useHealthOnline();
  const lookupsOn = useLyricsAndGenreLookupsEnabled();
  const run = useFixSongsRun();
  const row = healthRow(problem, ids.length, {
    online,
    lookupsOn,
    run: healthRun(view, health, run.status === "running"),
    lookedUp: view.lookedUp,
    stopped: view.stopped,
  });
  const fixes =
    ONLINE_PROBLEMS.includes(problem) && (row.action === "fix" || row.action === "retry");
  return (
    <View style={{ paddingBottom: CELL }}>
      <Text variant="body" tone="secondary">
        {view.lookedUp.includes(problem) ? h.listLine.notFound(ids.length) : line}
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

/** Reads the full rows of [ids] for the list, in the count's order. */
function useRows<R extends { readonly id: number }>(
  ids: readonly number[],
  read: (ids: readonly number[]) => Promise<readonly R[]>,
): readonly R[] | null {
  const [rows, setRows] = useState<readonly R[] | null>(null);
  const key = ids.join(",");
  useEffect(() => {
    let live = true;
    void read(ids).then((found) => {
      if (!live) return;
      const order = new Map(ids.map((id, index) => [id, index]));
      // oxlint-disable-next-line unicorn/no-array-sort -- sorts a fresh copy; Hermes lacks toSorted
      setRows([...found].sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0)));
    });
    return () => {
      live = false;
    };
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- the ids' contents, by key
  }, [key, read]);
  return rows === null ? null : rows.filter((row) => ids.includes(row.id));
}

const NO_FILES: readonly HealthFile[] = [];

/** No Cover: the albums whose songs have no cover, with how many each has. */
function CoverList({ health }: { health: LibraryHealth }) {
  const { strings } = useLocalisation();
  const h = strings.libraryHealth;
  const count = useHealthCount();
  const files = count.status === "ready" ? count.files : NO_FILES;
  const albums = useMemo(() => coverAlbums(health, files), [health, files]);
  const rows = useRows(
    albums.map((album) => album.albumId),
    readHealthAlbums,
  );
  const songsOf = new Map(albums.map((album) => [album.albumId, album.songs]));
  const ids = health.counts.cover.ids;
  return (
    <>
      <ListHead
        problem="cover"
        health={health}
        ids={ids}
        line={h.listLine.cover(ids.length, albums.length)}
      />
      {rows?.map((album: AlbumRow) => {
        const open = () =>
          openAlbumActions(album, {
            extraEntries: [
              {
                action: "leaveAsIs",
                label: h.leaveAsIs,
                onPress: () =>
                  leaveAsIs(
                    "cover",
                    healthFiles(ids)
                      .filter((file) => file.albumId === album.id)
                      .map((file) => file.id),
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
              onPress={open}
              onLongPress={open}
            />
          </View>
        );
      })}
      <Hairline />
    </>
  );
}

/** No Genre, No Lyrics, No Year or Track Number: the songs, each with its usual menu. */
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
  const rows = useRows(ids, songsWithIds);
  const files = useMemo(() => new Map(healthFiles(ids).map((file) => [file.id, file])), [ids]);
  const albumOf = (id: number) => files.get(id)?.albumId;
  const open = (song: LibrarySong, options?: MenuOptions) => {
    const album = albumOf(song.id);
    const sameAlbum = ids.filter((id) => album !== undefined && albumOf(id) === album);
    openTrackActions(song, {
      ...options,
      extraEntries: [
        { action: "leaveAsIs", label: h.leaveAsIs, onPress: () => leaveAsIs(problem, [song.id]) },
        ...(sameAlbum.length > 1
          ? [
              {
                action: "leaveAsIs" as const,
                label: h.leaveAlbumAsIs,
                detail: h.leftCount(sameAlbum.length),
                onPress: () => leaveAsIs(problem, sameAlbum),
              },
            ]
          : []),
      ],
    });
  };
  return (
    <>
      <ListHead problem={problem} health={health} ids={ids} line={h.listLine.songs(ids.length)} />
      <SongPreview
        data={rows ?? NO_SONGS}
        keyExtractor={songKey}
        song={songEntry}
        context={HEALTH_CONTEXT}
        // A song here is a fix to make, not one to hear: a tap opens what can be done with it.
        onPlay={(song) => open(song)}
        onMenu={open}
      />
    </>
  );
}

const NO_SONGS: readonly LibrarySong[] = [];
const HEALTH_CONTEXT: QueueContext = { kind: "search", id: null };
const songKey = (song: LibrarySong): string => String(song.id);
const songEntry = (song: LibrarySong): SongListEntry =>
  librarySongEntry(song, { leading: { kind: "cover" } });

/** Left as Is: the songs set aside, the problems each was left for, and Undo. */
function LeftList({ health }: { health: LibraryHealth }) {
  const { strings } = useLocalisation();
  const h = strings.libraryHealth;
  const left = useMemo(() => leftAsIs(health), [health]);
  const files = new Map(
    healthFiles([...left.keys()]).map((file): [number, HealthFile] => [file.id, file]),
  );
  return (
    <>
      <Text variant="body" tone="secondary" style={{ paddingBottom: CELL }}>
        {h.leftCount(left.size)}
      </Text>
      {[...left].map(([id, problems]) => {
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
                  {[...problems.map((problem) => h.problems[problem]), file.artist].join(" · ")}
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
