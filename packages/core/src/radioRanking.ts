/** Shared radio ranking for Magic Queue, mixes and playlist suggestions. */
import { artistNeighbourhood, type ArtistGraph } from "./artistGraph.ts";
import { catalogSeedKey } from "./candidateCatalog.ts";
import { finishSteps, sortSteps } from "./buildSteps.ts";
import { isDisliked, NO_DISLIKES, type DislikedSongs } from "./dislikes.ts";
import type { GenreProfile, GenreProfileOf } from "./genreAffinity.ts";
import { genreFit, keptOutAsNoise, type GenreFit } from "./genreFit.ts";
import {
  countedMagicSignals,
  magicArtistKey,
  magicYtSong,
  streamGenreKeys,
  type MagicSong,
  type MagicSignal,
  type StreamGenres,
} from "./magicQueue.ts";
import { jamTurnMatch } from "./jamTaste.ts";
import type { MixSliderStep } from "./mixSliders.ts";
import { popularityLean } from "./radioPopularity.ts";
import { tasteWeight, type TasteProfile } from "./tasteProfile.ts";
import type { YtAlbumSong } from "./ytDiscover.ts";
import { hasVersionNote, recordingMatches, recordingMatchTitle, ytTrackId } from "./ytMusic.ts";

/** One radio's songs in playback order; append continuations to the same page. */
export interface RadioRankingPage {
  readonly id: string;
  readonly artists: readonly string[];
  readonly songs: readonly YtAlbumSong[];
}

/** A radio's songs its session's family allows, and those of them that aren't videos. */
interface AllowedRadio extends RadioRankingPage {
  readonly audio: readonly YtAlbumSong[];
}

export const isRadioAudio = (song: YtAlbumSong): boolean =>
  !("video" in song && song.video === true);

/** The songs of the radios [read] has that [allowed] keeps, a song per step (#1448). */
export function* magicRadioPagesSteps(
  read: readonly {
    readonly seed: Pick<RadioRankingPage, "id" | "artists">;
    readonly page: Pick<RadioRankingPage, "songs"> | null;
  }[],
  releases: readonly YtAlbumSong[],
  allowed: (id: string, songArtists: readonly string[]) => boolean,
): Generator<void, AllowedRadio[]> {
  const radios: AllowedRadio[] = [];
  for (const { seed, page } of read) {
    if (page === null) continue;
    const songs: YtAlbumSong[] = [];
    const audio: YtAlbumSong[] = [];
    const names = new Set(seed.artists.map(catalogSeedKey));
    const seen = new Set<string>();
    for (const song of page.songs) {
      yield;
      if (!allowed(seed.id, song.artists)) continue;
      songs.push(song);
      if (releases.length > 0) seen.add(song.videoId);
      if (!isRadioAudio(song)) continue;
      audio.push(song);
      if (releases.length > 0) {
        for (const name of song.artists) names.add(catalogSeedKey(name));
      }
    }
    // Keep the actual radio order. Only its artists can add songs to the tail.
    names.delete(null);
    for (const song of releases) {
      yield;
      if (seen.has(song.videoId) || !song.artists.some((name) => names.has(catalogSeedKey(name))))
        continue;
      if (!allowed(seed.id, song.artists)) continue;
      songs.push(song);
      audio.push(song);
    }
    radios.push({ id: seed.id, artists: seed.artists, songs, audio });
  }
  return radios;
}

export interface RadioRankingSeed {
  readonly artists: readonly string[];
  readonly profile?: GenreProfile | null;
}
export interface RadioRankingSources {
  readonly pages: readonly RadioRankingPage[];
  readonly profileOf?: GenreProfileOf;
  readonly graph?: ArtistGraph | null;
  readonly taste?: TasteProfile | null;
  readonly signals?: readonly MagicSignal[];
  /** Fraction from 0 to 1; e.g. 1 - 0.5 ** distinctRadioCount. */
  readonly popularityOf?: (videoId: string) => number;
  /**
   * Playable Library songs. Several rankings with the same seed, graph, taste,
   * genres and signals pass them prepared once (`radioRankingLibrary`), so none
   * weighs the Library again (#1584).
   */
  readonly library?: readonly MagicSong[] | RadioRankingLibrary;
  /** Resolve radio recordings with libraryFinder; return null for a song without a local file. */
  readonly inLibrary?: (song: YtAlbumSong) => MagicSong | null;
  /**
   * What the device knows of a radio song's genre by its video (`magicYtSong`): a stream with a
   * genre of its own, or a hint, is weighed by it as a Library song is. Absent, none is known.
   */
  readonly streamGenresOf?: (videoId: string) => StreamGenres | null | undefined;
  /**
   * The disliked songs (`dislikes.ts`): none is ranked, whether the radio or
   * the Library brought it. Every caller that picks songs on its own passes them.
   */
  readonly disliked?: DislikedSongs;
}

/** A session signal's weight in a ranking. */
const SIGNAL_DELTA: Readonly<Record<MagicSignal["kind"], number>> = {
  skip: -3,
  removed: -3,
  favorite: 3,
  download: 2,
  playedThrough: 1,
  added: 1,
};

/**
 * Session signals by the song and by each artist they name, so a candidate
 * looks up its own instead of going through every signal (#1584). A signal
 * counts once for a candidate, whether its song, an artist or both match.
 */
interface SignalIndex {
  readonly bySong: ReadonlyMap<string, readonly number[]>;
  readonly byArtist: ReadonlyMap<string, readonly number[]>;
  readonly deltas: readonly number[];
  /** The songs a "removed" signal names: none is ranked. */
  readonly removed: ReadonlySet<string>;
}

const signalIndex = (taught: readonly MagicSignal[]): SignalIndex => {
  const signals = countedMagicSignals(taught);
  const bySong = new Map<string, number[]>();
  const byArtist = new Map<string, number[]>();
  const removed = new Set<string>();
  const push = (map: Map<string, number[]>, key: string, index: number): void => {
    const list = map.get(key);
    if (list === undefined) map.set(key, [index]);
    else if (list.at(-1) !== index) list.push(index);
  };
  signals.forEach((signal, index) => {
    if (signal.kind === "removed") removed.add(signal.song.trackId);
    push(bySong, signal.song.trackId, index);
    for (const name of signal.song.artists) push(byArtist, name, index);
  });
  return { bySong, byArtist, deltas: signals.map((signal) => SIGNAL_DELTA[signal.kind]), removed };
};

/** The summed weight of the signals on [trackId] or any of [artists]. */
const signalWeight = (index: SignalIndex, trackId: string, artists: readonly string[]): number => {
  if (index.deltas.length === 0) return 0;
  const song = index.bySong.get(trackId);
  let matched: Set<number> | null = null;
  for (const name of artists) {
    const found = index.byArtist.get(name);
    if (found === undefined) continue;
    matched ??= new Set(song);
    for (const at of found) matched.add(at);
  }
  let sum = 0;
  for (const at of matched ?? song ?? []) sum += index.deltas[at]!;
  return sum;
};

/** A Library song as every ranking of a batch weighs it, before its options. */
interface PreparedLibrarySong {
  readonly song: MagicSong;
  /** By a seed artist or one of their graph neighbours. */
  readonly near: boolean;
}

/** A Library song's weights before its options, taken when a ranking first keeps it. */
interface LibraryWeights {
  readonly fit: GenreFit;
  /** The signals' summed weight, unclamped. */
  readonly session: number;
  readonly taste: number;
}

/**
 * The Library half of a ranking, prepared by `radioRankingLibrary` for a
 * seed and its sources; pass it as `RadioRankingSources.library` with the
 * same seed, taste, genres and signals.
 */
export interface RadioRankingLibrary {
  readonly songs: readonly PreparedLibrarySong[];
  /** The [songs] near the seed, the only ones a ranking without the Library fallback goes through. */
  readonly near: readonly PreparedLibrarySong[];
  readonly signals: SignalIndex;
  /**
   * [song]'s weights, taken once whichever ranking asks first: most Library
   * songs are far from the seed and no ranking without the Library fallback
   * weighs them.
   */
  readonly weigh: (song: PreparedLibrarySong) => LibraryWeights;
}

const tasteOf = (taste: TasteProfile | null | undefined, song: MagicSong): number =>
  taste == null ? 0 : Math.log2(tasteWeight(taste, song)) / 2;

/** The sources a Library half is prepared from: a ranking's, without its radios. */
export type RadioRankingLibrarySources = Omit<RadioRankingSources, "pages" | "library"> & {
  readonly library?: readonly MagicSong[];
};

/** `radioRankingLibrary`, a Library song per step, for a background slice. */
export function* radioRankingLibrarySteps(
  seed: RadioRankingSeed,
  sources: RadioRankingLibrarySources,
): Generator<void, RadioRankingLibrary> {
  const signals = signalIndex(sources.signals ?? []);
  const library = sources.library ?? [];
  const songs: PreparedLibrarySong[] = [];
  const near: PreparedLibrarySong[] = [];
  const profileOf = sources.profileOf ?? (() => null);
  const weights = new Map<PreparedLibrarySong, LibraryWeights>();
  const weigh = (entry: PreparedLibrarySong): LibraryWeights => {
    let found = weights.get(entry);
    if (found === undefined) {
      const { song } = entry;
      found = {
        fit: genreFit(seed.profile, profileOf, song, true, song.artists),
        session: signalWeight(signals, song.trackId, song.artists),
        taste: tasteOf(sources.taste, song),
      };
      weights.set(entry, found);
    }
    return found;
  };
  // No Library song to weigh: the seeds' neighbourhood isn't walked.
  if (library.length === 0) return { songs, near, signals, weigh };
  // Walked once for every ranking that takes this Library half.
  const close = new Set(seed.artists.map(magicArtistKey));
  if (sources.graph != null)
    for (const artist of artistNeighbourhood(sources.graph, seed.artists))
      close.add(magicArtistKey(artist.name));
  for (const song of library) {
    const entry = { song, near: song.artists.some((artist) => close.has(artist)) };
    songs.push(entry);
    if (entry.near) near.push(entry);
    yield;
  }
  return { songs, near, signals, weigh };
}

/**
 * The Library half of rankings that share [seed], its graph, taste, genres
 * and signals: each song's closeness to the seed, and its genre fit, signals
 * and taste once a ranking keeps it. Prepared once, it serves every ranking
 * of a Magic Queue batch.
 */
export const radioRankingLibrary = (
  seed: RadioRankingSeed,
  sources: RadioRankingLibrarySources,
): RadioRankingLibrary => finishSteps(radioRankingLibrarySteps(seed, sources));

const isPrepared = (
  library: readonly MagicSong[] | RadioRankingLibrary,
): library is RadioRankingLibrary => !Array.isArray(library);

export interface RadioRankingOptions {
  /** Other orbits uses Jam's strong-match threshold for the one profile it follows. */
  readonly preferOrbitMatches?: boolean;
  /** In the opening Magic Queue pool, confirmed stream mismatches fill only otherwise empty places. */
  readonly reserveStreamMismatches?: boolean;
  /** A continued queue without online radios also weighs the rest of the Library. */
  readonly libraryFallback?: boolean;
  readonly faithfulness?: MixSliderStep;
  readonly popularity?: MixSliderStep;
  /** Queue track ids already played, queued or explicitly excluded by the caller. */
  readonly exclude?: ReadonlySet<string>;
}
export interface RankedRadioSong extends MagicSong {
  readonly source: "stream" | "library";
  readonly song: YtAlbumSong | null;
  /** Best position across the supplied radios, zero-based. Null for Library additions. */
  readonly radio: { readonly id: string; readonly position: number } | null;
  readonly score: number;
  /** How its genre fits the seed's, as this ranking weighed it. */
  readonly genreFit?: GenreFit;
  /** The stream has no own genre or hint and relies on artist profiles. */
  readonly artistGenre?: true;
  /**
   * A file (or opted-in stream) of another genre at Same genres, Close or Balanced. A batch
   * takes it only for a place no other song fills (`completeMagicRadioBatch`).
   */
  readonly outOfGenre?: true;
  /**
   * Artist variety's limit on the song (`djVarietyCandidates`): the artist it counts by, and how
   * many songs of theirs a batch holds while any other song can take the place.
   */
  readonly artistShare?: ArtistShare;
}

export interface ArtistShare {
  readonly artist: string;
  readonly most: number;
  /** The limit of a selected artist in the same batch, whoever [artist] is. */
  readonly selectedMost: number;
}

/** How many songs a batch already holds of each artist Artist variety limits. */
export type ArtistCounts = Map<string, number>;

/** Counts [songs] towards their artists' shares in [counts]. */
export const countArtistShares = (
  counts: ArtistCounts,
  songs: readonly RankedRadioSong[],
): void => {
  for (const { artistShare } of songs)
    if (artistShare !== undefined)
      counts.set(artistShare.artist, (counts.get(artistShare.artist) ?? 0) + 1);
};

/** Whether [counts] leaves room for [song] in its artist's share. */
export const hasArtistRoom = (
  counts: ReadonlyMap<string, number>,
  { artistShare }: RankedRadioSong,
): boolean => artistShare === undefined || (counts.get(artistShare.artist) ?? 0) < artistShare.most;

/** The songs of [songs] a batch can hold within their artists' shares, whatever its size. */
export const songsWithinShares = (songs: readonly RankedRadioSong[]): RankedRadioSong[] =>
  takeWithinShares(songs, Infinity, new Map());

/**
 * The first [size] of [songs] their artists' shares leave room for beside [counts], in order:
 * artists the batch doesn't hold yet go before a second song by one it does. The songs taken
 * join [counts]. With no counts, the first [size] as they are.
 */
const takeWithinShares = (
  songs: readonly RankedRadioSong[],
  size: number,
  counts: ArtistCounts | null,
): RankedRadioSong[] => {
  if (counts === null) return songs.slice(0, size);
  const taken = new Set<RankedRadioSong>();
  for (const first of [true, false])
    for (const song of songs) {
      if (taken.size >= size) break;
      const share = song.artistShare;
      const held = share === undefined ? 0 : (counts.get(share.artist) ?? 0);
      if (taken.has(song) || held >= (first ? 1 : (share?.most ?? Infinity))) continue;
      taken.add(song);
      countArtistShares(counts, [song]);
    }
  return songs.filter((song) => taken.has(song));
};

/** Whether nothing known says [song] is a file of another genre (`RankedRadioSong.outOfGenre`). */
export const fitsGenre = (song: RankedRadioSong): boolean => song.outOfGenre !== true;

/**
 * Higher scores first, ties in input order, and the files of another genre after every other
 * song. Inputs are never mutated.
 */
export const rankRadioSongs = (
  seed: RadioRankingSeed,
  sources: RadioRankingSources,
  options: RadioRankingOptions = {},
): RankedRadioSong[] => finishSteps(rankRadioSongsSteps(seed, sources, options));

/** `rankRadioSongs`, with a resumable boundary per song, for a background slice (#1350). */
export function* rankRadioSongsSteps(
  seed: RadioRankingSeed,
  sources: RadioRankingSources,
  options: RadioRankingOptions = {},
): Generator<void, RankedRadioSong[]> {
  const ranked = new Map<string, RankedRadioSong>();
  // Kept apart, so the songs that fit rank as if these files weren't there.
  const outside = new Map<string, RankedRadioSong>();
  const profileOf = sources.profileOf ?? (() => null);
  const lean = popularityLean(options.popularity);
  const prepared =
    sources.library === undefined || isPrepared(sources.library)
      ? (sources.library ?? null)
      : yield* radioRankingLibrarySteps(seed, { ...sources, library: sources.library });
  const signals = prepared?.signals ?? signalIndex(sources.signals ?? []);
  const excluded = new Set(options.exclude);
  for (const trackId of signals.removed) excluded.add(trackId);
  const step = options.faithfulness ?? 3;
  const penaltyOf = (incompatible: boolean): number =>
    incompatible ? { 1: 8, 2: 8, 3: 5, 4: 2, 5: 0 }[step] : 0;
  /** Keeps [candidate] at [score] unless its track is kept at a higher one. */
  const keep = (
    candidate: RankedRadioSong,
    fit: GenreFit,
    score: number,
    reserveStream = false,
  ): void => {
    const left =
      fit === "differs" && step <= 3 && (candidate.source === "library" || reserveStream);
    const kept = left ? outside : ranked;
    const previous = kept.get(candidate.trackId);
    if (previous === undefined || score > previous.score)
      kept.set(candidate.trackId, {
        ...candidate,
        score,
        genreFit: fit,
        ...(left ? { outOfGenre: true } : null),
      });
  };
  for (const page of sources.pages) {
    for (const [position, song] of page.songs.entries()) {
      const local = sources.inLibrary?.(song) ?? null;
      const videoTrack = ytTrackId(song.videoId);
      if (local !== null && excluded.has(videoTrack)) excluded.add(local.trackId);
      yield;
      const known = local === null ? sources.streamGenresOf?.(song.videoId) : null;
      const knownKeys = streamGenreKeys(known);
      const candidate: RankedRadioSong = {
        ...(local ?? magicYtSong({ trackId: videoTrack, artists: song.artists }, profileOf, known)),
        source: local === null ? "stream" : "library",
        ...(local === null && knownKeys.genre === null && knownKeys.hint === null
          ? { artistGenre: true as const }
          : {}),
        song,
        radio: { id: page.id, position },
        score: 10 / (1 + position / 10),
      };
      if (excluded.has(candidate.trackId) || excluded.has(videoTrack)) continue;
      if (keptOutAsNoise(seed.profile, candidate)) continue;
      const fit = genreFit(
        seed.profile,
        profileOf,
        candidate,
        candidate.source === "library" || knownKeys.genre !== null || knownKeys.hint !== null,
        song.artists,
      );
      const incompatible = fit === "differs";
      const reserveStream = options.reserveStreamMismatches === true && knownKeys.genre !== null;
      if (incompatible && step === 1 && candidate.source === "stream" && !reserveStream) continue;
      const session = signalWeight(signals, candidate.trackId, candidate.artists);
      // The default Popularity weighs it zero: it isn't asked for (#1582).
      const popularity = lean === 0 ? 0 : (sources.popularityOf?.(song.videoId) ?? 0);
      keep(
        candidate,
        fit,
        candidate.score -
          penaltyOf(incompatible) +
          Math.max(-4, Math.min(4, session)) +
          tasteOf(sources.taste, candidate) +
          (lean * popularity) / 2,
        reserveStream,
      );
    }
  }
  for (const entry of (options.libraryFallback ? prepared?.songs : prepared?.near) ?? []) {
    yield;
    const { song, near } = entry;
    if (ranked.has(song.trackId)) continue;
    if (excluded.has(song.trackId) || keptOutAsNoise(seed.profile, song)) continue;
    const { fit, session, taste } = prepared!.weigh(entry);
    const incompatible = fit === "differs";
    if (incompatible && outside.has(song.trackId)) continue;
    const score = near ? 5 : 3;
    // Summed in the order a radio song's score is, so both round alike.
    keep(
      { ...song, source: "library", song: null, radio: null, score },
      fit,
      score - penaltyOf(incompatible) + Math.max(-4, Math.min(4, session)) + taste + 0,
    );
  }
  // Stable, as Array.sort: equal scores keep their input order.
  const byScore = (a: RankedRadioSong, b: RankedRadioSong): number => b.score - a.score;
  const sorted = yield* sortSteps([...ranked.values()], byScore);
  for (const file of yield* sortSteps([...outside.values()], byScore))
    if (!ranked.has(file.trackId)) sorted.push(file);
  const disliked = sources.disliked ?? NO_DISLIKES;
  const recordings = new Map<string, YtAlbumSong[]>();
  const replaced = new Set<YtAlbumSong>();
  const kept: RankedRadioSong[] = [];
  for (const candidate of sorted) {
    yield;
    // The disliked are left out a candidate per step, not all at once after the sort (#1448).
    if (
      isDisliked(disliked, {
        id: candidate.source === "library" ? candidate.trackId : null,
        videoId: candidate.song?.videoId,
      })
    )
      continue;
    // A file of another genre never stands in for a recording that fits.
    if (candidate.song === null || !fitsGenre(candidate)) {
      kept.push(candidate);
      continue;
    }
    const song = candidate.song;
    const title = recordingMatchTitle(song.title);
    const previous = recordings.get(title) ?? [];
    const duplicate = previous.find((other) =>
      recordingMatches(
        {
          title: other.title,
          artist: other.artists.join(", "),
          durationMs: other.durationMs ?? 0,
        },
        song,
      ),
    );
    if (duplicate) {
      if (!hasVersionNote(duplicate.title) || hasVersionNote(song.title)) continue;
      replaced.add(duplicate);
      previous.splice(previous.indexOf(duplicate), 1);
    }
    previous.push(song);
    recordings.set(title, previous);
    kept.push(candidate);
  }
  const matches = options.preferOrbitMatches && sources.taste ? jamTurnMatch(sources.taste) : null;
  if (!replaced.size && !matches) return kept;
  const strong: RankedRadioSong[] = [];
  const result: RankedRadioSong[] = [];
  for (const candidate of kept) {
    yield;
    if (candidate.song && replaced.has(candidate.song)) continue;
    // Preserve score order within each group. A genre mismatch never jumps the queue.
    if (matches && candidate.genreFit !== "differs" && matches(candidate)) strong.push(candidate);
    else result.push(candidate);
  }
  return strong.length ? strong.concat(result) : result;
}

/** Blend ranked pools at New music's share, filling either short pool from the other. */
export const radioRankingBatch = (
  ranked: readonly RankedRadioSong[],
  options: { readonly size: number; readonly newMusicShare: number },
): RankedRadioSong[] => finishSteps(radioRankingBatchSteps(ranked, options));

/** `radioRankingBatch`, a step per ranked song, for a background slice (#1448). */
export function* radioRankingBatchSteps(
  ranked: readonly RankedRadioSong[],
  {
    size,
    newMusicShare,
    counts = new Map(),
  }: {
    readonly size: number;
    readonly newMusicShare: number;
    /** What the batch already holds of each artist, which the songs picked join; null for no limit. */
    readonly counts?: ArtistCounts | null;
  },
): Generator<void, RankedRadioSong[]> {
  const fresh: RankedRadioSong[] = [];
  const library: RankedRadioSong[] = [];
  for (const song of ranked) {
    if (song.source === "stream") fresh.push(song);
    else if (song.source === "library") library.push(song);
    yield;
  }
  const target = Math.round(size * Math.max(0, Math.min(1, newMusicShare)));
  const local = takeWithinShares(library, size - Math.min(fresh.length, target), counts);
  const streams = takeWithinShares(fresh, size - local.length, counts);
  const result: RankedRadioSong[] = [];
  let at = 0;
  for (const [index, song] of streams.entries()) {
    result.push(song);
    const due = Math.floor(((index + 1) * local.length) / streams.length);
    while (at < due) result.push(local[at++]!);
  }
  if (streams.length === 0) return local;
  return result;
}
