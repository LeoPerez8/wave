import type { SongRow } from "@wave/client";
import type { MadeForYouReads } from "@wave/client/db/madeForYou";
import {
  madeForYouPlaylists,
  parseSmartPlaylistsShown,
  SMART_PLAYLISTS_SHOWN_SETTING,
  ytTrackId,
  type MadeForYouEntry,
  type MadeForYouPlaylist,
  type MadeForYouRelease,
  type MadeForYouTrack,
} from "@wave/core";
import * as Effect from "effect/Effect";
import { useEffect, useMemo, useSyncExternalStore } from "react";

import { useLastDefined, useLocalDay } from "@/home/useLocalDay";
import { useDislikedSongs } from "@/library/dislikes";
import { LibraryStore } from "@/library/LibraryStore";
import { libraryQuery, useLibraryQuery } from "@/library/sharedQueries";
import { persistedSetting } from "@/lib/persistedSetting";
import type { NativeYtSong } from "@/native/waveYtMusic";
import { useYtMusicEnabled } from "@/settings/ytMusic";

/** A smart playlist as the app draws it: Library songs and YouTube Music's. */
export type SmartPlaylist = MadeForYouPlaylist<SongRow, NativeYtSong>;
export type SmartEntry = MadeForYouEntry<SongRow, NativeYtSong>;
type Track = MadeForYouTrack<SongRow, NativeYtSong>;

/**
 * Which smart playlists show in Playlists and Android Auto, by id in the order they were
 * switched on (`settings.smartPlaylistsShown`). Synced: the songs are worked out on each phone,
 * the choice follows the account. Ids this Wave doesn't know stay kept.
 */
export const smartPlaylistsShown = persistedSetting<readonly string[]>({
  key: SMART_PLAYLISTS_SHOWN_SETTING,
  synced: true,
  read: parseSmartPlaylistsShown,
  write: (ids) => JSON.stringify(ids),
  equals: (a, b) => a.length === b.length && a.every((id, index) => id === b[index]),
});

/**
 * The lists two of them read online, as last kept: New releases for you's releases and the
 * Global chart; null before the first answer. The lookups themselves (the follow feed's release
 * lookup for the 20 most played artists, YouTube Music's charts page) are a later ticket's: this
 * proposal keeps what they would keep.
 */
interface NetworkLists {
  readonly releases: readonly MadeForYouRelease<SongRow, NativeYtSong>[] | null;
  readonly chart: readonly Track[] | null;
}

let network: NetworkLists = { releases: null, chart: null };
const listeners = new Set<() => void>();

/** Keeps what a lookup answered: [lists] replace the kept ones they name. */
export const keepMadeForYouLists = (lists: Partial<NetworkLists>): void => {
  network = { ...network, ...lists };
  for (const listener of listeners) listener();
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** Made for you's Library reads for the local [day]: songs, plays, favorites. */
const madeForYouQuery = (day: string) =>
  libraryQuery(
    `madeForYou:${day}`,
    { tracks: true, plays: true, favorites: true },
    Effect.gen(function* () {
      const store = yield* LibraryStore;
      const songs = yield* store.listSongs;
      const reads: MadeForYouReads = yield* store.madeForYouReads(Date.now());
      return { songs, reads };
    }),
  );

/** The key a song is the same song by, between a release's single and its album. */
const songKey = (song: Track): string =>
  song.source === "library" ? `id:${song.track.id}` : `yt:${song.song.videoId}`;

/** Never played's draw: the same song on every phone of the account. */
const recordingKey = (song: SongRow): string =>
  `${song.title.toLowerCase()}|${song.artist.toLowerCase()}`;

/**
 * Every smart playlist that exists now, in Home's order (Core's `madeForYouPlaylists`), or
 * undefined while the Library is first read. Re-read with plays, songs and favorites, and when
 * the local day changes.
 */
export const useMadeForYou = (): readonly SmartPlaylist[] | undefined => {
  const day = useLocalDay();
  const query = useMemo(() => madeForYouQuery(day), [day]);
  const read = useLastDefined(
    useLibraryQuery<{ songs: readonly SongRow[]; reads: MadeForYouReads } | undefined>(
      query,
      undefined,
    ),
  );
  const lists = useSyncExternalStore(subscribe, () => network);
  const ytMusic = useYtMusicEnabled();
  const disliked = useDislikedSongs();
  const shown = smartPlaylistsShown.useValue();
  const playlists = useMemo(() => {
    if (read === undefined) return undefined;
    return madeForYouPlaylists(
      {
        now: Date.now(),
        songs: read.songs,
        lastCountedAt: read.reads.lastCountedAt,
        favorites: read.reads.favorites,
        oldestPlayAt: read.reads.oldestPlayAt,
        throwbackPlays: read.reads.throwbackPlays,
        releases: lists.releases,
        chart: lists.chart,
        ytMusic,
        disliked: (song) =>
          disliked.has(
            song.source === "library" ? String(song.track.id) : ytTrackId(song.song.videoId),
          ),
      },
      { songKey, recordingKey, shown },
    );
  }, [read, lists, ytMusic, disliked, shown]);
  useEffect(() => {
    if (playlists !== undefined) latest = playlists;
  }, [playlists]);
  return playlists;
};

let latest: readonly SmartPlaylist[] | undefined;

/** The smart playlists as a screen last worked them out (the canvas's scenarios read them). */
export const currentMadeForYou = (): readonly SmartPlaylist[] | undefined => latest;

/** One smart playlist by [id], or null when it doesn't exist now; undefined while read. */
export const useSmartPlaylist = (id: string): SmartPlaylist | null | undefined => {
  const all = useMadeForYou();
  return all === undefined ? undefined : (all.find((playlist) => playlist.id === id) ?? null);
};

/** Up to four covers of different albums, for a playlist's mosaic. */
export const smartMosaic = (songs: readonly SmartEntry[]): readonly string[] => {
  const paths: string[] = [];
  const albums = new Set<string>();
  for (const song of songs) {
    const path =
      song.source === "library"
        ? (song.track.thumbPath ?? song.track.artworkPath)
        : song.song.artworkUrl;
    const album = song.source === "library" ? `a:${song.track.albumId}` : `u:${path}`;
    if (path === null || albums.has(album)) continue;
    albums.add(album);
    paths.push(path);
    if (paths.length === 4) break;
  }
  return paths.length === 4 ? paths : paths.slice(0, 1);
};

/** Total length of [songs], in ms. */
export const smartDuration = (songs: readonly SmartEntry[]): number =>
  songs.reduce(
    (sum, song) =>
      sum + (song.source === "library" ? song.track.durationMs : (song.song.durationMs ?? 0)),
    0,
  );
