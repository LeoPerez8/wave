/**
 * A DJ Jam's taste (docs/spec.md, DJ Jam; spec #2118): its members' taste
 * profiles blended so each counts the same however much they listen, with
 * what two or more of them share ranked higher.
 */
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
