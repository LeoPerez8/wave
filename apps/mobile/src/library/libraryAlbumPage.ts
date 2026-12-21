import {
  albumDownloadOrigin,
  albumInfoLine,
  albumPageCredit,
  albumPageLengthMs,
  artistLink,
  joinedAlbumPageSongs,
  libraryAlbumPageSongs,
  ytAlbumSongCount,
  type YtLibraryAlbumNote,
} from "@wave/core";
import type { AlbumTrackRow, SongRow } from "@wave/client";
import { artworkUri } from "@wave/client/artworkUri";
import { useEffect, useMemo } from "react";

import type { AlbumPageModel, AlbumPageQuiet, AlbumSong } from "@/catalog/AlbumPage";
import { followArtistLink } from "@/library/ArtistChoice";
import { useAlbum, useLinkRows } from "@/library/hooks";
import { useKnownRow, useOpenedIntegrated } from "@/library/routes";
import { useScreenContent } from "@/lib/screenTiming";
import { useVisitState } from "@/lib/useVisitState";
import { useLocalisation } from "@/localisation/localisation";
import type { NativeYtSong } from "@/native/waveYtMusic";
import { useYtAlbumSection } from "@/ytmusic/albumSection";
import { useYtAlbumDownloadButton } from "@/ytmusic/YtSongList";

const NO_TRACKS: readonly AlbumTrackRow[] = [];
const NO_SONGS: readonly NativeYtSong[] = [];
const NO_ALBUM = { title: "", albumArtistIds: [] } as const;

/** The Library album's quiet line about the album online, as the page says it. */
const quietOf = (
  note: YtLibraryAlbumNote | null,
  retry: (() => void) | null,
): AlbumPageQuiet | null =>
  note === null || note === "loading"
    ? null
    : {
        reason: note === "notFound" ? "notFound" : note,
        retry: note === "notFound" ? null : retry,
      };

/**
 * The Library's reader of the Album page: album [albumId] from the Library, its tracks by disc
 * and number. Opened from a list that knows the album, its head is there on the first frame and
 * the tracks follow once read. While YT Music is on and it may go online
 * (`useYtOnlineAllowed`), the album's songs on YouTube Music that the Library lacks join the
 * tracks by themselves, streamed (`useYtAlbumSection`), with Download for the rest of the album.
 */
export const useLibraryAlbumPage = (albumId: number): AlbumPageModel => {
  const { strings } = useLocalisation();
  const detail = useAlbum(albumId);
  useScreenContent(detail !== undefined);
  const known = useKnownRow("album", albumId);
  const openedIntegrated = useOpenedIntegrated();
  const album = detail?.album ?? known;
  const tracks = detail?.tracks;
  // The album goes by its first album artist's YouTube Music answer.
  const { artist } = useLinkRows(undefined, album?.albumArtistIds[0] ?? album?.albumArtistId);
  // Several album artists: the line opens Go to Artist's choice (Core's `artistLink`). Read
  // ahead, so the artist's screen opens header-first.
  const artistTo =
    album === undefined || album === null ? undefined : artistLink(album.albumArtistIds, "");
  const { artist: linked } = useLinkRows(
    undefined,
    artistTo?.kind === "open" ? artistTo.artistId : undefined,
  );
  // Once the page shows the tracklist with YouTube Music's songs, it keeps it for the visit:
  // the last download finishing leaves every row where it was.
  const [keepTracklist, keep] = useVisitState(false);
  const [layout, keepLayout] = useVisitState<readonly AlbumTrackRow[] | null>(
    null,
    String(albumId),
  );
  useEffect(() => {
    if (layout === null && tracks !== undefined) keepLayout(tracks);
  }, [layout, tracks, keepLayout]);
  const yt = useYtAlbumSection(
    artist?.name ?? "",
    artist?.id ?? 0,
    album ?? NO_ALBUM,
    tracks ?? NO_TRACKS,
    openedIntegrated,
    keepTracklist,
    tracks !== undefined && artist !== null && album != null,
  );
  // Nothing is joined until the tracks and the artist are read.
  const view = tracks === undefined || artist === null ? null : yt.view;
  const entries = view?.tracks ?? null;
  useEffect(() => {
    if (entries !== null) keep(true);
  }, [entries, keep]);
  const songs = useMemo(
    (): readonly AlbumSong[] | undefined =>
      tracks === undefined
        ? undefined
        : entries === null
          ? libraryAlbumPageSongs<NativeYtSong, SongRow>(tracks)
          : joinedAlbumPageSongs<NativeYtSong, SongRow>(layout ?? tracks, entries),
    [tracks, entries, layout],
  );
  const origin = useMemo(
    () => (album == null ? null : albumDownloadOrigin({ id: album.id, title: album.title })),
    [album],
  );
  const download = useYtAlbumDownloadButton(view?.songs ?? NO_SONGS, origin);
  const credit = useMemo(
    () =>
      album == null
        ? undefined
        : albumPageCredit({ credit: album.albumArtist, compilation: album.compilation }),
    [album],
  );
  const context = useMemo(() => ({ kind: "album", id: String(albumId) }) as const, [albumId]);
  if (detail === null)
    return {
      status: "gone",
      head: undefined,
      cover: null,
      info: null,
      credit: undefined,
      songs: undefined,
      reading: false,
      quiet: null,
      context,
      download,
    };
  const head =
    album == null
      ? undefined
      : {
          title: album.title,
          artworkUri: artworkUri(album, "original"),
          artist: {
            name: album.albumArtist,
            accessibilityLabel: strings.library.goTo(album.albumArtist),
            onPress: artistTo === undefined ? null : () => followArtistLink(artistTo, linked),
          },
        };
  // Until the album is read, the tapped tile's cover and title stay, skeletons for the rest.
  if (album == null || detail === undefined)
    return {
      status: "loading",
      head,
      cover: album == null ? "loading" : album.artworkPath,
      info: null,
      credit: undefined,
      songs: undefined,
      reading: false,
      quiet: null,
      context,
      download,
    };
  return {
    status: "loaded",
    head,
    cover: album.artworkPath,
    // "Rock · 1997 · 12 songs · 52 min": with YouTube Music's songs joined in, the whole tracklist.
    info: albumInfoLine(
      {
        genre: detail.genre,
        year: album.year,
        songs: ytAlbumSongCount(album.trackCount, view),
        lengthMs:
          entries === null || songs === undefined ? album.durationMs : albumPageLengthMs(songs),
      },
      strings.library,
    ),
    credit,
    songs,
    reading: view?.note === "loading",
    quiet: quietOf(view?.note ?? null, yt.retry),
    context,
    download,
  };
};
