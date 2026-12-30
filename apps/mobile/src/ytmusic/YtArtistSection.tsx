import {
  joinArtists,
  type Catalogue,
  type YtArtistAlbum,
  type YtArtistSectionNote,
} from "@wave/core";

import { AlbumCard } from "@/catalog/cards/AlbumCard";
import { openPageFor } from "@/library/pageOpening";
import { selectableRow } from "@/selection/selectableRow";
import type { ListSelection } from "@/selection/useListSelection";

import { openYtAlbumActions } from "./YtAlbumActions";

/**
 * The quiet line under an artist's page about what YouTube Music has: an
 * outcome. While it loads, skeletons show instead.
 */
export const ytArtistNote = (
  note: Exclude<YtArtistSectionNote, "loading">,
  { library }: Catalogue,
): string => {
  switch (note) {
    case "allInLibrary":
      return library.allInLibrary;
    case "noSongs":
      return library.noSongsOnline;
    case "notFound":
      return library.notFoundOnline;
    case "offline":
      return library.offlineLibraryOnly;
    case "failed":
      return library.noAnswerTryLater;
  }
};

/**
 * An artist's release on YouTube Music that the Library doesn't have, as an
 * album card on the artist page's shelves: its cover and title, the artists
 * under it, opening the YT Music album page, with the album menu (Download
 * Album) on long-press. Releases and songs check together.
 */
export function YtReleaseCard({
  album,
  size,
  selection,
  detail,
}: {
  album: YtArtistAlbum;
  size: number;
  selection: ListSelection<YtArtistAlbum>;
  detail?: string | undefined;
}) {
  const line = joinArtists(album.artists);
  const head = { title: album.title, line, artworkUrl: album.artworkUrl };
  return (
    <AlbumCard
      title={album.title}
      artist={line}
      line={detail}
      artworkUri={album.artworkUrl ?? undefined}
      size={size}
      {...selectableRow(
        album,
        selection,
        () =>
          void openPageFor(
            {
              kind: "album",
              title: album.title,
              artists: album.artists,
              year: album.year,
              browseId: album.browseId,
            },
            { album: head },
          ),
        (options) => openYtAlbumActions({ browseId: album.browseId, ...head }, options),
        undefined,
        // Its menu reads the album's page first: not on a tap (#1645).
        false,
      )}
    />
  );
}
