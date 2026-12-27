/**
 * A DJ Jam's taste (docs/spec.md, DJ Jam; spec #2118): its members' taste
 * profiles blended so each counts the same however much they listen, with
 * what two or more of them share ranked higher.
 */
import { songGenreWeights } from "./genreWeights.ts";
import type { MagicSong, MagicTasteMember } from "./magicQueue.ts";
import { isTasteAccount } from "./tasteAccount.ts";
import { tasteWeight, type TasteProfile } from "./tasteProfile.ts";

/** The extra weight of positive scores beyond the strongest for each key. */
export const JAM_SHARED_BONUS = 0.5;

type Scores = ReadonlyMap<string, number>;

const strongestScore = (scores: Iterable<readonly [string, number]>, magnitude = false): number => {
  let strongest = 0;
  for (const [, score] of scores)
    strongest = Math.max(strongest, magnitude ? Math.abs(score) : score);
  return Number.isFinite(strongest) ? strongest : 0;
};

/** [scores] scaled so the strongest (either way) is 1; none stay none. */
const normalized = (scores: Scores): Scores => {
  const strongest = strongestScore(scores, true);
  if (strongest === 0) return new Map();
  return new Map([...scores].map(([key, score]) => [key, score / strongest]));
};

/** The same threshold for a shared opener and a turn in a batch. */
export const jamMinimum = (scores: Iterable<readonly [string, number]>): number =>
  strongestScore(scores) / 2 || Infinity;

/** Only a preference at least half as strong as the member's best can spend a turn. */
export const jamTurnMatch = (taste: TasteProfile | null): ((song: MagicSong) => boolean) => {
  if (taste === null) return () => false;
  const songMin = jamMinimum(taste.songs);
  const artistMin = jamMinimum(taste.artists);
  const genreMin = jamMinimum(taste.genres);
  return (song) =>
    ((taste.songs.get(song.trackId) ?? 0) >= songMin ||
      song.artists.some((artist) => (taste.artists.get(artist) ?? 0) >= artistMin) ||
      songGenreWeights(song).some(
        ({ key, weight }) => (taste.genres.get(key.trim().toLowerCase()) ?? 0) * weight >= genreMin,
      )) &&
    tasteWeight(taste, song) > 1;
};

/** Each additional positive score earns a bonus on the weaker of it and the previous best. */
const blended = (each: readonly Scores[]): Scores => {
  const sum = new Map<string, number>();
  const best = new Map<string, number>();
  for (const scores of each.map(normalized))
    for (const [key, score] of scores) {
      const previous = best.get(key) ?? 0;
      const shared = Math.max(0, Math.min(previous, score));
      sum.set(key, (sum.get(key) ?? 0) + score + JAM_SHARED_BONUS * shared);
      if (score > previous) best.set(key, score);
    }
  return sum;
};

/**
 * Blend songs, artists and genre families separately, normalizing each
 * member first so listening volume doesn't give anyone more influence.
 */
export const blendedTaste = (profiles: readonly TasteProfile[]): TasteProfile => ({
  at: Math.max(...profiles.map((profile) => profile.at)),
  songs: blended(profiles.map((profile) => profile.songs)),
  artists: blended(profiles.map((profile) => profile.artists)),
  genres: blended(profiles.map((profile) => profile.genres)),
});

/** Score an artist by the least enthusiastic member, relative to each member's favorite. */
export const jamArtistScore = (profiles: readonly TasteProfile[]) => {
  const maxima = profiles.map(({ artists }) => strongestScore(artists));
  return (artist: string): number => {
    let shared = 1;
    for (const [index, profile] of profiles.entries()) {
      const score = profile.artists.get(artist) ?? 0;
      if (score <= 0 || !maxima[index]) return 0;
      shared = Math.min(shared, score / maxima[index]!);
    }
    return shared;
  };
};

/** How many of each member's top artists a Jam's artists take (`jamSessionArtists`). */
export const JAM_TOP_ARTISTS = 3;

/** The [limit] artists [scores] likes most (a positive score), strongest first. */
const topArtists = (scores: Iterable<readonly [string, number]>, limit: number): string[] =>
  [...scores]
    .filter(([, score]) => score > 0 && Number.isFinite(score))
    .sort(([a, aScore], [b, bScore]) => bScore - aScore || (a < b ? -1 : 1))
    .slice(0, limit)
    .map(([artist]) => artist);

/**
 * A Jam's artists (`MagicSession.radioArtists`), which Artist variety
 * measures from as DJ's measures from the selected artists: each of
 * [members]' `JAM_TOP_ARTISTS` most liked artists, an account's from its
 * summary and the owner's from [own] (their taste profile; none while it's
 * unknown), the members taking turns by rank in their order, each artist once.
 */
export const jamSessionArtists = (
  members: readonly MagicTasteMember[],
  own: TasteProfile | null,
): readonly string[] => {
  const tops = members.map((member) =>
    topArtists(
      isTasteAccount(member) ? member.summary.taste.artists : (own?.artists ?? []),
      JAM_TOP_ARTISTS,
    ),
  );
  const artists = new Set<string>();
  for (let rank = 0; rank < JAM_TOP_ARTISTS; rank++)
    for (const top of tops) {
      const artist = top[rank];
      if (artist !== undefined) artists.add(artist);
    }
  return [...artists];
};
