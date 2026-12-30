/**
 * The taste profile (docs/spec.md, Taste profile): what the owner likes,
 * beyond one Magic Queue session, derived from what Wave keeps already (the
 * play history, favorites and downloads), so it needs no state of its own
 * and syncs with the history. Each signal loses half its weight every 30
 * days. It scores songs, artists and genre families. A dislike (docs/spec.md,
 * Dislike) counts against its song's artists.
 */

import { indexSteps } from "./buildSteps.ts";
import { songGenreWeights } from "./genreWeights.ts";
import type { MagicSong } from "./magicQueue.ts";
import { tasteLeavesOut, type PlayEvent, type TastePlayContext } from "./playEvents.ts";

/** A play skipped before this much of it played is a skip; later, it's neutral. */
export const MAGIC_SKIP_MS = 30_000;

/**
 * What the owner did to a song that tells their taste: the positive ones
 * strongest last, then a dislike, which counts against the song's artists alone.
 */
export type TasteSignalKind = "skip" | "playedThrough" | "download" | "favorite" | "dislike";

/** What each signal adds to its song's score, when it just happened. */
const POINTS: { readonly [K in TasteSignalKind]: number } = {
  skip: -1,
  playedThrough: 1,
  download: 2,
  favorite: 3,
  dislike: -3,
};

/** How long a signal takes to lose half its weight: 30 days. */
export const TASTE_HALF_LIFE_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * What [signal] weighs at [now]: its points, halved for every 30 days since
 * it happened (one from later than [now] weighs as if it just happened).
 */
const weightAt = (
  signal: { readonly kind: TasteSignalKind; readonly at: number },
  now: number,
): number => POINTS[signal.kind] * 0.5 ** (Math.max(0, now - signal.at) / TASTE_HALF_LIFE_MS);

/** What the taste profile is derived from, by queue track id. */
export interface TasteHistory {
  /**
   * Every play on record, with what it played from when known: a play of
   * someone else's orbit (`orbitPlayContext`) or a Jam (`jamPlayContext`) is left out.
   */
  readonly plays: readonly (Pick<
    PlayEvent,
    "trackId" | "startedAt" | "listenedMs" | "endReason"
  > & {
    readonly context?: TastePlayContext | null;
  })[];
  /** Every starred song, with when it was starred. */
  readonly favorites: readonly { readonly trackId: string; readonly starredAt: number }[];
  /** Every downloaded song, with its file's date. */
  readonly downloads: readonly { readonly trackId: string; readonly downloadedAt: number }[];
  /** Every disliked song, by its dislike's key (a queue track id), with when it was disliked. */
  readonly dislikes?: readonly { readonly trackId: string; readonly dislikedAt: number }[];
}

/**
 * What a play tells the taste profile: played to the end is positive,
 * skipped within its first 30 s negative; anything else says nothing (null).
 */
export const tastePlaySignal = (
  play: Pick<PlayEvent, "endReason" | "listenedMs">,
): "skip" | "playedThrough" | null => {
  if (play.endReason === "completed") return "playedThrough";
  return play.endReason === "skipped" && play.listenedMs < MAGIC_SKIP_MS ? "skip" : null;
};

/** What a play on record tells the owner's taste: nothing when someone else's taste picked it. */
const historyPlaySignal = (play: TasteHistory["plays"][number]): "skip" | "playedThrough" | null =>
  tasteLeavesOut(play.context) ? null : tastePlaySignal(play);

/** What the owner likes: a score for each song, artist and genre family, positive liked. */
export interface TasteProfile {
  /** When the scores stand (epoch ms): each signal weighs as it does at this time. */
  readonly at: number;
  /** By queue track id. */
  readonly songs: ReadonlyMap<string, number>;
  /** By `MagicArtistKey`. */
  readonly artists: ReadonlyMap<string, number>;
  /** By genre family key, lower case. */
  readonly genres: ReadonlyMap<string, number>;
}

/** A signal on record: what the owner did to the song [trackId], at [at] (epoch ms). */
interface HistorySignal {
  readonly kind: TasteSignalKind;
  readonly trackId: string;
  readonly at: number;
}

const add = (scores: Map<string, number>, key: string, points: number): void => {
  scores.set(key, (scores.get(key) ?? 0) + points);
};

/**
 * A genre family's key as the profile and a Magic Queue session score it:
 * without case or surrounding spaces; null for none.
 */
const genreKey = (genre: string | null): string | null => {
  const key = genre?.trim().toLowerCase() ?? "";
  return key === "" ? null : key;
};

/** The scores being added up. */
interface Scores {
  readonly songs: Map<string, number>;
  readonly artists: Map<string, number>;
  readonly genres: Map<string, number>;
}

/**
 * Adds [points] to [song]'s score, each of its artists' and its genre family's.
 * A dislike ([kind]) counts for its artists alone: the song is kept out of
 * what Wave picks anyway, and one song says little of a whole genre family.
 */
const score = (scores: Scores, kind: TasteSignalKind, song: MagicSong, points: number): void => {
  for (const artist of new Set(song.artists)) add(scores.artists, artist, points);
  if (kind === "dislike") return;
  add(scores.songs, song.trackId, points);
  for (const { key, weight } of songGenreWeights(song)) {
    const genre = genreKey(key);
    if (genre !== null) add(scores.genres, genre, points * weight);
  }
};

/**
 * The taste profile [history] makes at [now]: a favorite weighs most, then a
 * download, then a song played to the end; a song skipped within its first
 * 30 s weighs against it, and a dislike against the song's artists as much
 * as a favorite weighs for them. Each signal loses half its weight every 30 days
 * from when it happened: the play's start, when it was starred, the file's
 * date, the dislike's.
 * An artist's score, and a genre family's, add up their songs' signals;
 * [songOf] tells each song's ([trackId]'s), and a song it doesn't know (gone
 * from the Library) scores nothing.
 */
export const tasteProfile = (
  history: TasteHistory,
  songOf: (trackId: string) => MagicSong | undefined,
  now: number,
): TasteProfile => {
  const signals: HistorySignal[] = [];
  for (const play of history.plays) {
    const kind = historyPlaySignal(play);
    if (kind !== null) signals.push({ kind, trackId: play.trackId, at: play.startedAt });
  }
  for (const { trackId, starredAt } of history.favorites)
    signals.push({ kind: "favorite", trackId, at: starredAt });
  for (const { trackId, downloadedAt } of history.downloads)
    signals.push({ kind: "download", trackId, at: downloadedAt });
  for (const { trackId, dislikedAt } of history.dislikes ?? [])
    signals.push({ kind: "dislike", trackId, at: dislikedAt });
  const scores: Scores = { songs: new Map(), artists: new Map(), genres: new Map() };
  for (const signal of signals) {
    const song = songOf(signal.trackId);
    if (song !== undefined) score(scores, signal.kind, song, weightAt(signal, now));
  }
  return { at: now, ...scores };
};

/** Resumable derivation, one history item per step, in ti's exact signal order. */
export function* tasteProfileSteps(
  history: TasteHistory,
  songOf: (trackId: string) => MagicSong | undefined,
  now: number,
): Generator<void, TasteProfile> {
  const scores: Scores = { songs: new Map(), artists: new Map(), genres: new Map() };
  const apply = (signal: HistorySignal): void => {
    const song = songOf(signal.trackId);
    if (song !== undefined) score(scores, signal.kind, song, weightAt(signal, now));
  };
  for (const play of history.plays) {
    const kind = historyPlaySignal(play);
    if (kind !== null) apply({ kind, trackId: play.trackId, at: play.startedAt });
    yield;
  }
  for (const { trackId, starredAt } of history.favorites) {
    apply({ kind: "favorite", trackId, at: starredAt });
    yield;
  }
  for (const { trackId, downloadedAt } of history.downloads) {
    apply({ kind: "download", trackId, at: downloadedAt });
    yield;
  }
  for (const { trackId, dislikedAt } of history.dislikes ?? []) {
    apply({ kind: "dislike", trackId, at: dislikedAt });
    yield;
  }
  return { at: now, ...scores };
}

/** A signal as it comes: what the owner did ([kind]) to [song], at [at] (epoch ms). */
export interface TasteSignal {
  readonly kind: TasteSignalKind;
  readonly song: MagicSong;
  readonly at: number;
}

/**
 * [profile] having learned [signal] as it came, as if it were in the
 * history: the app derives the profile once, then keeps it up to date.
 */
export const tasteLearned = (
  profile: TasteProfile,
  { kind, song, at }: TasteSignal,
): TasteProfile => {
  const scores: Scores = {
    songs: new Map(profile.songs),
    artists: new Map(profile.artists),
    genres: new Map(profile.genres),
  };
  score(scores, kind, song, weightAt({ kind, at }, profile.at));
  return { at: profile.at, ...scores };
};

// Snapshot once for the whole batch, keeping the signal order and prior maps intact.
export const tasteLearnedBatch = (
  profile: TasteProfile,
  signals: readonly TasteSignal[],
): TasteProfile => {
  if (!signals.length) return profile;
  const scores: Scores = {
    songs: new Map(profile.songs),
    artists: new Map(profile.artists),
    genres: new Map(profile.genres),
  };
  for (const { kind, song, at } of signals)
    score(scores, kind, song, weightAt({ kind, at }, profile.at));
  return { at: profile.at, ...scores };
};

/** Same additions as tasteLearned, with yielding copies of the existing maps.
 * Undefined signals still expose a step, so filtering held signals is bounded too.
 */
export function* tasteLearnedSteps(
  profile: TasteProfile,
  signals: Iterable<TasteSignal | undefined>,
): Generator<void, TasteProfile> {
  const scores: Scores = {
    songs: yield* indexSteps(profile.songs, (entry) => entry),
    artists: yield* indexSteps(profile.artists, (entry) => entry),
    genres: yield* indexSteps(profile.genres, (entry) => entry),
  };
  for (const signal of signals) {
    if (signal !== undefined) score(scores, signal.kind, signal.song, weightAt(signal, profile.at));
    yield;
  }
  return { at: profile.at, ...scores };
}

/**
 * How far each score moves a song's weight, and how big a score it takes:
 * the weight is multiplied by 2^(range × tanh(score / scale)), so a song's
 * own score moves it between a quarter and 4 times (a favorite starred today
 * nearly triples it), and its artists' and its genre family's, which add up
 * many songs, between half and twice each. A score of 0 leaves it as it is.
 */
const SONG = { range: 2, scale: 3 } as const;
const ARTIST = { range: 1, scale: 10 } as const;
const GENRE = { range: 1, scale: 30 } as const;

const factor = (
  points: number,
  { range, scale }: { readonly range: number; readonly scale: number },
): number => 2 ** (range * Math.tanh(points / scale));

/** What [profile] scores [artists] together. */
const artistsScore = (profile: TasteProfile, artists: readonly string[]): number => {
  let points = 0;
  for (const artist of new Set(artists)) points += profile.artists.get(artist) ?? 0;
  return points;
};

/**
 * What [profile] multiplies [song]'s weight by in a pick: more for a song
 * the owner likes, one by artists they like and one of a genre family they
 * like, less for those they skip; 1 for a song the profile knows nothing
 * about.
 */
export const tasteWeight = (profile: TasteProfile, song: MagicSong): number => {
  let genrePoints = 0;
  for (const { key, weight } of songGenreWeights(song))
    genrePoints += (profile.genres.get(genreKey(key) ?? "") ?? 0) * weight;
  return (
    factor(profile.songs.get(song.trackId) ?? 0, SONG) *
    factor(artistsScore(profile, song.artists), ARTIST) *
    factor(genrePoints, GENRE)
  );
};

/** How far one score moves a song in Home's Magic Queue section: between an eighth and 8 times. */
const LEAN_RANGE = 3;

/**
 * What [profile] multiplies [song]'s weight by in Home's Magic Queue section
 * (`magicQueuePages`): one score of `tasteWeight`'s, the one that tells songs
 * apart, over a wider range. In a well-played Library most songs are by artists
 * and of a genre family the owner likes, so all three together would hardly
 * tell them apart. A song [played] goes by its own score, and one never played
 * by its artists', unless the owner skips it.
 */
export const tasteLean = (
  profile: TasteProfile,
  song: Pick<MagicSong, "trackId" | "artists">,
  played: boolean,
): number => {
  const own = profile.songs.get(song.trackId) ?? 0;
  return played || own < 0
    ? factor(own, { ...SONG, range: LEAN_RANGE })
    : factor(artistsScore(profile, song.artists), { ...ARTIST, range: LEAN_RANGE });
};
