/**
 * A streamed YouTube Music song's menu on main's side, as the phone's (docs/spec.md, stories 46a
 * and 77): Core's `ytSongActions` and `ytDownloadActions`, starring it (favoriting never
 * downloads: a favorite without a file, or the Library's song when the Library has it),
 * adding it to a playlist (the Library's song, else a YT Music entry) and downloading it.
 */
import { missingMenuSound } from "@wave/client/db/djLibraryMoodFeatures";
import { lookupsEnabled } from "../lookupSettings.ts";
import { requestSound } from "../library/soundProfiles.ts";

import type { LibraryDatabase } from "@wave/client/db/database";
import { selectNowPlayingSong } from "@wave/client/db/nowPlayingSong";
import {
  addFavoritesWithoutFile,
  removeFavoritesWithoutFile,
} from "@wave/client/db/favoritesWithoutFile";
import { setFavorites } from "@wave/client/db/playHistory";
import { addToPlaylist } from "@wave/client/db/playlists";
import { refuseCollaborative } from "../library/collaborativePlaylists.ts";
import {
  artistPhotoName,
  missingSongJobId,
  nowPlayingDownload,
  streamedArtistLink,
  ytDownloadActions,
  ytSongActions,
  ytFavoriteWithoutFile,
  ytTrackId,
  type PlaylistSong,
  type StreamedArtistTarget,
  type YtAlbumSong,
} from "@wave/core";
import { sql } from "drizzle-orm";
import type {
  StreamedArtist,
  StreamedEntry,
  StreamedRunAction,
  StreamedRunResult,
  StreamedSongMenu,
} from "../../shared/streamedSongs.ts";
import type { AskedBy, DownloadsShape } from "../downloads/downloads.ts";

export interface StreamedSongPorts {
  readonly db: LibraryDatabase;
  readonly ytMusic: () => boolean;
  readonly downloads: Pick<
    DownloadsShape,
    "yt" | "missing" | "cancel" | "retry" | "status" | "ytStatus"
  >;
  readonly queue: (type: "playNext" | "addToQueue", videoId: string) => Promise<void>;
  /** The rows changed (a star, a playlist): the window reads them again and the account hears. */
  readonly changed: () => void;
}

/** The entries the desktop offers; Select and the playing card's are the phone's. */
const OFFERED: ReadonlySet<string> = new Set<StreamedEntry["action"]>([
  "fixSong",
  "playNext",
  "addToQueue",
  "magicQueue",
  "addToPlaylist",
  "favorite",
  "unfavorite",
  "goToAlbum",
  "goToArtist",
  "releaseDate",
  "share",
]);

/** The Library artist named [name], as artist photos compare names; null for none. */
const libraryArtist =
  (db: LibraryDatabase) =>
  (name: string): StreamedArtist | null => {
    const key = artistPhotoName(name);
    return (
      db
        .all<StreamedArtist>(
          sql`SELECT id, name FROM artists WHERE name = ${name} COLLATE NOCASE ORDER BY id`,
        )
        .find((artist) => artistPhotoName(artist.name) === key) ?? null
    );
  };

/** Where the artist [name] of a streamed song leads, by the rule Go to Artist follows. */
export const streamedArtistTarget = (
  db: LibraryDatabase,
  name: string,
): StreamedArtistTarget<StreamedArtist> => {
  const link = streamedArtistLink([name], {
    libraryArtist: libraryArtist(db),
    enabled: true,
    here: "/",
  });
  return link?.kind === "open" ? link.target : { kind: "yt", name };
};

/** Whether [song] is starred: a favorite without a file, or the Library's song for it starred. */
export const streamedStarred = (db: LibraryDatabase, song: YtAlbumSong): boolean =>
  streamedLibraryFacts(db, song).starred;

/**
 * The favorites without a file that stream [videoId]: its own `yt:` one, and one kept under a
 * recording key when a song that left the Library streams it.
 */
const favoritesStreaming = (db: LibraryDatabase, videoId: string): string[] =>
  db
    .all<{ id: string }>(
      sql`SELECT favorite_id AS id FROM favorites_without_file WHERE deleted = 0 AND (favorite_id = ${ytTrackId(videoId)} OR (CASE WHEN json_valid(song) THEN json_extract(song, '$.videoId') END) = ${videoId})`,
    )
    .map((row) => row.id);

export const streamedLibraryFacts = (db: LibraryDatabase, song: YtAlbumSong) => {
  const { track, favorite } = selectNowPlayingSong(db, { trackId: ytTrackId(song.videoId), song });
  const starredWithoutFile = favoritesStreaming(db, song.videoId).length > 0;
  return { track, starred: favorite || starredWithoutFile, hasFile: track?.path != null };
};

export const streamedPlaylistEntry = (db: LibraryDatabase, song: YtAlbumSong): PlaylistSong => {
  const { track } = streamedLibraryFacts(db, song);
  return track === null ? { source: "stream", song } : { source: "library", trackId: track.id };
};

/** What the Library holds of [song]: its song (with a file or missing) and its star. */
const libraryFacts = (ports: StreamedSongPorts, song: YtAlbumSong) => {
  const { track, starred, hasFile } = streamedLibraryFacts(ports.db, song);
  // A missing song downloads into its Library entry; anything else as a new song.
  const jobId = track !== null && !hasFile ? missingSongJobId(track.id) : (song.videoId as string);
  const status =
    track !== null && !hasFile
      ? ports.downloads.status(track.id)
      : ports.downloads.ytStatus(song.videoId);
  return { track, starred, hasFile, jobId, status };
};

export const streamedSongMenu = (
  ports: StreamedSongPorts,
  song: YtAlbumSong,
  playing: boolean,
): StreamedSongMenu => {
  const { starred, hasFile, status } = libraryFacts(ports, song);
  const ytMusic = ports.ytMusic();
  const artists = streamedArtistLink(song.artists, {
    libraryArtist: libraryArtist(ports.db),
    enabled: ytMusic,
    here: "/",
  });
  const entries: StreamedEntry[] = [
    ...ytSongActions(artists, {
      missingSound: lookupsEnabled(ports.db) && missingMenuSound(ports.db, [], [song.videoId]),
      favorite: starred,
      album: song.albumId,
      ytMusic,
      playing,
      surface: "desktop",
    })
      .filter((entry) => OFFERED.has(entry.action))
      .map((entry): StreamedEntry => {
        if (entry.action === "goToAlbum") return { action: "goToAlbum", album: entry.album };
        if (entry.action !== "goToArtist")
          return {
            action: entry.action as StreamedRunAction | "magicQueue" | "releaseDate" | "share",
          };
        return { action: "goToArtist", artists: entry.artists };
      }),
    ...(hasFile ? [] : ytDownloadActions(status, { inLibrary: false })).map((action) => ({
      action,
    })),
  ];
  return {
    title: song.title,
    entries,
    favorite: starred,
    download: nowPlayingDownload(status, { hasFile }),
  };
};

export const runStreamedAction = async (
  ports: StreamedSongPorts,
  song: YtAlbumSong,
  action: StreamedRunAction,
  playlistId?: number,
): Promise<StreamedRunResult> => {
  const { db, downloads } = ports;
  const { track, hasFile, jobId, status } = libraryFacts(ports, song);
  /** Asks for the song; [by] Add to Playlist, whose toast is the only word of it. */
  const download = (by?: AskedBy) =>
    track !== null && !hasFile
      ? downloads.missing([track.id], by)
      : downloads.yt([song.videoId], by);
  switch (action) {
    case "fixSong":
      if (lookupsEnabled(db)) requestSound(db, { songs: [song] });
      return { kind: "soundRequested" };
    case "playNext":
    case "addToQueue":
      await ports.queue(action, song.videoId);
      return { kind: "queued", count: 1 };
    case "favorite":
    case "unfavorite": {
      const on = action === "favorite";
      const now = Date.now();
      if (track !== null) setFavorites(db, [track.id], on, now);
      const kept = favoritesStreaming(db, song.videoId);
      // Only a star: nothing downloads (docs/spec.md, Favorites without a file). A song kept
      // under its recording key is starred already.
      if (on && track === null && kept.length === 0)
        addFavoritesWithoutFile(db, [ytFavoriteWithoutFile(song)], now);
      // Whatever id it's kept under.
      if (!on) removeFavoritesWithoutFile(db, kept, now);
      ports.changed();
      return { kind: "favorite", on, count: 1 };
    }
    case "addToPlaylist": {
      if (playlistId === undefined) throw new Error("No playlist to add to");
      refuseCollaborative(db, playlistId);
      const entry: PlaylistSong =
        track === null ? { source: "stream", song } : { source: "library", trackId: track.id };
      const result = addToPlaylist(db, playlistId, [entry], Date.now());
      ports.changed();
      // The desktop's playlists list the Library's songs: the song comes into the Library.
      if (!hasFile && status === null) await download("playlist");
      return {
        kind: "playlist",
        name: result.name,
        added: result.added,
        alreadyIn: result.alreadyIn,
      };
    }
    case "download":
      await download();
      return { kind: "downloaded", count: 1 };
    case "retryDownload":
      await downloads.retry([jobId]);
      return { kind: "downloaded", count: 1 };
    case "cancelDownload":
      await downloads.cancel([jobId]);
      return { kind: "downloaded", count: 0 };
  }
};
