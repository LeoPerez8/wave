import type { SongRow } from "@wave/client";
import {
  justArrivedFrom,
  madeForYouHomeCards,
  madeForYouPlaylists,
  playlistMosaic,
  ytTrackId,
  type FollowRelease,
  type MadeForYouEntry,
  type MadeForYouPlaylist,
  type MadeForYouRelease,
} from "@wave/core";
import * as Effect from "effect/Effect";
import { useMemo, useState } from "react";

import { useSnapshotted } from "@/home/homeSnapshot";
import { useLastDefined, useLocalDay } from "@/home/useLocalDay";
import { dislikesReadNow, useDislikedSongs } from "@/library/dislikes";
import { LibraryStore } from "@/library/LibraryStore";
import { libraryQuery, useLibraryQuery } from "@/library/sharedQueries";
import type { NativeYtSong } from "@/native/waveYtMusic";
import { useYtMusicEnabled } from "@/settings/ytMusic";

import type { MadeForYouCard } from "./madeForYouCard";
import { keptReleasesForYouNow, useKeptReleasesForYou } from "./releasesForYou";

/** A smart playlist as the app draws it: Library songs, and YouTube Music's for one that streams. */
export type SmartPlaylist = MadeForYouPlaylist<SongRow, NativeYtSong>;
export type SmartEntry = MadeForYouEntry<SongRow, NativeYtSong>;

/** What Made for you reads from the Library: Just arrived's songs and the new releases' albums. */
interface MadeForYouRead {
  readonly arrived: readonly SongRow[];
  readonly albums: ReadonlyMap<number, readonly SongRow[]>;
}

/** The Library albums of the kept releases, in a steady order (the read's key). */
const libraryAlbumIds = (releases: readonly FollowRelease[]): readonly number[] =>
  [
    ...new Set(
      releases.flatMap((release) =>
        typeof release.libraryAlbumId === "number" ? [release.libraryAlbumId] : [],
      ),
    ),
  ]
    // oxlint-disable-next-line unicorn/no-array-sort -- sorts a fresh copy; Hermes lacks toSorted
    .sort((a, b) => a - b);

/**
 * Made for you's Library read for the local [day]: the songs added since Just
 * arrived's start (Core's `justArrivedFrom`) and the songs of [albumIds], the
 * Library albums New releases for you's kept releases are (those kept now, by
 * default). Re-read when songs change, and under a new key when the day or
 * the albums do.
 */
export const madeForYouQuery = (
  day: string,
  albumIds: readonly number[] = libraryAlbumIds(keptReleasesForYouNow()?.releases ?? []),
) =>
  libraryQuery(
    `home:madeForYou:${day}:${albumIds.join(",")}`,
    { tracks: true },
    Effect.gen(function* () {
      const store = yield* LibraryStore;
      const arrived = yield* store.songsAddedSince(justArrivedFrom(Date.now()));
      const albums: ReadonlyMap<number, readonly SongRow[]> =
        albumIds.length === 0 ? new Map() : yield* store.albumsSongs(albumIds);
      return { arrived, albums } satisfies MadeForYouRead;
    }),
  );

/** A song of a release's YouTube Music album (Core's follow `ReleaseSong`). */
type ReleaseSong = NonNullable<FollowRelease["songs"]>[number];

/** A release's YouTube Music song as the app streams it. */
const streamed = (song: ReleaseSong, release: FollowRelease): NativeYtSong => ({
  videoId: song.videoId,
  title: song.title,
  artists: song.artists,
  album: release.title,
  albumId: release.browseId,
  durationMs: song.durationMs,
  artworkUrl: song.artworkUrl,
  explicit: release.explicit,
});

/** A kept release as Core reads it: the Library album's songs, YouTube Music's, or neither. */
const releaseOf = (
  release: FollowRelease,
  albums: ReadonlyMap<number, readonly SongRow[]>,
): MadeForYouRelease<SongRow, NativeYtSong> => {
  const files =
    typeof release.libraryAlbumId === "number" ? albums.get(release.libraryAlbumId) : undefined;
  return {
    key: release.key,
    artistKey: release.artistKey,
    type: release.type,
    releaseDate: release.releaseDate,
    library: files === undefined ? null : files.map((song) => ({ title: song.title, song })),
    ytMusic:
      release.songs === undefined
        ? null
        : release.songs.map((song) => ({ title: song.title, song: streamed(song, release) })),
  };
};

/**
 * Every smart playlist at this moment, in Home's order (Core's
 * `madeForYouPlaylists`), or undefined until the Library and the dislikes are
 * first read. Home's and the page's read is one shared query, so a page opened
 * from Home finds it answered. Re-worked when songs change (at most every
 * 1.5 s while in sight, once when the screen comes back), when a dislike
 * changes, when New releases for you's lookup answers, when YouTube Music is
 * switched and when the local day changes.
 */
export const useMadeForYou = (): readonly SmartPlaylist[] | undefined => {
  const day = useLocalDay();
  const releases = useKeptReleasesForYou();
  const albumKey = useMemo(() => libraryAlbumIds(releases?.releases ?? []).join(","), [releases]);
  const query = useMemo(
    () => madeForYouQuery(day, albumKey === "" ? [] : albumKey.split(",").map(Number)),
    [day, albumKey],
  );
  const read = useLastDefined(useLibraryQuery<MadeForYouRead | undefined>(query, undefined));
  const ytMusic = useYtMusicEnabled();
  const disliked = useDislikedSongs();
  const dislikesRead = dislikesReadNow();
  return useMemo(
    () =>
      read === undefined || !dislikesRead
        ? undefined
        : madeForYouPlaylists<SongRow, NativeYtSong>({
            now: Date.now(),
            arrived: read.arrived,
            disliked: (song) => disliked.has(String(song.id)),
            dislikedStream: (song) => disliked.has(ytTrackId(song.videoId)),
            ytMusic,
            releases:
              releases === null
                ? null
                : {
                    releases: releases.releases.map((release) => releaseOf(release, read.albums)),
                    hidden: releases.hidden,
                  },
          }),
    // A new day re-works the lists (through Date.now()) while its read is on its way.
    [read, releases, ytMusic, disliked, dislikesRead, day],
  );
};

/** The cover [entry] shows: a Library song's file cover (the small one for a card), or YT Music's. */
const coverOf = (entry: SmartEntry, small: boolean): string | null =>
  entry.source === "stream"
    ? entry.song.artworkUrl
    : small
      ? (entry.track.thumbPath ?? entry.track.artworkPath)
      : (entry.track.artworkPath ?? entry.track.thumbPath);

/** The covers of a playlist's mosaic, from its songs' small covers in order. */
const cardMosaic = (playlist: SmartPlaylist): readonly string[] =>
  playlistMosaic(playlist.songs.map((entry) => coverOf(entry, true)));

/** Home's cards for [playlists]: those with songs (Core's `madeForYouHomeCards`). */
export const madeForYouCards = (playlists: readonly SmartPlaylist[]): readonly MadeForYouCard[] =>
  madeForYouHomeCards(playlists).map((playlist) => ({
    id: playlist.id,
    count: playlist.songs.length,
    paths: cardMosaic(playlist),
  }));

const sameCards = (
  a: readonly MadeForYouCard[] | undefined,
  b: readonly MadeForYouCard[],
): boolean =>
  a !== undefined &&
  a.length === b.length &&
  a.every(
    (card, index) =>
      card.id === b[index]!.id &&
      card.count === b[index]!.count &&
      card.paths.length === b[index]!.paths.length &&
      card.paths.every((path, place) => path === b[index]!.paths[place]),
  );

/**
 * Home's Made for you cards (`madeForYouCards`), or undefined until the first
 * read answers. At a cold start, the cards Home showed last time
 * (`homeSnapshot.ts`) until then; a change that leaves the cards as they were
 * (a song added long ago edited) draws nothing again.
 */
export const useMadeForYouCards = (): readonly MadeForYouCard[] | undefined => {
  const playlists = useMadeForYou();
  const read = useMemo(
    () => (playlists === undefined ? undefined : madeForYouCards(playlists)),
    [playlists],
  );
  const [kept, keep] = useState(read);
  const cards = read !== undefined && sameCards(kept, read) ? kept : read;
  if (cards !== kept && cards !== undefined) keep(cards);
  return useSnapshotted("madeForYou", cards);
};

/** A smart playlist's big mosaic, from its songs' full covers in order. */
export const pageMosaic = (playlist: SmartPlaylist): readonly string[] =>
  playlistMosaic(playlist.songs.map((entry) => coverOf(entry, false)));

/** Total length of [playlist]'s songs, in ms. */
export const smartDuration = (playlist: SmartPlaylist): number =>
  playlist.songs.reduce(
    (sum, entry) =>
      sum + (entry.source === "library" ? entry.track.durationMs : (entry.song.durationMs ?? 0)),
    0,
  );
