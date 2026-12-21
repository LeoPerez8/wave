import type { AlbumRow } from "@wave/client";
import { artworkUri } from "@wave/client/artworkUri";

import type { NativeYtSong } from "@/native/waveYtMusic";
import type { YtListHead } from "@/ytmusic/routes";
import { keepYtList } from "@/ytmusic/knownYtPages";

import { readLibrary as read } from "./libraryRead";

/** The made-up browse id the canvas's YouTube Music album opens as. */
export const CANVAS_YT_ALBUM = "MPREb_canvas";

/**
 * [album] as YouTube Music's page for it would read, kept as if read this session so its page
 * opens with its songs and asks nothing (on the web YouTube Music answers empty): the same
 * song titles, numbers, discs and lengths under made-up video ids, credited to the album's artist.
 * Returns the head the tapped tile would know.
 */
export const ytAlbumFixture = async (album: AlbumRow): Promise<YtListHead> => {
  const tracks = (await read((store) => store.getAlbum(album.id)))?.tracks ?? [];
  const artworkUrl = artworkUri(album, "original") ?? null;
  const songs = tracks.map((track): NativeYtSong => ({
    videoId: `canvas-album-${track.id}`,
    title: track.title,
    artists: [album.albumArtist],
    album: album.title,
    albumId: CANVAS_YT_ALBUM,
    durationMs: track.durationMs,
    artworkUrl,
    explicit: false,
  }));
  // not UI text: a fixture album's title, live because the Library's own would open its page instead
  const head = { title: `${album.title} (Live)`, line: album.albumArtist, artworkUrl };
  keepYtList("yt-album", CANVAS_YT_ALBUM, {
    status: "loaded",
    page: {
      head,
      kind: {
        type: "album",
        year: album.year,
        artists: [album.albumArtist],
        tracks: tracks.map((track) => ({
          trackNumber: track.trackNumber,
          discNumber: track.discNumber,
        })),
      },
      songs,
    },
    rest: "read",
  });
  return head;
};
