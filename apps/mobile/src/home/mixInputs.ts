/**
 * The daily mix input reader, shared by production and the desktop replay.
 * Each source is one read, whatever the Library's size (#1351); the JS work
 * on its rows runs in steps between [between]'s turns. A kept read
 * (`createKeptMixInputs`) reads again only what a write touched (#1553): a
 * play the song played, a playlist edit the playlist edited. What's made of
 * the rows is updated by what the play changed (#1588): the artists' totals
 * by the played song's new plays, the played finder by its new keys, and a
 * streamed song's credits resolved once per video while the Library stands.
 */
import {
  keptPlayedFinderSteps,
  libraryFinderSteps,
  mapSteps,
  mixArtistTotalsSteps,
  mixCreditedArtistsSteps,
  mixInputsAfter,
  mixInputsJoined,
  mixInputsKept,
  mixKnownNonDSteps,
  mixKnownSongsOf,
  mixKnownVideosSteps,
  mixPoolKeep,
  mixStreamedTotalsSteps,
  sortSteps,
  streamedArtistsMemo,
  streamedCreditResolverSteps,
  streamedRowsNeedArtists,
  MIX_INPUTS_KEPT,
  MIX_INPUTS_STALE,
  type KeptPlayedFinder,
  type KnownNonDSong,
  type LibraryChange,
  type MixArtistTotals,
  type MixCreditedArtist,
  type MixInputsStale,
  type MixKnownLibrary,
  type MixKnownVideos,
  type MixStreamedTotals,
  type PlayedArtistKey,
  type PlayedSeedArtist,
  type PlayTotals,
  type StreamedSong,
  type YtAlbumSong,
} from "@wave/core";
import * as Effect from "effect/Effect";
import * as Semaphore from "effect/Semaphore";
import type { LibraryStore } from "../library/LibraryStore.ts";
import type { SongRow, ArtistRow } from "@wave/client";
import { runSteps, type BackgroundWorkName, type Turn } from "../lib/stepped.ts";
import type { MixPlaylistedRow, MixPlayTotal, MixStreamedPlays } from "@wave/client/db/mixInputs";
import type { MixIndexes } from "./mixKnown.ts";

type MixSong = SongRow & { readonly genres?: readonly string[] };

/** The reads a mix build takes, from scratch or after writes. */
export type MixInputReads = Pick<
  LibraryStore["Service"],
  | "mixSongsInOrder"
  | "mixArtistsInOrder"
  | "mixPlayTotals"
  | "mixPlayedRecordingKeys"
  | "mixCredits"
  | "mixStreamedPlays"
  | "mixCreditNames"
  | "mixStreamed"
  | "mixPlaylistedRowsOf"
  | "mixPlayTotalsOf"
  | "mixPlayedRecordingKeysOf"
  | "mixCreditsOf"
>;

type CreditRow = { readonly id: number; readonly credits: string };

/** A mix build's rows as read and what's made of them, kept for the next read. */
export interface KeptMixInputRead {
  readonly indexes: MixIndexes;
  // Rows as read.
  readonly songs: readonly MixSong[];
  readonly artists: readonly ArtistRow[];
  readonly songTotals: readonly MixPlayTotal[];
  readonly credits: readonly CreditRow[];
  readonly streamedPlays: readonly MixStreamedPlays[];
  readonly streamed: readonly StreamedSong[];
  readonly playlisted: readonly MixPlaylistedRow[];
  // Made of them, only again when their rows are read again.
  readonly byId: ReadonlyMap<number, MixSong>;
  readonly artistById: ReadonlyMap<number, ArtistRow>;
  /** [playlisted]'s entries, in its order. */
  readonly playlistedEntries: readonly MixPlaylistedRow["entry"][];
  /** The Library's credits as written, read when a streamed play needs them; null before. */
  readonly creditNames: readonly string[] | null;
  /**
   * A streamed song's artists as the Library credits them, remembered by video (#1588): made
   * when a streamed play first needs it, kept until the Library's songs change.
   */
  readonly streamedArtists: ((song: YtAlbumSong) => readonly PlayedArtistKey[]) | null;
  /** Each Library artist's counted plays, updated by the songs a play played (#1588). */
  readonly artistTotals: MixArtistTotals;
  /** What the streamed plays add, made again only when they're read again. */
  readonly streamedTotals: MixStreamedTotals;
  readonly inLibrary: MixKnownLibrary<SongRow>;
  /** The played finder, grown by the keys a play adds (#1588). */
  readonly played: KeptPlayedFinder;
  readonly videos: MixKnownVideos;
  readonly nonD: readonly KnownNonDSong[];
}

/**
 * [kept] without the rows [gone] names, merged with [fresh] (both ascending
 * by [key], [fresh] holding none of [kept]'s keys left): a step per row.
 */
function* mergedSteps<T>(
  kept: readonly T[],
  fresh: readonly T[],
  gone: (row: T) => boolean,
  key: (row: T) => number,
): Generator<void, T[]> {
  const out: T[] = [];
  let k = 0;
  let f = 0;
  while (k < kept.length || f < fresh.length) {
    const next = kept[k];
    if (next !== undefined && gone(next)) k++;
    else if (next !== undefined && (f >= fresh.length || key(next) < key(fresh[f]!))) {
      out.push(next);
      k++;
    } else out.push(fresh[f++]!);
    yield;
  }
  return out;
}

/** [rows] (ascending by [key]) with those of [ids] replaced by [fresh] (ascending too). */
const replacedSteps = <T>(
  rows: readonly T[],
  ids: readonly number[],
  fresh: readonly T[],
  key: (row: T) => number,
): Generator<void, T[]> => {
  const gone = new Set(ids);
  return mergedSteps(rows, fresh, (row) => gone.has(key(row)), key);
};

/** The rows of a read: those [stale] names read again, [kept]'s for the rest (all read without it). */
const readRows = (
  store: MixInputReads,
  between: Turn,
  now: number,
  kept: KeptMixInputRead | null,
  stale: MixInputsStale,
) =>
  Effect.gen(function* () {
    const {
      tracks,
      plays,
      playlists,
      streamed: streamedStale,
      streamedPlays: streamedPlaysStale,
    } = kept === null ? MIX_INPUTS_STALE : stale;
    let songs: readonly MixSong[] = kept?.songs ?? [];
    let artists: readonly ArtistRow[] = kept?.artists ?? [];
    if (tracks) {
      // In the lists' orders, as SQLite gives them (#1588).
      yield* between;
      songs = yield* store.mixSongsInOrder;
      yield* between;
      artists = yield* store.mixArtistsInOrder;
    }
    /** Every recording key the history played, when it is read again whole. */
    let historyKeys: readonly string[] | null = null;
    /** The recording keys of the songs played since [kept], when only they are read. */
    let addedKeys: readonly string[] = [];
    /** The rows of the songs played since [kept], when only they are read. */
    let played: {
      readonly ids: readonly number[];
      readonly songs: readonly MixPlayTotal[];
      readonly credits: readonly CreditRow[];
    } | null = null;
    let songTotals: readonly MixPlayTotal[] = kept?.songTotals ?? [];
    let credits: readonly CreditRow[] = kept?.credits ?? [];
    let streamedPlays: readonly MixStreamedPlays[] = kept?.streamedPlays ?? [];
    if (plays === true) {
      yield* between;
      historyKeys = yield* store.mixPlayedRecordingKeys;
      // Each song's counted plays, summed by SQLite as the history walk summed them.
      yield* between;
      songTotals = yield* store.mixPlayTotals(now);
      yield* between;
      credits = yield* store.mixCredits;
      // Streamed plays, from their kept per-video totals.
      yield* between;
      streamedPlays = yield* store.mixStreamedPlays;
    } else if (plays !== false && plays.length > 0) {
      // A Library song's plays only add to its own rows; a streamed play names no song.
      yield* between;
      addedKeys = yield* store.mixPlayedRecordingKeysOf(plays);
      yield* between;
      const totals = yield* store.mixPlayTotalsOf(now, plays);
      songTotals = yield* runSteps(
        replacedSteps(songTotals, plays, totals, (row) => row.trackId),
        between,
      );
      yield* between;
      const fresh = yield* store.mixCreditsOf(plays);
      credits = yield* runSteps(
        replacedSteps(credits, plays, fresh, (row) => row.id),
        between,
      );
      played = { ids: plays, songs: totals, credits: fresh };
    }
    // A streamed song's play: only the streamed plays' totals changed (#1588).
    if (plays !== true && streamedPlaysStale) {
      yield* between;
      streamedPlays = yield* store.mixStreamedPlays;
    }
    let streamed: readonly StreamedSong[] = kept?.streamed ?? [];
    if (streamedStale) {
      yield* between;
      streamed = yield* store.mixStreamed;
    }
    let playlisted: readonly MixPlaylistedRow[] = kept?.playlisted ?? [];
    let playlistedEntries = kept?.playlistedEntries ?? [];
    if (playlists === true || (playlists !== false && playlists.length > 0)) {
      yield* between;
      if (playlists === true) playlisted = yield* store.mixPlaylistedRowsOf(null);
      else {
        const fresh = yield* store.mixPlaylistedRowsOf(playlists);
        const edited = new Set(playlists);
        playlisted = yield* runSteps(
          mergedSteps(
            playlisted,
            fresh,
            (row) => edited.has(row.playlistId),
            (row) => row.id,
          ),
          between,
        );
      }
      playlistedEntries = yield* runSteps(
        mapSteps(playlisted, (row) => row.entry),
        between,
      );
    }
    return {
      rows: {
        songs,
        artists,
        songTotals,
        credits,
        streamedPlays,
        streamed,
        playlisted,
        playlistedEntries,
      },
      historyKeys,
      addedKeys,
      played,
    };
  });

/** The top artists of a read, as mixes seed by them. */
const seedArtists = (
  ranked: readonly MixCreditedArtist[],
  artistById: ReadonlyMap<number, ArtistRow>,
): PlayedSeedArtist[] =>
  ranked.flatMap((total): PlayedSeedArtist[] => {
    if (typeof total.id === "string")
      return total.name === undefined
        ? []
        : [{ id: total.id, name: total.name, countedPlays: total.countedPlays }];
    const artist = artistById.get(total.id);
    return artist === undefined
      ? []
      : [{ id: artist.id, name: artist.name, countedPlays: total.countedPlays }];
  });

/**
 * A mix build's inputs: read from scratch without [kept], else [kept] with
 * the sources [stale] names read again, and only what's made of them made again.
 */
export const readMixInputsAfter = (
  store: MixInputReads,
  between: Turn,
  now: number,
  kept: KeptMixInputRead | null,
  stale: MixInputsStale,
) =>
  Effect.gen(function* () {
    const from = kept === null ? MIX_INPUTS_STALE : stale;
    const {
      rows,
      historyKeys,
      addedKeys,
      played: playedRows,
    } = yield* readRows(store, between, now, kept, stale);
    const { songs, artists, songTotals } = rows;
    let byId = kept?.byId ?? new Map<number, MixSong>();
    let artistById = kept?.artistById ?? new Map<number, ArtistRow>();
    let inLibrary = kept?.inLibrary;
    if (from.tracks || inLibrary === undefined) {
      const songsById = new Map<number, MixSong>();
      yield* runSteps(
        mapSteps(songs, (song) => {
          songsById.set(song.id, song);
        }),
        between,
      );
      byId = songsById;
      const artistsById = new Map<number, ArtistRow>();
      yield* runSteps(
        mapSteps(artists, (artist) => {
          artistsById.set(artist.id, artist);
        }),
        between,
      );
      artistById = artistsById;
      inLibrary = yield* runSteps(libraryFinderSteps(songs), between);
    }
    // Whether the plays were read again: whole, or the songs played.
    const playsRead = historyKeys !== null || playedRows !== null;
    // The Library artists' plays: a play adds to those of the songs it played (#1588).
    const artistTotals =
      kept !== null && !playsRead
        ? kept.artistTotals
        : yield* runSteps(
            mixArtistTotalsSteps(
              songTotals,
              rows.credits,
              kept?.artistTotals ?? null,
              playedRows ?? undefined,
            ),
            between,
          );
    // Streamed plays, from their kept per-video totals: known by video and recording key, and
    // credited as Stats credits them (`playedEntityTotals`). Made again when read again.
    const streamedRead = kept === null || from.plays === true || from.tracks || from.streamedPlays;
    // Credits as the Library writes them, read only for songs it doesn't have.
    let creditNames = from.tracks ? null : (kept?.creditNames ?? null);
    let streamedArtists = from.tracks ? null : (kept?.streamedArtists ?? null);
    let streamedTotals = kept?.streamedTotals;
    if (streamedRead || streamedTotals === undefined) {
      if (streamedArtists === null && streamedRowsNeedArtists(rows.streamedPlays)) {
        if (creditNames === null) {
          yield* between;
          creditNames = yield* store.mixCreditNames;
        }
        const resolver = yield* runSteps(
          streamedCreditResolverSteps({ artists, albums: [], credits: creditNames }),
          between,
        );
        streamedArtists = streamedArtistsMemo(resolver.resolve);
      }
      streamedTotals = yield* runSteps(
        mixStreamedTotalsSteps(rows.streamedPlays, streamedArtists),
        between,
      );
    }
    const streamedSongs = streamedTotals.songs;
    /** A Library song's totals with its streamed plays, or undefined when it isn't the Library's. */
    const songPlays = (id: number, total: MixPlayTotal | undefined): PlayTotals | undefined => {
      const song = byId.get(id);
      const more = streamedSongs.get(id);
      if (song === undefined || (total === undefined && more === undefined)) return undefined;
      return {
        id,
        sortKey: song.titleSort,
        countedPlays: (total?.countedPlays ?? 0) + (more?.countedPlays ?? 0),
        listenedMs: (total?.listenedMs ?? 0) + (more?.listenedMs ?? 0),
        latestPlayAt: Math.max(total?.latestPlayAt ?? -Infinity, more?.latestPlayAt ?? -Infinity),
      };
    };
    let plays: readonly PlayTotals[];
    let topArtists: readonly PlayedSeedArtist[];
    if (kept !== null && !playsRead && !streamedRead) {
      plays = kept.indexes.plays;
      topArtists = kept.indexes.topArtists;
    } else {
      if (kept !== null && playedRows !== null && !streamedRead) {
        // Only the songs played: their entries replaced, the rest kept.
        const ids = [...new Set(playedRows.ids)].sort((a, b) => a - b);
        const totalOf = new Map(playedRows.songs.map((row) => [row.trackId, row]));
        const fresh = ids.flatMap((id) => {
          const total = songPlays(id, totalOf.get(id));
          return total === undefined ? [] : [total];
        });
        plays = yield* runSteps(
          replacedSteps(kept.indexes.plays, ids, fresh, (row) => row.id),
          between,
        );
      } else {
        const totals = new Map<number, PlayTotals>();
        yield* runSteps(
          (function* () {
            for (const row of songTotals) {
              const total = songPlays(row.trackId, row);
              if (total !== undefined) totals.set(row.trackId, total);
              yield;
            }
            for (const id of streamedSongs.keys()) {
              const total = totals.has(id) ? undefined : songPlays(id, undefined);
              if (total !== undefined) totals.set(id, total);
              yield;
            }
          })(),
          between,
        );
        plays = yield* runSteps(
          sortSteps([...totals.values()], (a, b) => a.id - b.id),
          between,
        );
      }
      const ranked = yield* runSteps(
        mixCreditedArtistsSteps(artistTotals.artists, streamedTotals.artists, 20),
        between,
      );
      topArtists = seedArtists(ranked, artistById);
    }
    // What the owner knows: each part made again only when its rows were read again.
    let played: KeptPlayedFinder;
    if (kept !== null && historyKeys === null) {
      // The keys of the songs played since, and of the streamed plays when read again (a play
      // only adds a row or adds to one), added to the finder kept.
      played = kept.played;
      for (const key of addedKeys) played.add(key);
      if (from.streamedPlays) {
        const grown = played;
        yield* runSteps(
          mapSteps(streamedTotals.keys, (key) => grown.add(key)),
          between,
        );
      }
    } else {
      const keys = new Set<string>();
      const streamedKeys = streamedTotals.keys;
      yield* runSteps(
        (function* () {
          for (const key of historyKeys ?? []) {
            keys.add(key);
            yield;
          }
          for (const key of streamedKeys) {
            keys.add(key);
            yield;
          }
        })(),
        between,
      );
      played = yield* runSteps(keptPlayedFinderSteps(kept?.played ?? null, keys), between);
    }
    const videosRead =
      from.plays === true || from.playlists !== false || from.streamed || from.streamedPlays;
    const videos =
      kept !== null && !videosRead
        ? kept.videos
        : yield* runSteps(
            mixKnownVideosSteps({
              streamed: rows.streamed,
              streamedPlays: streamedTotals.streamedPlays,
              playlisted: rows.playlistedEntries,
            }),
            between,
          );
    const nonD =
      kept !== null && !videosRead && !from.tracks
        ? kept.nonD
        : yield* runSteps(mixKnownNonDSteps(inLibrary, videos), between);
    const known = mixKnownSongsOf({ inLibrary, played: played.played, videos, nonD });
    // Where the first mix build keeps the familiar shares' index by artist (#1586): a read
    // makes none, and a later build rebuilds only the parts whose rows were read again.
    const pool = kept?.indexes.pool ?? mixPoolKeep();
    const read: KeptMixInputRead = {
      indexes: { songs, artists, plays, known, topArtists, pool },
      ...rows,
      byId,
      artistById,
      creditNames,
      streamedArtists,
      artistTotals,
      streamedTotals,
      inLibrary,
      played,
      videos,
      nonD,
    };
    return read;
  });

/** A mix build's inputs, read from scratch. */
export const readMixInputs = (store: MixInputReads, between: Turn, now: number) =>
  Effect.map(
    readMixInputsAfter(store, between, now, null, MIX_INPUTS_STALE),
    (read): MixIndexes => read.indexes,
  );

/**
 * A mix build's inputs kept between reads (#1553): [change] counts each
 * Library write, and [read] reads again only the sources written since the
 * last read, keeping the rest; with none written, it reads nothing. A read
 * that fails or is cancelled gives its writes back to the next one, which
 * waits for it to end: a cancelled read can end after a new one is asked for.
 */
export const createKeptMixInputs = () => {
  let kept: KeptMixInputRead | null = null;
  let stale: MixInputsStale = MIX_INPUTS_KEPT;
  const reading = Semaphore.makeUnsafe(1);
  return {
    change: (change: LibraryChange): void => {
      stale = mixInputsAfter(stale, change);
    },
    read: (
      store: MixInputReads,
      between: Turn,
      now: number,
    ): Effect.Effect<MixIndexes, unknown, BackgroundWorkName> =>
      Semaphore.withPermit(
        reading,
        Effect.suspend(() => {
          const from = kept;
          const taken = stale;
          if (from !== null && mixInputsKept(taken)) return Effect.succeed(from.indexes);
          stale = MIX_INPUTS_KEPT;
          return readMixInputsAfter(store, between, now, from, taken).pipe(
            Effect.onExit((exit) =>
              Effect.sync(() => {
                if (exit._tag === "Success") kept = exit.value;
                else stale = mixInputsJoined(stale, taken);
              }),
            ),
            Effect.map((read) => read.indexes),
          );
        }),
      ),
  };
};
