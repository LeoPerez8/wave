/** Shared radio ranking for Magic Queue, mixes and playlist suggestions. */
import { artistNeighbourhood, type ArtistGraph } from "./artistGraph.ts";
import { finishSteps, sortSteps } from "./buildSteps.ts";
import { isDisliked, NO_DISLIKES, type DislikedSongs } from "./dislikes.ts";
import { songGenreWeights } from "./genreWeights.ts";
import {
  GENRE_AFFINITY_THRESHOLD,
  genreAffinity,
  type GenreProfile,
  type GenreProfileOf,
} from "./genreAffinity.ts";
import {
  magicArtistKey,
  magicYtSong,
  streamGenreKeys,
  type MagicSong,
  type MagicSignal,
  type StreamGenres,
} from "./magicQueue.ts";
import type { MixSliderStep } from "./mixSliders.ts";
import { popularityLean } from "./radioPopularity.ts";
import { tasteWeight, type TasteProfile } from "./tasteProfile.ts";
import type { YtAlbumSong } from "./ytDiscover.ts";
import { recordingMatches, recordingMatchTitle, ytTrackId } from "./ytMusic.ts";

/** One radio's songs in playback order; append continuations to the same page. */
export interface RadioRankingPage {
  readonly id: string;
  readonly artists: readonly string[];
  readonly songs: readonly YtAlbumSong[];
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
  /**
   * Fraction from 0 to 1; e.g. 1 - 0.5 ** distinctRadioCount. Weighed only when the Popularity
   * slider leans; read at every step when given, so a Magic Queue play can record it (#2115).
   */
  readonly popularityOf?: (videoId: string) => number;
  /** Whether a radio song's popularity came from a known YouTube play count. Absent, none did. */
  readonly hasPlayCount?: (videoId: string) => boolean;
  /**
   * Playable Library songs. Genre never excludes them. Several rankings with
   * the same seed, graph, taste, genres and signals pass them prepared once
   * (`radioRankingLibrary`), so none weighs the Library again (#1584).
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

const signalIndex = (signals: readonly MagicSignal[]): SignalIndex => {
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
  readonly incompatible: boolean;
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
  readonly signals: SignalIndex;
  /**
   * [song]'s weights, taken once whichever ranking asks first: most Library
   * songs are far from the seed and no ranking without the Library fallback
   * weighs them.
   */
  readonly weigh: (song: PreparedLibrarySong) => LibraryWeights;
}

/**
 * Whether a candidate's genres are all too far from [seed]'s: its Faithfulness weighs that.
 * [ownGenre]: its genre and hint are its own (a Library song's, or a stream's known one), not a
 * guess from its artists, which their profiles weigh instead.
 */
const incompatibleWith = (
  seed: RadioRankingSeed,
  profileOf: GenreProfileOf,
  candidate: MagicSong,
  ownGenre: boolean,
  artists: readonly string[],
): boolean => {
  if (seed.profile == null || seed.profile.size === 0) return false;
  const weights = ownGenre ? songGenreWeights(candidate) : [];
  const own = weights.filter((genre) => !genre.hint);
  const profiles =
    own.length > 0
      ? own.map((genre) => new Map([[genre.key, 1]]))
      : artists.flatMap((artist) => {
          const profile = profileOf(artist);
          return profile == null || profile.size === 0 ? [] : [profile];
        });
  // A hint never makes a song incompatible on its own: it only clears one that fits the seed.
  const hints = own.length > 0 ? [] : weights.filter((genre) => genre.hint);
  if (profiles.length === 0) return false;
  return (
    Math.max(
      ...[...profiles, ...hints.map((genre) => new Map([[genre.key, 1]]))].map((profile) =>
        genreAffinity(seed.profile!, profile),
      ),
    ) < GENRE_AFFINITY_THRESHOLD
  );
};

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
  const profileOf = sources.profileOf ?? (() => null);
  const weights = new Map<PreparedLibrarySong, LibraryWeights>();
  const weigh = (entry: PreparedLibrarySong): LibraryWeights => {
    let found = weights.get(entry);
    if (found === undefined) {
      const { song } = entry;
      found = {
        incompatible: incompatibleWith(seed, profileOf, song, true, song.artists),
        session: signalWeight(signals, song.trackId, song.artists),
        taste: tasteOf(sources.taste, song),
      };
      weights.set(entry, found);
    }
    return found;
  };
  // No Library song to weigh: the seeds' neighbourhood isn't walked.
  if (library.length === 0) return { songs, signals, weigh };
  // Walked once for every ranking that takes this Library half.
  const close = new Set(seed.artists.map(magicArtistKey));
  if (sources.graph != null)
    for (const artist of artistNeighbourhood(sources.graph, seed.artists))
      close.add(magicArtistKey(artist.name));
  for (const song of library) {
    songs.push({ song, near: song.artists.some((artist) => close.has(artist)) });
    yield;
  }
  return { songs, signals, weigh };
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
  /** A continued queue without online radios also weighs the rest of the Library. */
  readonly libraryFallback?: boolean;
  readonly faithfulness?: MixSliderStep;
  /** Faithful Magic Queue sessions leave incompatible Library songs out too. */
  readonly excludeIncompatible?: boolean;
  readonly popularity?: MixSliderStep;
  /** Queue track ids already played, queued or explicitly excluded by the caller. */
  readonly exclude?: ReadonlySet<string>;
}
/** What a candidate was ranked with, which a Magic Queue play records (#2115). */
export interface RankedPopularity {
  /** The Popularity slider's step. */
  readonly step: MixSliderStep;
  /** Genre faithfulness's step. */
  readonly faithfulness: MixSliderStep;
  /** The popularity the ranking read for it (`popularityOf`), 0 to 1; null when none was read. */
  readonly value: number | null;
  /** Whether that value came from a known play count. */
  readonly playCountKnown: boolean;
}
export interface RankedRadioSong extends MagicSong {
  readonly source: "stream" | "library";
  readonly song: YtAlbumSong | null;
  /** Best position across the supplied radios, zero-based. Null for Library additions. */
  readonly radio: { readonly id: string; readonly position: number } | null;
  readonly score: number;
  /** What it was ranked with; `rankRadioSongs` always sets it. */
  readonly popularity?: RankedPopularity;
}

/** Higher scores first, ties in input order. Inputs are never mutated. */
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
  const popularityStep = options.popularity ?? 3;
  // Library additions read no popularity: one record serves them all.
  const unread: RankedPopularity = {
    step: popularityStep,
    faithfulness: step,
    value: null,
    playCountKnown: false,
  };
  const penaltyOf = (incompatible: boolean): number =>
    incompatible ? { 1: 8, 2: 8, 3: 5, 4: 2, 5: 0 }[step] : 0;
  /** Keeps [candidate] at [score] unless its track is kept at a higher one. */
  const keep = (candidate: RankedRadioSong, score: number): void => {
    const previous = ranked.get(candidate.trackId);
    if (previous === undefined || score > previous.score)
      ranked.set(candidate.trackId, { ...candidate, score });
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
        song,
        radio: { id: page.id, position },
        score: 10 / (1 + position / 10),
      };
      if (excluded.has(candidate.trackId) || excluded.has(videoTrack)) continue;
      const incompatible = incompatibleWith(
        seed,
        profileOf,
        candidate,
        candidate.source === "library" || knownKeys.genre !== null || knownKeys.hint !== null,
        song.artists,
      );
      if (
        incompatible &&
        step === 1 &&
        (candidate.source === "stream" || options.excludeIncompatible)
      )
        continue;
      const session = signalWeight(signals, candidate.trackId, candidate.artists);
      // The default Popularity weighs it zero; it's read only for the record then (#1582, #2115).
      const value = sources.popularityOf?.(song.videoId) ?? null;
      const popularity = lean === 0 ? 0 : (value ?? 0);
      keep(
        {
          ...candidate,
          popularity: {
            ...unread,
            value,
            playCountKnown: value !== null && sources.hasPlayCount?.(song.videoId) === true,
          },
        },
        candidate.score -
          penaltyOf(incompatible) +
          Math.max(-4, Math.min(4, session)) +
          tasteOf(sources.taste, candidate) +
          (lean * popularity) / 2,
      );
    }
  }
  for (const entry of prepared?.songs ?? []) {
    yield;
    const { song, near } = entry;
    if (!(near || options.libraryFallback) || ranked.has(song.trackId)) continue;
    if (excluded.has(song.trackId)) continue;
    const { incompatible, session, taste } = prepared!.weigh(entry);
    if (incompatible && step === 1 && options.excludeIncompatible) continue;
    const score = near ? 5 : 3;
    // Summed in the order a radio song's score is, so both round alike.
    keep(
      { ...song, source: "library", song: null, radio: null, score, popularity: unread },
      score - penaltyOf(incompatible) + Math.max(-4, Math.min(4, session)) + taste + 0,
    );
  }
  // Stable, as Array.sort: equal scores keep their input order.
  const sorted = yield* sortSteps([...ranked.values()], (a, b) => b.score - a.score);
  const disliked = sources.disliked ?? NO_DISLIKES;
  const recordings = new Map<string, YtAlbumSong[]>();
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
    if (candidate.song === null) {
      kept.push(candidate);
      continue;
    }
    const song = candidate.song;
    const title = recordingMatchTitle(song.title);
    const previous = recordings.get(title) ?? [];
    if (
      previous.some((other) =>
        recordingMatches(
          {
            title: other.title,
            artist: other.artists.join(", "),
            durationMs: other.durationMs ?? 0,
          },
          song,
        ),
      )
    )
      continue;
    previous.push(song);
    recordings.set(title, previous);
    kept.push(candidate);
  }
  return kept;
}

/** Blend ranked pools at New music's share, filling either short pool from the other. */
export const radioRankingBatch = (
  ranked: readonly RankedRadioSong[],
  options: { readonly size: number; readonly newMusicShare: number },
): RankedRadioSong[] => finishSteps(radioRankingBatchSteps(ranked, options));

/** `radioRankingBatch`, a step per ranked song, for a background slice (#1448). */
export function* radioRankingBatchSteps(
  ranked: readonly RankedRadioSong[],
  { size, newMusicShare }: { readonly size: number; readonly newMusicShare: number },
): Generator<void, RankedRadioSong[]> {
  const fresh: RankedRadioSong[] = [];
  const library: RankedRadioSong[] = [];
  for (const song of ranked) {
    if (song.source === "stream") fresh.push(song);
    else if (song.source === "library") library.push(song);
    yield;
  }
  const target = Math.round(size * Math.max(0, Math.min(1, newMusicShare)));
  const local = library.slice(0, size - Math.min(fresh.length, target));
  const streams = fresh.slice(0, size - local.length);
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
