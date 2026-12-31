/**
 * A Recap as its stories show it, for both apps: Core's slides (`recapSlides`) with the rows
 * of their songs, artists and album loaded.
 */
import {
  recap,
  recapSlides,
  type CountedListening,
  type EntityPlayTotals,
  type GenreFamily,
  type Recap,
  type RecapPeriod,
  type TrackRef,
  type RecapSlide,
} from "@wave/core";
import * as Effect from "effect/Effect";
import type { SongRow } from "../types.ts";
import type { PlayedAlbum, PlayedArtist, RecapPlays } from "./playedEntities.ts";
import { songRows, type Ranked, type StatsSong } from "./statsQueries.ts";
import type { YtAlbumSong } from "@wave/core";

/** A Recap slide with the rows it shows loaded. */
export type LoadedRecapSlide =
  | Exclude<RecapSlide, { kind: "topSongs" | "topArtists" | "topAlbum" | "discovered" | "summary" }>
  | { readonly kind: "topSongs"; readonly songs: readonly Ranked<StatsSong>[] }
  | {
      readonly kind: "topArtists";
      readonly artists: readonly (Ranked<PlayedArtist> & { readonly listenedMs: number })[];
    }
  | { readonly kind: "topAlbum"; readonly album: Ranked<PlayedAlbum> }
  | {
      readonly kind: "discovered";
      /** How many artists the period discovered. */
      readonly count: number;
      /** The most played of them, the top one first. */
      readonly artists: readonly Ranked<PlayedArtist>[];
    }
  | {
      /** The summary card: the top songs (Library and streamed) and artists. */
      readonly kind: "summary";
      readonly minutes: number;
      readonly songs: readonly Ranked<StatsSong>[];
      readonly artists: readonly Ranked<PlayedArtist>[];
      readonly genre: GenreFamily | null;
    };

/** A Recap as its stories show it: Core's slides, their songs loaded. */
export interface LoadedRecap {
  readonly period: RecapPeriod;
  readonly title: string;
  readonly highlights?: Recap["highlights"] & {
    readonly songMinutes: number;
    readonly albumMinutes: number;
  };
  readonly slides: readonly LoadedRecapSlide[];
}

/** The song rows a Recap reads; each app supplies its own schedule of them. */
interface RecapSongReads<E> {
  readonly librarySongs: (ids: readonly number[]) => Effect.Effect<readonly SongRow[], E>;
  readonly streamedSongsByIds: (
    ids: readonly string[],
  ) => Effect.Effect<ReadonlyMap<string, YtAlbumSong>, E>;
}

/** How many discovered artists a Recap's slide names. */
const DISCOVERED_SHOWN = 5;

/** The rows a Recap's slides show, by the ids Core ranked them by. */
interface RecapRows {
  readonly songs: readonly Ranked<StatsSong>[];
  readonly artists: ReadonlyMap<number | string, PlayedArtist>;
  readonly albums: ReadonlyMap<number | string, PlayedAlbum>;
}

/** [ranking]'s entities with their rows, in ranking order; one without a row is skipped. */
const withItems = <A>(
  ranking: readonly EntityPlayTotals[],
  rows: ReadonlyMap<number | string, A>,
): (Ranked<A> & { readonly listenedMs: number })[] =>
  ranking.flatMap((entry) => {
    const item = rows.get(entry.id);
    return item === undefined
      ? []
      : [{ item, countedPlays: entry.countedPlays, listenedMs: entry.listenedMs }];
  });

/**
 * A Recap's song ranking as Stats ranks songs: a Library song by its id, a streamed one by its video
 * id. Unlike Stats, it leaves out a Library song with no file.
 */
const recapSongs = <E>(store: RecapSongReads<E>, ranking: readonly EntityPlayTotals[]) => {
  const refs = ranking.map(({ id }): TrackRef =>
    typeof id === "number" ? { kind: "library", id } : { kind: "yt", videoId: id },
  );
  return Effect.map(songRows(store, refs), (rowOf) =>
    ranking.flatMap(({ countedPlays, listenedMs }, index) => {
      const item = rowOf(refs[index]!);
      const gone = item === undefined || (item.source === "library" && item.track.path === null);
      return gone ? [] : [{ item, countedPlays, listenedMs }];
    }),
  );
};

/** A slide whose songs, artists or album all left the library is dropped. */
const loadSlide = (rows: RecapRows, slide: RecapSlide): LoadedRecapSlide[] => {
  switch (slide.kind) {
    case "minutes":
      return [slide];
    case "topSongs":
      return rows.songs.length === 0 ? [] : [{ kind: "topSongs", songs: rows.songs }];
    case "topArtists": {
      const artists = withItems(slide.artists, rows.artists);
      return artists.length === 0 ? [] : [{ kind: "topArtists", artists }];
    }
    case "topAlbum": {
      const [album] = withItems([slide.album], rows.albums);
      return album === undefined ? [] : [{ kind: "topAlbum", album }];
    }
    case "discovered": {
      const artists = withItems(slide.artists.slice(0, DISCOVERED_SHOWN), rows.artists);
      return artists.length === 0
        ? []
        : [{ kind: "discovered", count: slide.artists.length, artists }];
    }
    case "summary":
      return [
        {
          kind: "summary",
          minutes: slide.minutes,
          songs: rows.songs,
          artists: withItems(slide.artists, rows.artists),
          genre: slide.genre,
        },
      ];
    case "topGenres":
    case "habits":
      return [slide];
  }
};

/**
 * [period]'s Recap from its counted [listening] and [plays] (`recapPlays`), its slides in
 * Core's order with their rows loaded. The caller decides first whether the period has one.
 */
export const loadRecapStories = <E>(
  store: RecapSongReads<E>,
  {
    period,
    listening,
    plays,
  }: {
    readonly period: RecapPeriod;
    readonly listening: readonly CountedListening[];
    readonly plays: RecapPlays;
  },
): Effect.Effect<LoadedRecap, E> =>
  Effect.gen(function* () {
    const computed = recap({ period, listening, ...plays });
    const songs = yield* recapSongs(store, computed.topSongs);
    const rows: RecapRows = {
      songs,
      artists: new Map(plays.artists.map((entry) => [entry.id, entry.item])),
      albums: new Map(plays.albums.map((entry) => [entry.id, entry.item])),
    };
    return {
      period,
      title: computed.title,
      slides: recapSlides(computed).flatMap((slide) => loadSlide(rows, slide)),
      highlights: {
        ...computed.highlights,
        songMinutes: Math.floor((songs[0]?.listenedMs ?? 0) / 60_000),
        albumMinutes: Math.floor((computed.topAlbum?.listenedMs ?? 0) / 60_000),
      },
    };
  });
