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
  type MadeForYouListening,
  type MadeForYouPlaylist,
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

import type { MadeForYouCard } from "./madeForYouCard";
import { smartPlaylistsShown } from "./smartPlaylistsShown";

/** A smart playlist as the app draws it: the Library's songs, in the rule's order. */
export type SmartPlaylist = MadeForYouPlaylist<SongRow>;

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
 * a dislike changes and when the local day does; while a re-pick's rows are
 * read, the last lists stay.
 */
export const useMadeForYou = (): readonly SmartPlaylist[] | undefined => {
  const now = useDayMoment();
  const day = localDay(now);
  const query = useMemo(() => madeForYouQuery(day), [day]);
  const arrived = useLastDefined(useLibraryQuery<readonly SongRow[] | undefined>(query, undefined));
  const listeningQuery = useMemo(() => madeForYouListeningQuery(day), [day]);
  const listening = useLastDefined(
    useLibraryQuery<readonly MadeForYouListening[] | undefined>(listeningQuery, undefined),
  );
  const throwbacksQuery = useMemo(() => madeForYouThrowbacksQuery(day), [day]);
  const throwbacks = useLastDefined(
    useLibraryQuery<MadeForYouThrowbacks | undefined>(throwbacksQuery, undefined),
  );
  const shown = smartPlaylistsShown.useValue();
  const dislikedSongs = useDislikedSongs();
  const dislikesRead = dislikesReadNow();
  const disliked = useCallback(
    (song: MadeForYouSong) => dislikedSongs.has(String(song.id)),
    [dislikedSongs],
  );
  const rows = usePickedRows(listening, throwbacks, shown, disliked, now);
  return useLastDefined(
    useMemo(
      () =>
        arrived === undefined ||
        listening === undefined ||
        throwbacks === undefined ||
        rows === undefined ||
        !dislikesRead
          ? undefined
          : madeForYouPlaylists<SongRow>({
              now,
              arrived,
              listening,
              throwbacks,
              shown,
              rows,
              disliked,
            }),
      // A new day re-works the lists from the reads in memory while its own are on their way.
      [arrived, listening, throwbacks, shown, rows, disliked, dislikesRead, now],
    ),
  );
};

/** The covers of a playlist's mosaic, from its songs' small covers in order. */
export const cardMosaic = (playlist: SmartPlaylist): readonly string[] =>
  playlistMosaic(
    playlist.songs.map((entry) =>
      entry.source === "library" ? (entry.track.thumbPath ?? entry.track.artworkPath) : null,
    ),
  );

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
      entry.source === "library" ? (entry.track.artworkPath ?? entry.track.thumbPath) : null,
    ),
  );

/** Total length of [playlist]'s songs, in ms. */
export const smartDuration = (playlist: SmartPlaylist): number =>
  playlist.songs.reduce(
    (sum, entry) => sum + (entry.source === "library" ? entry.track.durationMs : 0),
    0,
  );
