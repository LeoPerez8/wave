import { usePositions } from "@/lib/usePositions";
import { useLocalisation } from "@/localisation/localisation";
import type { PlayedAlbum, PlayedArtist } from "@wave/client/db/playedEntities";
import { PlayedAlbumCard, PlayedArtistCard } from "@/stats/PlayedEntityViews";
import { discoverTrackId, homeCardsShown, type QueueContext } from "@wave/core";
import { useCallback, useMemo } from "react";

import { COVER_ROW_TILE, CoverRow } from "@/catalog/CoverRow";
import { grid } from "@/catalog/grid";
import { useChromeInset } from "@/chrome/chrome";
import { runTrackSwipe } from "@/playback/rowSwipe";
import type { SongRow } from "@wave/client";
import type { MostPlayedRow } from "@wave/client/db/playHistory";
import { playPlaylist, playSongs } from "@/playback/actions";
import { openAlbumActions, openArtistActions, openTrackActions } from "@/playback/ActionsMenu";
import {
  mixedSongEntry,
  openMixedSongActions,
  runMixedSongSwipe,
  songSelection,
} from "@/songs/mixedSongs";
import { SongList, SongPreview } from "@/songs/SongList";
import { librarySongEntry, type SongListEntry } from "@/songs/songListSources";
import {
  albumItem,
  artistItem,
  onlineAlbumItem,
  trackItem,
  ytTrackItem,
  type MixedItem,
} from "@/playback/mixedItems";
import { type HomeSelection, useHomeTiles } from "@/selection/useHomeSelection";
import {
  AlbumSongCard,
  homeSongItem,
  homeSongKey,
  playedAlbumShape,
  usePlayedAlbumSongCounts,
} from "./AlbumSongCard";
import { openSelectOnlyMenu } from "@/overlay/selectOnlyMenu";
import { menuLongPress } from "@/motion/menuLongPress";

/**
 * A row of album cards that scrolls sideways, edge to edge. `detail` follows
 * an album's artist on its caption (its play count on Most played albums).
 * An album holding one song (a Library one, or a YT Music one once its count is read)
 * shows as that song (`AlbumSongCard`), in its place.
 */
export function AlbumShelf<A extends PlayedAlbum>({
  albums,
  detail,
  selection,
}: {
  albums: readonly A[];
  detail?: (album: A) => string;
  selection?: HomeSelection;
}) {
  const { strings } = useLocalisation();
  const activeSelection = selection?.enabled ? selection : undefined;
  const counts = usePlayedAlbumSongCounts(albums);
  const shown = homeCardsShown(albums, (album) => playedAlbumShape(album, counts), homeSongKey);
  const items = shown.map((entry) =>
    entry.kind === "song"
      ? homeSongItem(entry.song)
      : "online" in entry.card
        ? onlineAlbumItem(entry.card)
        : albumItem(entry.card),
  );
  useHomeTiles(activeSelection, items);
  return (
    <CoverRow recycled>
      {shown.map((entry, place) => {
        const album = entry.card;
        if (entry.kind === "song")
          return (
            <AlbumSongCard
              key={album.id}
              song={entry.song}
              detail={detail?.(album)}
              selection={activeSelection}
            />
          );
        return (
          <PlayedAlbumCard
            key={album.id}
            album={album}
            detail={detail?.(album)}
            size={COVER_ROW_TILE}
            selecting={activeSelection?.selecting ?? false}
            checked={
              activeSelection?.selecting ? activeSelection.isChecked(items[place]!) : undefined
            }
            onPress={
              activeSelection === undefined || !activeSelection.selecting
                ? undefined
                : () => activeSelection.toggle(items[place]!)
            }
            onLongPress={
              activeSelection === undefined || activeSelection.selecting
                ? undefined
                : menuLongPress(() => {
                    const item = items[place]!;
                    if ("online" in album)
                      openSelectOnlyMenu(album.title, strings.itemActions.labels.select, () =>
                        activeSelection.start(item),
                      );
                    else openAlbumActions(album, { onSelect: () => activeSelection.start(item) });
                  })
            }
          />
        );
      })}
    </CoverRow>
  );
}

/** A Home song row: a song card's row, "Song · <artist>" under its title, its cover without a play disc. */
const SONG_CARD = { leading: { kind: "cover" }, kindLine: true } as const;

const songKey = (song: SongRow): string => String(song.id);

/**
 * A short list of songs (Most Played, Favorites) as song rows: each a song
 * card's row, "Song · <artist>" under its title, its cover without a play disc.
 * Tapping one plays the list from it; long-press opens the track's menu.
 */
export function SongRows<A extends SongRow>({
  songs,
  context,
  plays,
  selection,
}: {
  songs: readonly A[];
  context: QueueContext;
  /** On a ranking by plays (Most Played), each song's counted plays, shown in place of its length. */
  plays?: (song: A) => number;
  selection?: HomeSelection;
}) {
  const places = usePositions(songs);
  useHomeTiles(
    selection?.enabled ? selection : undefined,
    songs.map((song) => trackItem(song)),
  );
  const source = useCallback(
    (song: A) => librarySongEntry(song, { ...SONG_CARD, countedPlays: plays?.(song) }),
    [plays],
  );
  return (
    <SongPreview
      data={songs}
      keyExtractor={songKey}
      song={source}
      context={context}
      onPlay={(song) => playSongs(songs, places.get(song), context)}
      onMenu={(song, options) => openTrackActions(song, options)}
      onSongSwipe={(song, shown) => runTrackSwipe({ kind: "track", items: [{ song }] }, shown)}
      selection={
        selection === undefined || !selection.enabled
          ? undefined
          : songSelection<A, MixedItem>(selection, (song) => trackItem(song))
      }
    />
  );
}

const mostPlayedItem = (row: MostPlayedRow): MixedItem =>
  row.source === "library" ? trackItem(row.track) : ytTrackItem(row.song);

const mostPlayedSongProps = (
  rows: readonly MostPlayedRow[],
  context: QueueContext,
  places: ReadonlyMap<MostPlayedRow, number>,
  song: (row: MostPlayedRow) => SongListEntry | null,
) => ({
  data: rows,
  keyExtractor: discoverTrackId,
  song,
  context,
  onPlay: (row: MostPlayedRow) => void playPlaylist(rows, places.get(row), context),
  onMenu: (row: MostPlayedRow, options: Parameters<typeof openMixedSongActions>[1]) =>
    openMixedSongActions(row, options),
  onSongSwipe: (row: MostPlayedRow, shown: Parameters<typeof runMixedSongSwipe>[1]) =>
    runMixedSongSwipe(row, shown),
});

/**
 * Most played as song rows, like `SongRows`, each with its counted plays in
 * place of its length: Library songs and streamed ones (a plain streamed
 * row, dimmed with its tap doing nothing while it can't play). Tapping one
 * plays the list from it.
 */
export function MostPlayedRows({
  rows,
  context,
  selection,
}: {
  rows: readonly MostPlayedRow[];
  context: QueueContext;
  selection?: HomeSelection;
}) {
  const { strings } = useLocalisation();
  const places = usePositions(rows);
  useHomeTiles(selection?.enabled ? selection : undefined, rows.map(mostPlayedItem));
  const entry = useCallback(
    (row: MostPlayedRow) =>
      mixedSongEntry(
        row,
        { ...SONG_CARD, trailingLabel: strings.stats.plays(row.playCount) },
        true,
      ),
    [strings],
  );
  const songProps = mostPlayedSongProps(rows, context, places, entry);
  return (
    <SongPreview
      {...songProps}
      // The shared Home selection passes Select through this menu too.
      selection={
        selection === undefined || !selection.enabled
          ? undefined
          : songSelection<MostPlayedRow, MixedItem>(selection, mostPlayedItem)
      }
    />
  );
}

/** The full Home ranking as virtualised rows, with the same play counts and actions as its shelf. */
export function MostPlayedPageRows({ rows }: { rows: readonly MostPlayedRow[] }) {
  const { strings } = useLocalisation();
  const bottomInset = useChromeInset();
  const places = usePositions(rows);
  const entry = useCallback(
    (row: MostPlayedRow) =>
      mixedSongEntry(
        row,
        { ...SONG_CARD, trailingLabel: strings.stats.plays(row.playCount) },
        true,
      ),
    [strings],
  );
  const context = { kind: "home", id: "most-played" } as const;
  const songProps = mostPlayedSongProps(rows, context, places, entry);
  return (
    <SongList
      {...songProps}
      contentContainerStyle={{ paddingHorizontal: grid.margin, paddingBottom: bottomInset }}
    />
  );
}

/**
 * A row of artist cards that scrolls sideways, edge to edge, like the album
 * shelves: each artist's circle as wide as an album cover, the name centred
 * under it. Tapping one opens it; long-press opens its menu, which offers
 * Select for a Library artist (a streamed-only artist has no menu).
 */
export function ArtistShelf<A extends PlayedArtist>({
  artists,
  selection,
}: {
  artists: readonly A[];
  selection?: HomeSelection;
}) {
  const activeSelection = selection?.enabled ? selection : undefined;
  // Kept across renders so the shared selection isn't handed new tiles on every one.
  const items = useMemo(
    () => artists.map((artist) => ("online" in artist ? undefined : artistItem(artist))),
    [artists],
  );
  const tiles = useMemo(
    () => items.filter((item): item is MixedItem => item !== undefined),
    [items],
  );
  useHomeTiles(activeSelection, tiles);
  const selecting = selection?.selecting ?? false;
  return (
    <CoverRow recycled>
      {artists.map((artist, index) => {
        const item = items[index];
        if (activeSelection === undefined || item === undefined || "online" in artist) {
          return (
            <PlayedArtistCard
              key={artist.id}
              artist={artist}
              size={COVER_ROW_TILE}
              selecting={selecting}
            />
          );
        }
        return (
          <PlayedArtistCard
            key={artist.id}
            artist={artist}
            size={COVER_ROW_TILE}
            selecting={selecting}
            checked={selecting ? activeSelection.isChecked(item) : undefined}
            onPress={selecting ? () => activeSelection.toggle(item) : undefined}
            onLongPress={menuLongPress(() =>
              openArtistActions(artist, { onSelect: () => activeSelection.start(item) }),
            )}
          />
        );
      })}
    </CoverRow>
  );
}
