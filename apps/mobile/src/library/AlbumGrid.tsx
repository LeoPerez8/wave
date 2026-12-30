import { useWindowDimensions, View } from "react-native";

import { artworkUri } from "@wave/client/artworkUri";
import { captionHeight } from "@/catalog/cards/CardParts";
import { CELL, grid } from "@/catalog/grid";
import { openAlbumActions } from "@/playback/ActionsMenu";
import type { ActionItems } from "@/playback/actionTargets";
import { selectableRow } from "@/selection/selectableRow";
import { useKeptItems } from "@/selection/useKeptItems";
import { useListSelection, type ListSelection } from "@/selection/useListSelection";

import { LibraryAlbumCard } from "./LibraryAlbumCard";
import { albumArtworkTag } from "@/motion/sharedArtwork";
import type { AlbumRow } from "@wave/client";
import { openAlbum, prefetchAlbum } from "./routes";

/** Space between rows of tiles. */
const ROW_GAP = CELL * 3;

/** Album grids are two columns between the left margin and `rightInset` (margin or spine). */
export const useAlbumTileSize = (rightInset: number): number => {
  const { width } = useWindowDimensions();
  return Math.floor((width - grid.margin - rightInset - grid.gutter) / 2);
};

/**
 * Height of a row of album cards (`AlbumCard`) at [fontScale], gap included, so
 * the Library's grid lays out by index: the cover, then the card's caption.
 */
export const albumCardRowHeight = (tile: number, fontScale: number): number =>
  tile + captionHeight(fontScale) + ROW_GAP;

/** Groups albums two to a row. */
export const albumPairs = (albums: readonly AlbumRow[]): (readonly AlbumRow[])[] => {
  const rows: (readonly AlbumRow[])[] = [];
  for (let i = 0; i < albums.length; i += 2) rows.push(albums.slice(i, i + 2));
  return rows;
};

/** What an album's card shows of it. */
export type AlbumSummary = {
  id: string;
  title: string;
  albumArtist: string;
  year?: number | undefined;
  trackCount: number;
  durationMs: number;
  artworkUri?: string | undefined;
};

export const toAlbumSummary = (album: AlbumRow): AlbumSummary => ({
  id: String(album.id),
  title: album.title,
  albumArtist: album.albumArtist,
  year: album.year ?? undefined,
  trackCount: album.trackCount,
  durationMs: album.durationMs,
  artworkUri: artworkUri(album, "medium"),
});

const albumKey = (album: AlbumRow): string => String(album.id);

/** In selection mode the actions act on the checked albums (their songs, by Core's `groupSongs`). */
const albumsOf = (albums: readonly AlbumRow[]): ActionItems => ({ kind: "album", items: albums });

/**
 * Makes an album grid selectable; [albums] in the order the grid shows them. The Favorites pill
 * hides checked albums without unchecking them; the actions still take them.
 */
export const useAlbumSelection = (albums: readonly AlbumRow[]): ListSelection<AlbumRow> => {
  const lookup = useKeptItems(albums, albumKey);
  return useListSelection({ items: albums, keyOf: albumKey, target: albumsOf, lookup });
};

/**
 * One row of a two-column album grid. Tap opens the album; long-press opens its
 * menu. Given the grid's [selection] (`useAlbumSelection`), the menu offers
 * Select, and while selecting every tile shows a check and taps check and
 * uncheck. Put the selection in the list's `extraData` so rows follow it.
 */
export function AlbumPair({
  albums,
  size,
  selection,
}: {
  albums: readonly AlbumRow[];
  size: number;
  selection?: ListSelection<AlbumRow> | undefined;
}) {
  const { fontScale } = useWindowDimensions();
  return (
    <View
      className="flex-row"
      style={{ gap: grid.gutter, height: albumCardRowHeight(size, fontScale) }}
    >
      {albums.map((album) => {
        const { title, albumArtist, artworkUri: coverUri } = toAlbumSummary(album);
        return (
          <LibraryAlbumCard
            key={album.id}
            albumId={album.id}
            title={title}
            artist={albumArtist}
            artworkUri={coverUri}
            sharedTransitionTag={albumArtworkTag(album.id)}
            size={size}
            {...selectableRow(
              album,
              selection,
              () => openAlbum(album.id, album),
              (options) => openAlbumActions(album, options),
              () => prefetchAlbum(album.id, album),
            )}
          />
        );
      })}
    </View>
  );
}
