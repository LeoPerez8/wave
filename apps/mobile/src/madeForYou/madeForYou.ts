import type { SongRow } from "@wave/client";
import {
  isDisliked,
  justArrivedFrom,
  madeForYouHomeCards,
  madeForYouPlaylists,
  playlistMosaic,
  type MadeForYouEntry,
  type MadeForYouPlaylist,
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

import {
  chartCopiesQuery,
  NO_CHART_COPIES,
  useGlobalChartRead,
  useKeptGlobalChart,
  type ChartCopies,
} from "./globalChart";
import type { MadeForYouCard } from "./madeForYouCard";

/** A smart playlist as the app draws it: Library songs and YouTube Music's, in the rule's order. */
export type SmartPlaylist = MadeForYouPlaylist<SongRow, NativeYtSong>;
/** One song of a smart playlist, with what its row shows besides the song (Global top's place). */
export type SmartEntry = MadeForYouEntry<SongRow, NativeYtSong>;

/**
 * Made for you's Library read for the local [day]: the songs added since Just
 * arrived's start (Core's `justArrivedFrom`). Re-read when songs change, and
 * under a new key when the day does.
 */
export const madeForYouQuery = (day: string) =>
  libraryQuery(
    `home:madeForYou:${day}`,
    { tracks: true },
    Effect.flatMap(LibraryStore, (store) => store.songsAddedSince(justArrivedFrom(Date.now()))),
  );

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

/**
 * Every smart playlist at this moment, in Home's order (Core's
 * `madeForYouPlaylists`), or undefined until the Library, the dislikes and the
 * kept chart's Library copies are first read. Home's and the page's read is
 * one shared query, so a page opened from Home finds it answered. Re-worked
 * when songs change (at most every 1.5 s while in sight, once when the screen
 * comes back), when a dislike changes, when YT Music is switched, when a new
 * chart is kept and when the local day changes. With YT Music on, the chart is
 * read again when it's due (`globalChart.ts`), off the tap path.
 */
export const useMadeForYou = (): readonly SmartPlaylist[] | undefined => {
  const day = useLocalDay();
  const query = useMemo(() => madeForYouQuery(day), [day]);
  const arrived = useLastDefined(useLibraryQuery<readonly SongRow[] | undefined>(query, undefined));
  const disliked = useDislikedSongs();
  const dislikesRead = dislikesReadNow();
  const ytMusic = useYtMusicEnabled();
  const chart = useKeptGlobalChart();
  const chartCopies = useChartCopies(chart);
  useGlobalChartRead(ytMusic, day);
  return useMemo(
    () =>
      arrived === undefined || !dislikesRead || chartCopies === undefined
        ? undefined
        : madeForYouPlaylists<SongRow, NativeYtSong>({
            now: Date.now(),
            arrived,
            disliked: (song) => isDisliked(disliked, song),
            dislikedVideo: (videoId) => isDisliked(disliked, { videoId }),
            ytMusic,
            chart: chart?.entries ?? null,
            chartCopies,
          }),
    // A new day re-works the lists (through Date.now()) while its read is on its way.
    [arrived, disliked, dislikesRead, ytMusic, chart, chartCopies, day],
  );
};

/** An entry's small cover: the Library song's, or YouTube Music's address for a stream. */
const smallCover = (entry: SmartEntry): string | null =>
  entry.source === "library"
    ? (entry.track.thumbPath ?? entry.track.artworkPath)
    : entry.song.artworkUrl;

/** The covers of a playlist's mosaic, from its songs' small covers in order. */
const cardMosaic = (playlist: SmartPlaylist): readonly string[] =>
  playlistMosaic(playlist.songs.map(smallCover));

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
  playlistMosaic(
    playlist.songs.map((entry) =>
      entry.source === "library"
        ? (entry.track.artworkPath ?? entry.track.thumbPath)
        : entry.song.artworkUrl,
    ),
  );

/** Total length of [playlist]'s songs, in ms. */
export const smartDuration = (playlist: SmartPlaylist): number =>
  playlist.songs.reduce(
    (sum, entry) =>
      sum + (entry.source === "library" ? entry.track.durationMs : (entry.song.durationMs ?? 0)),
    0,
  );
