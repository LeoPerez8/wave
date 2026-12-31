import {
  albumInfoLine,
  albumPageCredit,
  albumPageLengthMs,
  discoverSongs,
  streamedArtistLink,
  ytAlbumPageSongs,
  type DownloadOrigin,
} from "@wave/core";
import { useMemo } from "react";

import type { AlbumPageHead, AlbumPageModel, AlbumSong } from "@/catalog/AlbumPage";
import { followStreamedArtistLink } from "@/library/ArtistChoice";
import { useLibraryAlbumInstead } from "@/library/libraryAlbumInstead";
import { useScreenContent, useScreenSettled } from "@/lib/screenTiming";
import { useLocalisation } from "@/localisation/localisation";
import type { NativeYtSong } from "@/native/waveYtMusic";

import { useBuiltLibraryFinder } from "./libraryFinder";
import { useYtListHead } from "./routes";
import { streamedArtistContextNow } from "./streamedArtist";
import { shownYtListHead } from "./ytListHead";
import { useYtAlbumDownloadButton, useYtListPage } from "./YtSongList";

const NO_SONGS: readonly NativeYtSong[] = [];
/** Until the Library's songs can be looked up. */
const notThere = () => null;

/**
 * YouTube Music's reader of the Album page: the album page [browseId] (`MPREb_…`, read as a
 * download reads it), its songs by disc (when the page has discs) and number, the Library's file
 * for each song the Library has (Core's `libraryFinder`), the rest streamed, and Download for
 * the whole album. Until the page arrives it keeps what the tapped tile knew; offline or with no
 * answer it's quiet, with Try Again.
 */
export const useYtAlbumPage = (browseId: string): AlbumPageModel => {
  const { strings } = useLocalisation();
  const known = useYtListHead("yt-album", browseId);
  useScreenContent(true);
  const { load, retry } = useYtListPage("yt-album", browseId);
  const settled = useScreenSettled();
  const find = useBuiltLibraryFinder(settled && load.status === "loaded") ?? notThere;
  const page = load.status === "loaded" ? load.page : null;
  const album = page?.kind.type === "album" ? page.kind : null;
  useLibraryAlbumInstead(
    page === null || album === null
      ? null
      : {
          title: page.head.title,
          artists: album.artists,
          year: album.year,
          songCount: page.songs.length,
        },
    settled,
  );
  const songs = useMemo(
    (): readonly AlbumSong[] | undefined =>
      page === null
        ? undefined
        : ytAlbumPageSongs(discoverSongs(page.songs, find), album?.tracks ?? []),
    [page, album, find],
  );
  const origin = useMemo(
    (): DownloadOrigin | null =>
      page === null ? null : { kind: "album", id: browseId, name: page.head.title },
    [page, browseId],
  );
  const download = useYtAlbumDownloadButton(page?.songs ?? NO_SONGS, origin);
  const artists = album?.artists ?? null;
  const credit = useMemo(
    () => (artists === null ? undefined : albumPageCredit({ artists, compilation: false })),
    [artists],
  );
  const context = useMemo(() => ({ kind: "ytAlbum", id: browseId }) as const, [browseId]);
  const shown = shownYtListHead(load, known);
  const head: AlbumPageHead | undefined =
    shown === undefined
      ? undefined
      : {
          title: shown.title,
          artworkUri: shown.artworkUrl ?? undefined,
          artist: {
            name: shown.line,
            accessibilityLabel: strings.library.goTo(shown.line),
            onPress:
              artists === null || artists.length === 0
                ? null
                : () => {
                    const link = streamedArtistLink(artists, streamedArtistContextNow());
                    if (link !== undefined) followStreamedArtistLink(link);
                  },
          },
        };
  return {
    status: load.status === "loading" ? "loading" : "loaded",
    head,
    cover: undefined,
    info:
      songs === undefined
        ? null
        : albumInfoLine(
            {
              genre: null,
              year: album?.year ?? null,
              songs: songs.length,
              lengthMs: albumPageLengthMs(songs),
            },
            strings.library,
          ),
    credit,
    songs: load.status === "quiet" ? [] : songs,
    reading: false,
    quiet: load.status === "quiet" ? { reason: load.reason, retry } : null,
    context,
    download,
  };
};
