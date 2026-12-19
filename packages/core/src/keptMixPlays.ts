/**
 * Home's mix inputs after a play (#1588, finishing #1553): what a play changed, updated in
 * place of every total summed again. A Library song's play adds its new plays to the artists
 * it credits, a recording key grows the played finder, and the streamed plays' credits are
 * resolved once per video for as long as the Library's artists stand. Each part gives what a
 * read from scratch gives.
 */
import { growingPlayedFinder } from "./discoverMixes.ts";
import type { StreamedPlays } from "./mixKnownSongs.ts";
import type { MixKnownPlayed } from "./mixKnownSongs.ts";
import { sortKey } from "./library.ts";
import type { EntityPlayTotals, PlayTotals } from "./stats.ts";
import { topEntityPlaysSteps } from "./stats.ts";
import type { PlayedArtistKey, StreamedSongCredits } from "./streamedCredits.ts";
import type { YtAlbumSong } from "./ytDiscover.ts";

/** The played finder of a kept read: grown by the keys a play adds, built again when keys go. */
export interface KeptPlayedFinder {
  readonly played: MixKnownPlayed;
  /** Every recording key it finds by. */
  readonly keys: ReadonlySet<string>;
  /** Files one more key (each once). */
  readonly add: (key: string) => void;
}

/**
 * The played finder over [keys], every recording key played: [kept] grown by those it lacks
 * when it holds none [keys] has lost (a key per step), else one built anew.
 */
export function* keptPlayedFinderSteps(
  kept: KeptPlayedFinder | null,
  keys: Iterable<string>,
): Generator<void, KeptPlayedFinder> {
  const all = keys instanceof Set ? (keys as ReadonlySet<string>) : new Set(keys);
  if (kept !== null) {
    let held = true;
    for (const key of kept.keys) {
      yield;
      if (!all.has(key)) {
        held = false;
        break;
      }
    }
    if (held) {
      for (const key of all) {
        yield;
        kept.add(key);
      }
      return kept;
    }
  }
  const finder = growingPlayedFinder();
  for (const key of all) {
    yield;
    finder.add(key);
  }
  return finder;
}

/** A Library song's counted plays, as SQLite sums them (`mixPlayTotals`). */
export interface MixSongPlays {
  readonly trackId: number;
  readonly countedPlays: number;
  readonly listenedMs: number;
  readonly latestPlayAt: number;
}

/** A played song's artists as read: a JSON array of [artist id, sort key], credit order. */
export interface MixSongCredits {
  readonly id: number;
  readonly credits: string;
}

type Credit = readonly [number, string];

/** Each Library artist's totals over its songs' counted plays, and what they were summed from. */
export interface MixArtistTotals {
  /** By artist id, as a sum over every played song gives them. */
  readonly artists: ReadonlyMap<number, PlayTotals>;
  /** The plays and credits summed, by song id (owned by the totals: updated with them). */
  readonly songs: ReadonlyMap<number, MixSongPlays>;
  readonly credits: ReadonlyMap<
    number,
    { readonly raw: string; readonly parsed: readonly Credit[] }
  >;
}

const addPlays = (
  artists: Map<number, PlayTotals>,
  id: number,
  key: string,
  plays: MixSongPlays,
  times: number,
): void => {
  const previous = artists.get(id);
  artists.set(id, {
    id,
    sortKey: key,
    countedPlays: (previous?.countedPlays ?? 0) + plays.countedPlays * times,
    listenedMs: (previous?.listenedMs ?? 0) + plays.listenedMs * times,
    latestPlayAt: Math.max(previous?.latestPlayAt ?? -Infinity, plays.latestPlayAt),
  });
};

/** How many times each artist is credited in [credits], with the key it is credited by. */
const timesCredited = (credits: readonly Credit[]) => {
  const times = new Map<number, { key: string; times: number }>();
  for (const [id, key] of credits) times.set(id, { key, times: (times.get(id)?.times ?? 0) + 1 });
  return times;
};

/**
 * The plays a song added since [before] to the artists it credits, or null when a sum from
 * scratch must do (its plays or an artist's credit went away, its latest play moved back).
 */
const addedPlays = (
  before: MixSongPlays | undefined,
  beforeCredits: readonly Credit[],
  after: MixSongPlays | undefined,
  afterCredits: readonly Credit[],
) => {
  if (after === undefined) return before === undefined ? [] : null;
  const was = before === undefined ? new Map() : timesCredited(beforeCredits);
  const now = timesCredited(afterCredits);
  if (
    before !== undefined &&
    (after.countedPlays < before.countedPlays ||
      after.listenedMs < before.listenedMs ||
      after.latestPlayAt < before.latestPlayAt)
  )
    return null;
  const added: { id: number; key: string; plays: MixSongPlays; times: number }[] = [];
  for (const [id, { times }] of was) if ((now.get(id)?.times ?? 0) < times) return null;
  for (const [id, { key, times }] of now) {
    const old = was.get(id)?.times ?? 0;
    // The song's plays as they were, times the credits it had, are already summed.
    if (old > 0 && before !== undefined) {
      added.push({
        id,
        key,
        plays: {
          trackId: after.trackId,
          countedPlays: after.countedPlays * times - before.countedPlays * old,
          listenedMs: after.listenedMs * times - before.listenedMs * old,
          latestPlayAt: after.latestPlayAt,
        },
        times: 1,
      });
    } else added.push({ id, key, plays: after, times });
  }
  return added;
};

const parse = (raw: string): readonly Credit[] => JSON.parse(raw) as Credit[];

/**
 * Each artist's totals over [songs]' plays (ascending by song) and their [credits]: summed from
 * scratch without [kept]; else [kept] with only the songs whose rows changed (those
 * [changed] names, with their rows, or every row compared) added to, a step per row compared. A song whose plays or
 * credits went away has every song summed again. [kept] is updated in place, its songs and
 * artists together, so a read that fails after it still holds totals that match.
 */
export function* mixArtistTotalsSteps(
  songs: readonly MixSongPlays[],
  credits: readonly MixSongCredits[],
  kept: MixArtistTotals | null,
  changed?: {
    readonly ids: readonly number[];
    /** The rows of [ids] among [songs] and [credits], as read again. */
    readonly songs: readonly MixSongPlays[];
    readonly credits: readonly MixSongCredits[];
  },
): Generator<void, MixArtistTotals> {
  if (kept !== null) {
    const keptSongs = kept.songs as Map<number, MixSongPlays>;
    const keptCredits = kept.credits as Map<number, { raw: string; parsed: readonly Credit[] }>;
    const freshSongs = new Map<number, MixSongPlays>();
    const freshCredits = new Map<number, string>();
    let ids: readonly number[];
    if (changed !== undefined) {
      for (const row of changed.songs) freshSongs.set(row.trackId, row);
      for (const row of changed.credits) freshCredits.set(row.id, row.credits);
      ids = changed.ids;
    } else {
      // Every row compared: a song left out of [songs] or [credits] went away.
      const differ: number[] = [];
      let held = 0;
      for (const row of songs) {
        yield;
        const before = keptSongs.get(row.trackId);
        if (before !== undefined) held++;
        if (
          before === undefined ||
          before.countedPlays !== row.countedPlays ||
          before.listenedMs !== row.listenedMs ||
          before.latestPlayAt !== row.latestPlayAt
        ) {
          differ.push(row.trackId);
          freshSongs.set(row.trackId, row);
        }
      }
      let heldCredits = 0;
      for (const row of credits) {
        yield;
        const before = keptCredits.get(row.id);
        if (before !== undefined) heldCredits++;
        if (before?.raw !== row.credits) {
          differ.push(row.id);
          freshCredits.set(row.id, row.credits);
        }
      }
      if (held !== keptSongs.size || heldCredits !== keptCredits.size)
        return yield* summedSteps(songs, credits, kept);
      ids = differ;
      for (const id of differ) {
        const song = keptSongs.get(id);
        if (!freshSongs.has(id) && song !== undefined) freshSongs.set(id, song);
        const credit = keptCredits.get(id);
        if (!freshCredits.has(id) && credit !== undefined) freshCredits.set(id, credit.raw);
      }
    }
    const updates: {
      id: number;
      song: MixSongPlays | undefined;
      credit: { raw: string; parsed: readonly Credit[] } | undefined;
      added: NonNullable<ReturnType<typeof addedPlays>>;
    }[] = [];
    for (const id of new Set(ids)) {
      yield;
      const credit = freshCredits.get(id);
      const parsed = credit === undefined ? [] : parse(credit);
      const added = addedPlays(
        keptSongs.get(id),
        keptCredits.get(id)?.parsed ?? [],
        freshSongs.get(id),
        parsed,
      );
      if (added === null || (credit === undefined && keptCredits.has(id)))
        return yield* summedSteps(songs, credits, kept);
      updates.push({
        id,
        song: freshSongs.get(id),
        credit: credit === undefined ? undefined : { raw: credit, parsed },
        added,
      });
    }
    // Applied in one go, songs and artists together.
    const artists = kept.artists as Map<number, PlayTotals>;
    for (const { id, song, credit, added } of updates) {
      if (song !== undefined) keptSongs.set(id, song);
      if (credit !== undefined) keptCredits.set(id, credit);
      for (const plays of added) addPlays(artists, plays.id, plays.key, plays.plays, plays.times);
    }
    return kept;
  }
  return yield* summedSteps(songs, credits, null);
}

/** Every artist's totals summed from scratch, each credit parsed once ([kept]'s reused). */
function* summedSteps(
  songs: readonly MixSongPlays[],
  credits: readonly MixSongCredits[],
  kept: MixArtistTotals | null,
): Generator<void, MixArtistTotals> {
  const bySong = new Map<number, MixSongPlays>();
  for (const row of songs) {
    bySong.set(row.trackId, row);
    yield;
  }
  const parsedCredits = new Map<number, { raw: string; parsed: readonly Credit[] }>();
  const artists = new Map<number, PlayTotals>();
  for (const row of credits) {
    yield;
    const before = kept?.credits.get(row.id);
    const parsed = before?.raw === row.credits ? before.parsed : parse(row.credits);
    parsedCredits.set(row.id, { raw: row.credits, parsed });
    const total = bySong.get(row.id);
    if (total === undefined) continue;
    for (const [id, key] of parsed) addPlays(artists, id, key, total, 1);
  }
  return { artists, songs: bySong, credits: parsedCredits };
}

/** A video's kept streamed plays under one recording key, as the mix inputs read them. */
export interface MixStreamedRow {
  readonly videoId: string;
  readonly recordingKey: string | null;
  /** The Library file its song shows as, or null. */
  readonly trackId: number | null;
  /**
   * The Library artists ([id, sort]) its song's own credit names, credit order: a file's, or
   * those a song with no file left keeps. None for a streamed song with no file: [song]'s are
   * resolved.
   */
  readonly credits: readonly (readonly [number, string])[];
  readonly plays: number;
  readonly countedPlays: number;
  readonly countedListenedMs: number;
  readonly latestPlayAt: number;
  readonly firstPlayedAt: number;
  readonly song: YtAlbumSong | null;
}

/** An artist's streamed totals; an online one (`artist:<name>`) keeps the name it was last credited by. */
export type MixCreditedArtist = EntityPlayTotals & { readonly name?: string };

/** What the streamed plays add to Home's mix inputs, kept until they are read again. */
export interface MixStreamedTotals {
  /** The streamed songs a play kept, for the known songs. */
  readonly streamedPlays: readonly StreamedPlays[];
  /** Every recording key of the streamed plays, each once, in their order. */
  readonly keys: readonly string[];
  /** The counted streamed plays of each Library song, by song id. */
  readonly songs: ReadonlyMap<
    number,
    { readonly countedPlays: number; readonly listenedMs: number; readonly latestPlayAt: number }
  >;
  /** The counted streamed plays of each artist, as Stats credits them. */
  readonly artists: ReadonlyMap<number | string, MixCreditedArtist>;
}

/** Whether a row's song has a credit of its own: a file, or one a song with no file kept. */
const ownCredit = (row: MixStreamedRow): boolean => row.trackId !== null || row.credits.length > 0;

/** Whether [rows]' counted plays credit a streamed song with no credit of its own: they need its artists. */
export const streamedRowsNeedArtists = (rows: readonly MixStreamedRow[]): boolean =>
  rows.some((row) => row.countedPlays > 0 && !ownCredit(row) && row.song !== null);

/**
 * The streamed plays' part of the mix inputs: their songs, their recording keys, and their
 * counted plays credited to Library songs and to artists ([artistsOf] a streamed song's, as
 * `streamedCredits` resolves them; null when no row needs it). A step per row.
 */
export function* mixStreamedTotalsSteps(
  rows: readonly MixStreamedRow[],
  artistsOf: ((song: YtAlbumSong) => readonly PlayedArtistKey[]) | null,
): Generator<void, MixStreamedTotals> {
  const streamedPlays: StreamedPlays[] = [];
  const keys = new Set<string>();
  const songs = new Map<
    number,
    { countedPlays: number; listenedMs: number; latestPlayAt: number }
  >();
  const artists = new Map<number | string, MixCreditedArtist>();
  const credit = (id: number | string, key: string, row: MixStreamedRow, name?: string): void => {
    const previous = artists.get(id);
    artists.set(id, {
      id,
      ...(name === undefined ? {} : { name }),
      sortKey: key,
      countedPlays: (previous?.countedPlays ?? 0) + row.countedPlays,
      listenedMs: (previous?.listenedMs ?? 0) + row.countedListenedMs,
      latestPlayAt: Math.max(previous?.latestPlayAt ?? 0, row.latestPlayAt),
    });
  };
  for (const row of rows) {
    yield;
    if (row.recordingKey !== null) keys.add(row.recordingKey);
    if (row.song !== null)
      streamedPlays.push({
        song: row.song,
        recordingKey: row.recordingKey,
        plays: row.plays,
        firstPlayedAt: row.firstPlayedAt,
        inLibrary: row.trackId !== null,
      });
    if (row.countedPlays <= 0) continue;
    if (row.trackId !== null) {
      const previous = songs.get(row.trackId);
      songs.set(row.trackId, {
        countedPlays: (previous?.countedPlays ?? 0) + row.countedPlays,
        listenedMs: (previous?.listenedMs ?? 0) + row.countedListenedMs,
        latestPlayAt: Math.max(previous?.latestPlayAt ?? -Infinity, row.latestPlayAt),
      });
    }
    if (ownCredit(row)) for (const [id, key] of row.credits) credit(id, key, row);
    else if (row.song !== null && artistsOf !== null)
      for (const artist of artistsOf(row.song))
        credit(artist.id, sortKey(artist.name), row, artist.name);
  }
  return { streamedPlays, keys: [...keys], songs, artists };
}

/**
 * The [limit] artists played most, Library and streamed plays together: an artist with both
 * has its streamed plays added to its Library ones, and the streamed credit's name and key.
 */
export function* mixCreditedArtistsSteps(
  library: ReadonlyMap<number, PlayTotals>,
  streamed: ReadonlyMap<number | string, MixCreditedArtist>,
  limit: number,
): Generator<void, MixCreditedArtist[]> {
  function* all(): Generator<MixCreditedArtist> {
    for (const [id, totals] of library) {
      const more = streamed.get(id);
      yield more === undefined
        ? totals
        : {
            ...more,
            countedPlays: totals.countedPlays + more.countedPlays,
            listenedMs: totals.listenedMs + more.listenedMs,
            latestPlayAt: Math.max(totals.latestPlayAt, more.latestPlayAt),
          };
    }
    for (const [id, more] of streamed) if (typeof id === "string" || !library.has(id)) yield more;
  }
  return yield* topEntityPlaysSteps(all(), limit);
}

/**
 * [resolve]'s artists of a streamed song, remembered by video while its credit stays the same:
 * for the life of the resolver, which the Library's artists and credits make.
 */
export const streamedArtistsMemo = (
  resolve: (song: YtAlbumSong) => StreamedSongCredits,
): ((song: YtAlbumSong) => readonly PlayedArtistKey[]) => {
  const known = new Map<
    string,
    { readonly credit: readonly string[]; readonly artists: readonly PlayedArtistKey[] }
  >();
  return (song) => {
    const hit = known.get(song.videoId);
    if (
      hit !== undefined &&
      hit.credit.length === song.artists.length &&
      hit.credit.every((name, i) => name === song.artists[i])
    )
      return hit.artists;
    const artists = resolve(song).artists;
    known.set(song.videoId, { credit: [...song.artists], artists });
    return artists;
  };
};
