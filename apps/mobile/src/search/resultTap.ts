/**
 * What a tap on a Search result does. The row's own tap and the keyboard's
 * search key (#1953, which takes the row Core's `searchKeyRow` picks) both run
 * it, so the key never takes a path of its own.
 */
import {
  joinArtists,
  type GeniusLyricsHit,
  type OpenedResult,
  type OpenedSong,
  type YtArtistAlbum,
} from "@wave/core";

import { openAlbum, openArtist, openGenre, openPlaylist } from "@/library/routes";
import { openPageFor } from "@/library/pageOpening";
import { openYtPlaylist } from "@/ytmusic/routes";

import type { LocalLyricsHit } from "./lyricsSearch";
import { playSearchSong } from "./playSearchSong";
import type { ResultRow, ResultSong } from "./rows";

/** What a YT Music album's page and menu know of it from its row. */
export const ytAlbumHead = (album: YtArtistAlbum) => ({
  browseId: album.browseId,
  title: album.title,
  line: joinArtists(album.artists),
  artworkUrl: album.artworkUrl,
});

/** The song a lyric result is: a Library song, or a saved streamed one. */
const lyricSong = (hit: LocalLyricsHit): ResultSong =>
  hit.source === "library"
    ? { source: "library", track: hit.song }
    : { source: "stream", song: hit.song };

/** The song a song result row is, if it is one: what it plays, swipes and checks as. */
export const songOf = (row: ResultRow): ResultSong | null =>
  row.type === "hit" && row.hit.kind === "song"
    ? { source: "library", track: row.hit.song }
    : row.type === "ytSong"
      ? { source: "stream", song: row.song }
      : null;

/** [song] as the recent searches keep it. */
export const openedSong = (song: ResultSong): OpenedSong => {
  if (song.source === "stream") return { kind: "song", source: "stream", song: song.song };
  const { track } = song;
  return {
    kind: "song",
    source: "library",
    libraryId: track.id,
    title: track.title,
    artist: track.artist,
    artists: [track.artist],
    album: track.album,
    durationMs: track.durationMs,
    explicit: track.explicit === "explicit",
    videoId: null,
    thumbPath: track.thumbPath,
    artworkPath: track.artworkPath,
    imageUrl: null,
  };
};

/**
 * The artist, album or song [row] opens, as the recent searches keep it with the cover it shows;
 * null for a row whose search is kept as text (a playlist, a genre).
 */
export const openedOf = (row: ResultRow): OpenedResult | null => {
  switch (row.type) {
    case "hit": {
      const { hit } = row;
      if (hit.kind === "song") return openedSong({ source: "library", track: hit.song });
      if (hit.kind === "artist") {
        const { thumbPath, artworkPath } = hit.artist;
        const cover = { thumbPath, artworkPath, imageUrl: null };
        return { kind: "artist", name: hit.artist.name, browseId: null, ...cover };
      }
      if (hit.kind === "album") {
        const { album } = hit;
        return {
          kind: "album",
          title: album.title,
          artist: album.albumArtist,
          artists: [album.albumArtist],
          year: album.year,
          songCount: album.trackCount,
          libraryId: album.id,
          browseId: null,
          thumbPath: album.thumbPath,
          artworkPath: album.artworkPath,
          imageUrl: null,
        };
      }
      return null;
    }
    case "ytSong":
      return openedSong({ source: "stream", song: row.song });
    case "ytArtist": {
      const { name, browseId, artworkUrl } = row.artist;
      const cover = { thumbPath: null, artworkPath: null, imageUrl: artworkUrl ?? null };
      return { kind: "artist", name, browseId, ...cover };
    }
    case "ytAlbum": {
      const { album } = row;
      return {
        kind: "album",
        title: album.title,
        artist: joinArtists(album.artists),
        artists: album.artists,
        year: album.year ?? null,
        songCount: null,
        libraryId: null,
        browseId: album.browseId,
        thumbPath: null,
        artworkPath: null,
        imageUrl: album.artworkUrl,
      };
    }
    case "lyric":
      return openedSong(lyricSong(row.hit));
    default:
      return null;
  }
};

export interface ResultTapContext {
  /** Search shows YouTube Music's results (an integrated view): Library albums open integrated. */
  readonly integrated: boolean;
  /**
   * Called as a result opens, so it is kept among the recent searches: what it is (`openedOf`),
   * or null to keep the text searched.
   */
  readonly onOpen: (opened: OpenedResult | null) => void;
  /** A Genius result plays its song once it's been looked up, and is kept then. */
  readonly onGeniusHit: (hit: GeniusLyricsHit) => void;
}

/**
 * Runs the tap of [row]: a song plays as a tap in Search plays it, an album,
 * artist, playlist or genre opens, a YT Music row opens its page, a lyric plays
 * its song. A row that isn't a result (a head, "Show all", a quiet line) does nothing.
 */
export const tapResultRow = (
  row: ResultRow,
  { integrated, onOpen, onGeniusHit }: ResultTapContext,
): void => {
  const open = (action: () => void): void => {
    onOpen(openedOf(row));
    action();
  };
  switch (row.type) {
    case "hit": {
      const { hit } = row;
      switch (hit.kind) {
        case "song":
          return open(() => void playSearchSong({ source: "library", track: hit.song }));
        case "artist":
          return open(() => openArtist(hit.artist.id, hit.artist));
        case "album":
          return open(() => openAlbum(hit.album.id, hit.album, { integrated }));
        case "playlist":
          return open(() => openPlaylist(hit.playlist.id, hit.playlist));
        case "genre":
          return open(() => openGenre(hit.genre.id, hit.genre));
      }
      return;
    }
    case "ytSong":
      return open(() => void playSearchSong({ source: "stream", song: row.song }));
    case "ytArtist": {
      const { artist } = row;
      return open(
        () =>
          void openPageFor(
            { kind: "artist", name: artist.name, browseId: artist.browseId },
            { cover: artist.artworkUrl },
          ),
      );
    }
    case "ytAlbum": {
      const head = ytAlbumHead(row.album);
      return open(
        () =>
          void openPageFor(
            {
              kind: "album",
              title: head.title,
              artists: row.album.artists,
              year: row.album.year,
              browseId: head.browseId,
            },
            { album: head },
          ),
      );
    }
    case "ytPlaylist": {
      const { playlist } = row;
      return open(() =>
        openYtPlaylist(playlist.playlistId, {
          title: playlist.title,
          line: playlist.author ?? "",
          artworkUrl: playlist.artworkUrl,
        }),
      );
    }
    case "lyric":
      return open(() => void playSearchSong(lyricSong(row.hit)));
    case "geniusLyric":
      return onGeniusHit(row.hit);
    case "heading":
    case "geniusState":
    case "moreLyrics":
    case "more":
    case "capped":
    case "note":
    case "skeleton":
      return;
  }
};
