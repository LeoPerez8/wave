import { View } from "react-native";
import { usePositions } from "@/lib/usePositions";
import type { PlayedAlbum, PlayedArtist } from "@wave/client/db/playedEntities";
import {
  PlayedAlbumCard,
  PlayedArtistCard,
  PlayedAlbumRow,
  PlayedArtistRow,
  type PlayedRowSelection,
} from "@/stats/PlayedEntityViews";
import { discoverTrackId, homeCardsShown, type QueueContext } from "@wave/core";
import { useCallback, useMemo, type ReactNode } from "react";

import { COMPACT_SHELF, COVER_ROW_TILE, CoverRow } from "@/catalog/CoverRow";
import type { HomeFavoriteRow, MostPlayedRow } from "@wave/client/db/playHistory";
import { isSnapshotSong, playRankedSongs } from "@/playback/snapshotSongs";
import { openAlbumActions, openArtistActions } from "@/playback/ActionsMenu";
import {
  mixedSongEntry,
  openMixedSongActions,
  runMixedSongSwipe,
  songSelection,
} from "@/songs/mixedSongs";
import { SongPreview } from "@/songs/SongList";
import type { SongListEntry } from "@/songs/songListSources";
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
import { openOnlineAlbumActions } from "@/stats/onlineAlbumActions";
import { menuLongPress } from "@/motion/menuLongPress";

/**
 * A row of album cards that scrolls sideways, edge to edge. `detail` follows
 * an album's artist on its caption (its play count on Most played albums).
 * An album holding one song (a Library one, or a YT Music one once its count is read)
 * shows as that song (`AlbumSongCard`), in its place. `compact` draws the
 * Library's denser shelf (`COMPACT_SHELF`).
 */
export function AlbumShelf<A extends PlayedAlbum>(props: AlbumShelfProps<A>) {
  return <PlayedAlbums {...props} rows={false} />;
}

type AlbumShelfProps<A extends PlayedAlbum> = {
  albums: readonly A[];
  detail?: (album: A) => string;
  selection?: HomeSelection;
  compact?: boolean;
};

export function MostPlayedAlbumRows<A extends PlayedAlbum>(
  props: AlbumShelfProps<A> & { detail: (album: A) => string },
) {
  return <PlayedAlbums {...props} rows />;
}

function PlayedAlbums<A extends PlayedAlbum>({
  rows,
  albums,
  detail,
  selection,
  compact = false,
}: AlbumShelfProps<A> & { rows: boolean }) {
  const size = compact ? COMPACT_SHELF.tile : COVER_ROW_TILE;
  const captionTop = compact ? COMPACT_SHELF.captionTop : undefined;
  const activeSelection = selection?.enabled ? selection : undefined;
  const counts = usePlayedAlbumSongCounts(albums);
  const shown = useMemo(
    () => homeCardsShown(albums, (album) => playedAlbumShape(album, counts), homeSongKey),
    [albums, counts],
  );
  const items = useMemo(
    () =>
      shown.map((entry) =>
        entry.kind === "song"
          ? homeSongItem(entry.song)
          : "online" in entry.card
            ? onlineAlbumItem(entry.card)
            : albumItem(entry.card),
      ),
    [shown],
  );
  useHomeTiles(activeSelection, items);
  const entries = shown.map((entry, place) => {
    const album = entry.card;
    if (entry.kind === "song")
      return (
        <AlbumSongCard
          key={album.id}
          row={rows}
          song={entry.song}
          detail={detail?.(album)}
          size={size}
          captionTop={captionTop}
          selection={activeSelection}
        />
      );
    const item = items[place]!;
    const actions: PlayedRowSelection = {
      selecting: activeSelection?.selecting ?? false,
      checked: activeSelection?.selecting ? activeSelection.isChecked(item) : undefined,
      onPress: activeSelection?.selecting ? () => activeSelection.toggle(item) : undefined,
      onLongPress:
        activeSelection === undefined || activeSelection.selecting
          ? undefined
          : menuLongPress(() => {
              const onSelect = () => activeSelection.start(item);
              if ("online" in album) openOnlineAlbumActions(album, { onSelect });
              else openAlbumActions(album, { onSelect });
            }),
    };
    return rows ? (
      <PlayedAlbumRow
        key={album.id}
        album={album}
        detail={detail?.(album) ?? ""}
        selection={actions}
      />
    ) : (
      <PlayedAlbumCard
        key={album.id}
        album={album}
        detail={detail?.(album)}
        size={size}
        captionTop={captionTop}
        {...actions}
      />
    );
  });
  return rows ? (
    <View>{entries}</View>
  ) : (
    <CoverRow recycled {...(compact ? { tile: COMPACT_SHELF.tile, gap: COMPACT_SHELF.gap } : {})}>
      {entries}
    </CoverRow>
  );
}

/** A Home song row: a song card's row, the artist credit under its title, its cover without a play disc. */
const SONG_CARD = { leading: { kind: "cover" }, kindLine: true } as const;

const mixedRowItem = (row: HomeFavoriteRow): MixedItem =>
  row.source === "library" ? trackItem(row.track) : ytTrackItem(row.song);

/** A row as Home's selection checks it; a song known only from its plays never checks. */
const checkedRowItem = (row: HomeFavoriteRow): MixedItem | null =>
  isSnapshotSong(row) ? null : mixedRowItem(row);

const mixedRowProps = <R extends HomeFavoriteRow>(
  rows: readonly R[],
  context: QueueContext,
  places: ReadonlyMap<R, number>,
  song: (row: R) => SongListEntry | null,
) => ({
  data: rows,
  keyExtractor: discoverTrackId,
  song,
  context,
  onPlay: (row: R) => void playRankedSongs(rows, places.get(row), context),
  onMenu: (row: R, options: Parameters<typeof openMixedSongActions>[1]) =>
    openMixedSongActions(row, options),
  onSongSwipe: (row: R, shown: Parameters<typeof runMixedSongSwipe>[1]) =>
    runMixedSongSwipe(row, shown),
});

/**
 * Song rows of Library songs and streamed ones (a plain streamed row, dimmed
 * with its tap doing nothing while it can't play), like a Library list's: Most
 * played, each with its counted plays ([plays], compact: "5×") in place of its length, and
 * Favorites, with its favorites without a file. Tapping one plays the list
 * from it; a Most played song known only from its plays is searched for first
 * (`playRankedSongs`).
 */
export function MixedSongRows<R extends HomeFavoriteRow>({
  rows,
  context,
  plays,
  selection,
  immediate = false,
  limit,
}: {
  rows: readonly R[];
  immediate?: boolean;
  limit?: number;
  context: QueueContext;
  plays?: (row: R) => number;
  selection?: HomeSelection;
}) {
  const shown = useMemo(() => (limit === undefined ? rows : rows.slice(0, limit)), [rows, limit]);
  const places = usePositions(rows);
  const items = useMemo(() => shown.flatMap((row) => checkedRowItem(row) ?? []), [shown]);
  useHomeTiles(selection?.enabled ? selection : undefined, items);
  const entry = useCallback(
    (row: R) =>
      mixedSongEntry(
        row,
        plays === undefined ? SONG_CARD : { ...SONG_CARD, countedPlays: plays(row) },
        true,
      ),
    [plays],
  );
  const songProps = mixedRowProps(rows, context, places, entry);
  return (
    <SongPreview
      {...songProps}
      data={shown}
      immediate={immediate}
      animateChanges="later"
      // The shared Home selection passes Select through this menu too.
      selection={
        selection === undefined || !selection.enabled
          ? undefined
          : songSelection<R, MixedItem>(selection, checkedRowItem)
      }
    />
  );
}

export const countedPlays = (row: MostPlayedRow): number => row.playCount;

/** Most played as `MixedSongRows`, each with its counted plays in place of its length. */
export function MostPlayedRows({
  rows,
  context,
  selection,
}: {
  rows: readonly MostPlayedRow[];
  context: QueueContext;
  selection?: HomeSelection;
}) {
  return <MixedSongRows rows={rows} context={context} plays={countedPlays} selection={selection} />;
}

/**
 * A row of artist cards that scrolls sideways, edge to edge, like the album
 * shelves: each artist's circle as wide as an album cover, the name centred
 * under it. Tapping one opens it; long-press opens its menu, which offers
 * Select for a Library artist (a streamed-only artist has no menu).
 */
export function ArtistShelf<A extends PlayedArtist>(props: ArtistProps<A>) {
  return <PlayedArtists artists={props.artists} selection={props.selection} below={props.below} />;
}

type ArtistProps<A extends PlayedArtist> = {
  artists: readonly A[];
  below?: ((artist: A) => ReactNode) | undefined;
  selection?: HomeSelection | undefined;
};

export function MostPlayedArtistRows<A extends PlayedArtist>(
  props: ArtistProps<A> & {
    detail: (artist: A) => string;
  },
) {
  return <PlayedArtists {...props} />;
}

function PlayedArtists<A extends PlayedArtist>({
  artists,
  selection,
  detail,
  below,
}: ArtistProps<A> & {
  detail?: (artist: A) => string;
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
  const entries = artists.map((artist, index) => {
    const item = items[index];
    const selectable = activeSelection !== undefined && item !== undefined && !("online" in artist);
    const actions: PlayedRowSelection = {
      selecting,
      checked: selectable && selecting ? activeSelection.isChecked(item) : undefined,
      onPress: selectable && selecting ? () => activeSelection.toggle(item) : undefined,
      onLongPress: selectable
        ? menuLongPress(() =>
            openArtistActions(artist, { onSelect: () => activeSelection.start(item) }),
          )
        : undefined,
    };
    if (!detail) {
      const card = (
        <PlayedArtistCard key={artist.id} artist={artist} size={COVER_ROW_TILE} {...actions} />
      );
      return below ? (
        <View key={artist.id} style={{ width: COVER_ROW_TILE }}>
          {card}
          {below(artist)}
        </View>
      ) : (
        card
      );
    }
    return (
      <View key={artist.id} className="flex-row items-center">
        <View className="flex-1">
          <PlayedArtistRow artist={artist} detail={detail(artist)} selection={actions} />
        </View>
        {!selecting && below?.(artist)}
      </View>
    );
  });
  return detail ? <View>{entries}</View> : <CoverRow recycled>{entries}</CoverRow>;
}
