import type { CoverIdentity } from "../catalog/coverRecovery.ts";

interface Candidate {
  readonly identity: CoverIdentity;
  readonly cover: string | undefined;
}

/** Fill the two slots with known art first. A missing address can still resolve locally. */
export function artistCoverCandidates(
  artist: string,
  songs: readonly (Candidate & { credits: readonly string[] })[],
  album: CoverIdentity | undefined,
  albumCover: string | undefined,
  portrait: string | undefined,
): Candidate[] {
  const choices: Candidate[] = songs.filter((song) => song.credits.includes(artist));
  if (album?.artist === artist) choices.push({ identity: album, cover: albumCover });
  const known = new Map<string, Candidate>();
  const missing: Candidate[] = [];
  for (const choice of choices) {
    if (!choice.cover) missing.push(choice);
    else if (choice.cover !== portrait && !known.has(choice.cover)) known.set(choice.cover, choice);
  }
  return [...known.values(), ...missing];
}
