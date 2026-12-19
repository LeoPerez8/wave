import type { SongRow } from "@wave/client";
import {
  justArrivedFrom,
  madeForYouHomeCards,
  madeForYouPlaylists,
  playlistMosaic,
  type MadeForYouPlaylist,
} from "@wave/core";
import * as Effect from "effect/Effect";
import { useMemo, useState } from "react";

import { useSnapshotted } from "@/home/homeSnapshot";
import { useLastDefined, useLocalDay } from "@/home/useLocalDay";
import { dislikesReadNow, useDislikedSongs } from "@/library/dislikes";
import { LibraryStore } from "@/library/LibraryStore";
import { libraryQuery, useLibraryQuery } from "@/library/sharedQueries";

import type { MadeForYouCard } from "./madeForYouCard";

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
 * Every smart playlist at this moment, in Home's order (Core's
 * `madeForYouPlaylists`), or undefined until the Library and the dislikes are
 * first read. Home's and the page's read is one shared query, so a page opened
 * from Home finds it answered. Re-worked when songs change (at most every
 * 1.5 s while in sight, once when the screen comes back), when a dislike
 * changes and when the local day does.
 */
export const useMadeForYou = (): readonly SmartPlaylist[] | undefined => {
  const day = useLocalDay();
  const query = useMemo(() => madeForYouQuery(day), [day]);
  const arrived = useLastDefined(useLibraryQuery<readonly SongRow[] | undefined>(query, undefined));
  const disliked = useDislikedSongs();
  const dislikesRead = dislikesReadNow();
  return useMemo(
    () =>
      arrived === undefined || !dislikesRead
        ? undefined
        : madeForYouPlaylists<SongRow>({
            now: Date.now(),
            arrived,
            disliked: (song) => disliked.has(String(song.id)),
          }),
    // A new day re-works the lists (through Date.now()) while its read is on its way.
    [arrived, disliked, dislikesRead, day],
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
