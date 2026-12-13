/**
 * A DJ Jam's taste (docs/spec.md, DJ Jam; spec #2118): its members' taste
 * profiles blended so each counts the same however much they listen, with
 * what two or more of them share ranked higher.
 */
import type { MagicTasteMember } from "./magicQueue.ts";
import { isTasteAccount } from "./tasteAccount.ts";
import type { TasteProfile } from "./tasteProfile.ts";

/**
 * What an artist, song or genre family gains for each member past the first
 * who likes it, on a scale where each member's strongest score is 1: shared
 * ground ranks above what one member alone likes most.
 */
export const JAM_SHARED_BONUS = 0.5;

type Scores = ReadonlyMap<string, number>;

/** [scores] scaled so the strongest (either way) is 1; none stay none. */
const normalized = (scores: Scores): Scores => {
  let strongest = 0;
  for (const score of scores.values()) strongest = Math.max(strongest, Math.abs(score));
  if (strongest === 0 || !Number.isFinite(strongest)) return new Map();
  return new Map([...scores].map(([key, score]) => [key, score / strongest]));
};

/**
 * [each] summed, each normalized first, plus `JAM_SHARED_BONUS` for every
 * member past the first who likes a key (a positive score).
 */
const blended = (each: readonly Scores[]): Scores => {
  const sum = new Map<string, number>();
  const likedBy = new Map<string, number>();
  for (const scores of each.map(normalized))
    for (const [key, score] of scores) {
      sum.set(key, (sum.get(key) ?? 0) + score);
      if (score > 0) likedBy.set(key, (likedBy.get(key) ?? 0) + 1);
    }
  for (const [key, members] of likedBy)
    if (members > 1) sum.set(key, sum.get(key)! + JAM_SHARED_BONUS * (members - 1));
  return sum;
};

/**
 * [profiles] blended into one (a Jam's): songs, artists and genre families
 * each normalized per member so their strongest score is the same, summed
 * with equal weight, plus `JAM_SHARED_BONUS` for each further member who
 * likes the same one. It stands at the latest of their times.
 */
export const blendedTaste = (profiles: readonly TasteProfile[]): TasteProfile => ({
  at: Math.max(...profiles.map((profile) => profile.at)),
  songs: blended(profiles.map((profile) => profile.songs)),
  artists: blended(profiles.map((profile) => profile.artists)),
  genres: blended(profiles.map((profile) => profile.genres)),
});

/** How many of each member's top artists a Jam's artists take (`jamSessionArtists`). */
export const JAM_TOP_ARTISTS = 3;

/** The [limit] artists [scores] likes most (a positive score), strongest first. */
const topArtists = (scores: Iterable<readonly [string, number]>, limit: number): string[] =>
  [...scores]
    .filter(([, score]) => score > 0 && Number.isFinite(score))
    // oxlint-disable-next-line unicorn/no-array-sort -- sorts a fresh array; Hermes lacks toSorted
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
