import type { SongRow } from "@wave/client";
import {
  forgottenFavoritesBefore,
  justArrivedFrom,
  localDay,
  madeForYouHomeCards,
  madeForYouPlaylists,
  madeForYouSongsToRead,
  madeForYouToday,
  playlistMosaic,
  ytTrackId,
  type FollowRelease,
  type KeptReleasesForYou,
  type MadeForYouEntry,
  type MadeForYouListening,
  type MadeForYouPlaylist,
  type MadeForYouRelease,
  type MadeForYouReleases,
  type MadeForYouSong,
  type MadeForYouThrowbacks,
} from "@wave/core";
import * as Effect from "effect/Effect";
import { useCallback, useEffect, useMemo, useState } from "react";

import { useSnapshotted } from "@/home/homeSnapshot";
import { useLastDefined } from "@/home/useLocalDay";
import { dislikesReadNow, useDislikedSongs } from "@/library/dislikes";
import { LibraryStore } from "@/library/LibraryStore";
import { libraryQuery, useLibraryQuery } from "@/library/sharedQueries";
import type { NativeYtSong } from "@/native/waveYtMusic";
import { useYtMusicEnabled } from "@/settings/ytMusic";

import {
  chartCopiesQuery,
  NO_CHART_COPIES,
  useGlobalChartRead,
  useKeptGlobalChart,
  type ChartCopies,
} from "./globalChart";
import type { MadeForYouCard } from "./madeForYouCard";
import { keptReleasesForYouNow, useKeptReleasesForYou } from "./releasesForYou";
import { smartPlaylistsShown } from "./smartPlaylistsShown";

/** A smart playlist as the app draws it: Library songs, and YouTube Music's for one that streams. */
export type SmartPlaylist = MadeForYouPlaylist<SongRow, NativeYtSong>;
/** One song of a smart playlist, with what its row shows besides the song (a release, a chart place). */
export type SmartEntry = MadeForYouEntry<SongRow, NativeYtSong>;

/**
 * The kept global chart's Library copies (`chartCopiesQuery`): none without a
 * chart, undefined while they are first read.
 */
const useChartCopies = (chart: ReturnType<typeof useKeptGlobalChart>): ChartCopies | undefined => {
  const query = useMemo(
    () =>
      chart === null
        ? null
        : chartCopiesQuery(
            chart.readAt,
            chart.entries.map((entry) => entry.song),
          ),
    [chart],
  );
  const copies = useLastDefined(useLibraryQuery<ChartCopies | undefined>(query, undefined));
  return chart === null ? NO_CHART_COPIES : copies;
};

/** What Made for you reads from the Library: Just arrived's songs and the new releases' albums. */
interface MadeForYouRead {
  readonly arrived: readonly SongRow[];
  readonly albums: ReadonlyMap<number, readonly SongRow[]>;
}

/** The Library albums of the kept releases, in a steady order (the read's key). */
export const libraryAlbumIds = (releases: readonly FollowRelease[]): readonly number[] =>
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
 * New releases for you's input: the [kept] lookup's releases, each with its
 * Library album's songs from [albums], and its hidden ones; null before the
 * first lookup answered.
 */
export const releasesInput = (
  kept: KeptReleasesForYou | null,
  albums: ReadonlyMap<number, readonly SongRow[]>,
): MadeForYouReleases<SongRow, NativeYtSong> | null =>
  kept === null
    ? null
    : {
        releases: kept.releases.map((release) => releaseOf(release, albums)),
        hidden: kept.hidden,
      };

/**
 * Forgotten favorites' and Never played's light read for the local [day]: the
 * listening of the songs either can pick (Core's `MadeForYouListening`), one
 * small row each, never the Library's full rows. Re-read when songs, plays or
 * stars change, and under a new key when the day does.
 */
export const madeForYouListeningQuery = (day: string) =>
  libraryQuery(
    `home:madeForYou:listening:${day}`,
    { tracks: true, plays: true, favorites: true },
    Effect.flatMap(LibraryStore, (store) => {
      const now = Date.now();
      return store.madeForYouListening(madeForYouToday(now), forgottenFavoritesBefore(now));
    }),
  );

/**
 * Throwbacks' read for the local [day]: the oldest counted play and the counted
 * plays inside its steps' weeks only (Core's `throwbackWindows`), never the
 * whole history. Re-read when songs or plays change, and under a new key when
 * the day does, as the weeks move a day at midnight.
 */
export const madeForYouThrowbacksQuery = (day: string) =>
  libraryQuery(
    `home:madeForYou:throwbacks:${day}`,
    { tracks: true, plays: true },
    Effect.flatMap(LibraryStore, (store) => store.madeForYouThrowbacks(Date.now())),
  );

/** The full rows of the songs [ids] (sorted) that Core picked: Throwbacks' 25 a step and 100 more. */
const madeForYouRowsQuery = (ids: readonly number[]) =>
  libraryQuery(
    `home:madeForYou:rows:${ids.join(",")}`,
    { tracks: ids },
    Effect.flatMap(LibraryStore, (store) => store.madeForYouRows(ids)),
  );

const NO_ROWS: ReadonlyMap<number, SongRow> = new Map();

/**
 * The full rows of the songs Throwbacks, Forgotten favorites and Never played
 * pick from [throwbacks] and [listening] now (Core's `madeForYouSongsToRead`), by id; undefined while
 * the picked ones' read is on its way, so a list never draws short.
 */
const usePickedRows = (
  listening: readonly MadeForYouListening[] | undefined,
  throwbacks: MadeForYouThrowbacks | undefined,
  shown: readonly string[],
  disliked: (song: MadeForYouSong) => boolean,
  now: number,
): ReadonlyMap<number, SongRow> | undefined => {
  const key = useMemo(
    () =>
      listening === undefined || throwbacks === undefined
        ? undefined
        : madeForYouSongsToRead({ now, listening, throwbacks, shown, disliked })
            // oxlint-disable-next-line unicorn/no-array-sort -- sorts a fresh array; Hermes lacks toSorted
            .sort((a, b) => a - b)
            .join(","),
    [listening, throwbacks, shown, disliked, now],
  );
  const query = useMemo(
    () =>
      key === undefined || key === "" ? null : madeForYouRowsQuery(key.split(",").map(Number)),
    [key],
  );
  const rows = useLibraryQuery<readonly SongRow[] | undefined>(query, undefined);
  return useMemo(() => {
    if (key === "") return NO_ROWS;
    return rows === undefined ? undefined : new Map(rows.map((row) => [row.id, row]));
  }, [key, rows]);
};

/**
 * A moment of today, the same until just after local midnight, then one of the
 * new day while the caller stays mounted: every rule depends on the local day
 * only (Core's `justArrivedFrom`, `forgottenFavoritesBefore`, Never played's
 * seed, Throwbacks' weeks), so the lists change at midnight and at no other moment.
 */
const useDayMoment = (): number => {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const next = new Date(now);
    next.setHours(24, 0, 1, 0);
    const timer = setTimeout(() => setNow(Date.now()), next.getTime() - Date.now());
    return () => clearTimeout(timer);
  }, [now]);
  return now;
};

/**
 * Every smart playlist at this moment, in Home's order (Core's
 * `madeForYouPlaylists`), or undefined until the Library and the dislikes are
 * first read. Home's and the page's reads are shared queries, so a page opened
 * from Home finds them answered. Re-worked when songs, plays or stars change
 * (at most every 1.5 s while in sight, once when the screen comes back), when
 * a dislike changes, when New releases for you's lookup answers, when YouTube
 * Music is switched, when a new global chart is kept and when the local day
 * changes; while a re-pick's rows are read, the last lists stay. With YT Music
 * on, the chart is read again when it's due (`globalChart.ts`), off the tap
 * path, and its Library copies are read before the lists are worked out.
 */
export const useMadeForYou = (): readonly SmartPlaylist[] | undefined => {
  const now = useDayMoment();
  const day = localDay(now);
  const releases = useKeptReleasesForYou();
  const albumKey = useMemo(() => libraryAlbumIds(releases?.releases ?? []).join(","), [releases]);
  const query = useMemo(
    () => madeForYouQuery(day, albumKey === "" ? [] : albumKey.split(",").map(Number)),
    [day, albumKey],
  );
  const read = useLastDefined(useLibraryQuery<MadeForYouRead | undefined>(query, undefined));
  const listeningQuery = useMemo(() => madeForYouListeningQuery(day), [day]);
  const listening = useLastDefined(
    useLibraryQuery<readonly MadeForYouListening[] | undefined>(listeningQuery, undefined),
  );
  const throwbacksQuery = useMemo(() => madeForYouThrowbacksQuery(day), [day]);
  const throwbacks = useLastDefined(
    useLibraryQuery<MadeForYouThrowbacks | undefined>(throwbacksQuery, undefined),
  );
  const shown = smartPlaylistsShown.useValue();
  const ytMusic = useYtMusicEnabled();
  const dislikedSongs = useDislikedSongs();
  const dislikesRead = dislikesReadNow();
  const disliked = useCallback(
    (song: MadeForYouSong) => dislikedSongs.has(String(song.id)),
    [dislikedSongs],
  );
  const rows = usePickedRows(listening, throwbacks, shown, disliked, now);
  const chart = useKeptGlobalChart();
  const chartCopies = useChartCopies(chart);
  useGlobalChartRead(ytMusic, day);
  return useLastDefined(
    useMemo(
      () =>
        read === undefined ||
        listening === undefined ||
        throwbacks === undefined ||
        rows === undefined ||
        chartCopies === undefined ||
        !dislikesRead
          ? undefined
          : madeForYouPlaylists<SongRow, NativeYtSong>({
              now,
              arrived: read.arrived,
              listening,
              throwbacks,
              shown,
              rows,
              disliked,
              dislikedStream: (song) => dislikedSongs.has(ytTrackId(song.videoId)),
              ytMusic,
              releases: releasesInput(releases, read.albums),
              chart: chart?.entries ?? null,
              chartCopies,
            }),
      // A new day re-works the lists from the reads in memory while its own are on their way.
      [
        read,
        listening,
        throwbacks,
        shown,
        rows,
        releases,
        ytMusic,
        disliked,
        dislikedSongs,
        dislikesRead,
        chart,
        chartCopies,
        now,
      ],
    ),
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
export const cardMosaic = (playlist: SmartPlaylist): readonly string[] =>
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
