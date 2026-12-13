/**
 * A DJ Jam's seeds (docs/spec.md, DJ Jam; spec #2118): every account
 * member's orbit songs, and the owner's In your orbit songs when the owner is
 * in it, each knowing whose orbit it's from, so each batch's radios take
 * turns among the members (`magicBatchRadios`). The song most of them
 * share opens it (`jamFirstSong`).
 */
import type { Catalogue } from "./catalogueEn.ts";
import type { DislikedSongs } from "./dislikes.ts";
import { blendedTaste } from "./jamTaste.ts";
import {
  magicTasteMemberId,
  type MagicSeed,
  type MagicTasteAccount,
  type MagicTasteMember,
} from "./magicQueue.ts";
import { isTasteAccount } from "./tasteAccount.ts";
import { orbitQueueSeeds, type LibraryIdOf, type OrbitQueueSeed } from "./orbitQueue.ts";
import { ORBIT_TASTE_SONGS, orbitTaste } from "./orbitSummary.ts";
import type { PassOver } from "./queue.ts";
import type { TasteProfile } from "./tasteProfile.ts";
import { ytTrackId } from "./ytMusic.ts";

/**
 * A Jam's seed, and the members (`magicTasteMemberId`) whose orbit it's from
 * (for the first song, whose orbit or top taste).
 */
export interface JamQueueSeed {
  readonly seed: OrbitQueueSeed;
  readonly members: readonly string[];
}

/** What tells two seeds of the same song apart from others: its Library song, video or search. */
const seedKey = (seed: OrbitQueueSeed): string =>
  seed.from === "library"
    ? `library:${seed.trackId}`
    : seed.from === "stream"
      ? `stream:${seed.song.videoId}`
      : `search:${seed.song.title.toLowerCase()}\u0000${seed.song.artists.join(",").toLowerCase()}`;

/** A seed's queue track id when it's known before it plays: a Library song's or a stream's. */
const seedTrackId = (seed: OrbitQueueSeed): string | null =>
  seed.from === "library"
    ? String(seed.trackId)
    : seed.from === "stream"
      ? ytTrackId(seed.song.videoId)
      : null;

/** How a Jam's seeds are read on this phone (`jamQueueSeeds`). */
export interface JamSeedOptions {
  /** This phone's Library song of an account's recording key, playable. */
  readonly playableId: (account: MagicTasteAccount) => LibraryIdOf;
  /** Whether YouTube Music is on: off, only the Library's songs seed it. */
  readonly ytMusic: boolean;
  /** The owner's In your orbit songs, for the owner. */
  readonly ownOrbit: readonly OrbitQueueSeed[];
  /** The owner's taste profile, null while it's unknown: their top taste, and the blend. */
  readonly ownTaste?: TasteProfile | null;
  /** The songs the Jam leaves out (`magicSessionDisliked`), by queue track id. */
  readonly disliked?: DislikedSongs;
}

/** A top taste song: its queue track id on this phone (else `key:<recording key>`), and its recording key. */
type TasteSong = readonly [trackId: string, recordingKey: string | null];

/** [member]'s top taste songs: their strongest liked ones. */
const topTaste = (
  member: MagicTasteMember,
  { playableId, ownTaste }: JamSeedOptions,
): readonly TasteSong[] => {
  if (!isTasteAccount(member))
    return (
      [...(ownTaste?.songs ?? [])]
        .filter(([, score]) => score > 0)
        // oxlint-disable-next-line unicorn/no-array-sort -- sorts a fresh array; Hermes lacks toSorted
        .sort(([, a], [, b]) => b - a)
        .slice(0, ORBIT_TASTE_SONGS)
        .map(([trackId]): TasteSong => [trackId, null])
    );
  const libraryId = playableId(member);
  return member.summary.taste.songs.flatMap(([key, score]): TasteSong[] => {
    if (score <= 0) return [];
    if (key.startsWith(ytTrackId(""))) return [[key, null]];
    const id = libraryId(key);
    return [[id === undefined ? `key:${key}` : String(id), key]];
  });
};

/** A song that could open a Jam (`jamFirstSong`), and the members whose orbit or top taste has it. */
interface FirstSongCandidate {
  /** Its orbit seed; null for a song only in someone's top taste. */
  readonly seed: OrbitQueueSeed | null;
  readonly trackId: string | null;
  readonly members: string[];
}

/** [account]'s orbit songs as seeds, each with its recording key. */
const orbitSeedsOf = (
  account: MagicTasteAccount,
  { playableId, ytMusic }: JamSeedOptions,
): (readonly [OrbitQueueSeed, string])[] =>
  account.summary.orbit.flatMap((song, at) =>
    orbitQueueSeeds(account.summary, at, { playableId: playableId(account), ytMusic }).seeds.map(
      (seed) => [seed, song.recordingKey] as const,
    ),
  );

/**
 * Every song in the orbit or top taste of any of [members], in the order
 * met, each once by every name it goes by (its seed, its track id and its
 * recording key) with the members who have it.
 */
const firstSongCandidates = (
  members: readonly MagicTasteMember[],
  options: JamSeedOptions,
): FirstSongCandidate[] => {
  const candidates: FirstSongCandidate[] = [];
  const byName = new Map<string, FirstSongCandidate>();
  const add = (
    names: readonly (string | null)[],
    member: string,
    make: () => Omit<FirstSongCandidate, "members">,
  ): void => {
    const known = names
      .map((name) => (name === null ? undefined : byName.get(name)))
      .find((candidate) => candidate !== undefined);
    const candidate = known ?? { ...make(), members: [] };
    if (known === undefined) candidates.push(candidate);
    for (const name of names) if (name !== null) byName.set(name, candidate);
    if (!candidate.members.includes(member)) candidate.members.push(member);
  };
  for (const member of members) {
    const id = magicTasteMemberId(member);
    const orbit = isTasteAccount(member)
      ? orbitSeedsOf(member, options)
      : options.ownOrbit.flatMap((seed) =>
          options.ytMusic || seed.from === "library" ? [[seed, null] as const] : [],
        );
    for (const [seed, key] of orbit) {
      const trackId = seedTrackId(seed);
      add([seedKey(seed), trackId, key === null ? null : `key:${key}`], id, () => ({
        seed,
        trackId,
      }));
    }
  }
  for (const member of members)
    for (const [trackId, key] of topTaste(member, options))
      add([trackId, key === null ? null : `key:${key}`], magicTasteMemberId(member), () => ({
        seed: null,
        trackId,
      }));
  return candidates;
};

/**
 * [candidate]'s seed: its own, else the Library's song of a taste one; null
 * when it can't seed or is [disliked].
 */
const candidateSeed = (
  candidate: FirstSongCandidate,
  disliked: DislikedSongs,
): OrbitQueueSeed | null => {
  const { trackId } = candidate;
  if (trackId !== null && disliked.has(trackId)) return null;
  if (candidate.seed !== null) return candidate.seed;
  return trackId === null || trackId.startsWith(ytTrackId("")) || trackId.startsWith("key:")
    ? null
    : { from: "library", trackId: /^\d+$/.test(trackId) ? Number(trackId) : trackId, title: "" };
};

/**
 * The candidate shared by the most of [members], two at least, a tie going
 * to the higher blended score (then the order met), with its members in the
 * order picked. Null when none is shared and can seed.
 */
const sharedFirstSong = (
  candidates: readonly FirstSongCandidate[],
  members: readonly MagicTasteMember[],
  { playableId, ownTaste = null, disliked = new Set() }: JamSeedOptions,
): JamQueueSeed | null => {
  const blend = blendedTaste(
    members.flatMap((member) =>
      isTasteAccount(member)
        ? [orbitTaste(member.summary, playableId(member))]
        : ownTaste === null
          ? []
          : [ownTaste],
    ),
  );
  const scoreOf = ({ trackId }: FirstSongCandidate): number =>
    trackId === null ? -Infinity : (blend.songs.get(trackId) ?? -Infinity);
  let best: { readonly candidate: FirstSongCandidate; readonly seed: OrbitQueueSeed } | null = null;
  for (const candidate of candidates) {
    if (candidate.members.length < 2) continue;
    const seed = candidateSeed(candidate, disliked);
    if (seed === null) continue;
    const ahead =
      best === null ||
      candidate.members.length > best.candidate.members.length ||
      (candidate.members.length === best.candidate.members.length &&
        scoreOf(candidate) > scoreOf(best.candidate));
    if (ahead) best = { candidate, seed };
  }
  if (best === null) return null;
  const sharing = best.candidate.members;
  return {
    seed: best.seed,
    members: members.map(magicTasteMemberId).filter((id) => sharing.includes(id)),
  };
};

/**
 * The song a Jam of [members] opens with, and who of them has it: the song
 * in the orbit or top taste of the most members, two at least, a tie going
 * to the higher blended score (`blendedTaste`, then the order picked); its
 * members in the order picked. A song only in taste plays from the Library
 * (its title is the Library's).
 * With none shared, the top orbit song of the first picked member who isn't
 * the owner. Never a disliked one ([disliked]), nor, with YouTube Music off,
 * one the Library lacks. Null with no such song.
 */
export const jamFirstSong = (
  members: readonly MagicTasteMember[],
  options: JamSeedOptions,
): JamQueueSeed | null => {
  const shared = sharedFirstSong(firstSongCandidates(members, options), members, options);
  if (shared !== null) return shared;
  const first = members.find(isTasteAccount);
  if (first === undefined) return null;
  const disliked = options.disliked ?? new Set();
  for (const [seed] of orbitSeedsOf(first, options)) {
    const trackId = seedTrackId(seed);
    if (trackId === null || !disliked.has(trackId)) return { seed, members: [first.accountId] };
  }
  return null;
};

/**
 * The seeds of a Jam of [members], each once with every member whose orbit
 * holds it: the first song first (`jamFirstSong`, with those who share it),
 * then each member's orbit in their order, the owner's In your orbit songs
 * (`ownOrbit`) for the owner. An account's songs play as an orbit's do
 * (`orbitQueueSeeds`: this Library's file by recording key, `playableId` of
 * the account, else a stream, else a search); with YouTube Music off
 * (`ytMusic`) only the Library's do.
 */
export const jamQueueSeeds = (
  members: readonly MagicTasteMember[],
  options: JamSeedOptions,
): readonly JamQueueSeed[] => {
  const { playableId, ytMusic, ownOrbit } = options;
  const seeds = new Map<string, { seed: OrbitQueueSeed; members: string[] }>();
  const add = (seed: OrbitQueueSeed, member: string): void => {
    if (!ytMusic && seed.from !== "library") return;
    const key = seedKey(seed);
    const known = seeds.get(key);
    if (known === undefined) seeds.set(key, { seed, members: [member] });
    else if (!known.members.includes(member)) known.members.push(member);
  };
  const opening = jamFirstSong(members, options);
  if (opening !== null) for (const member of opening.members) add(opening.seed, member);
  for (const member of members) {
    const id = magicTasteMemberId(member);
    const own = isTasteAccount(member)
      ? orbitQueueSeeds(member.summary, "all", { playableId: playableId(member), ytMusic }).seeds
      : ownOrbit;
    for (const seed of own) add(seed, id);
  }
  return [...seeds.values()];
};

/**
 * The queue track ids a Jam may open on, in its seeds' order ([trackIds]:
 * each seed's, null for one that found nothing to play): never a disliked
 * one ([disliked]) nor one Don't play explicit passes over ([passOver]).
 * The phone opens on the first of them it has.
 */
export const jamOpeners = (
  trackIds: readonly (string | null)[],
  { disliked, passOver }: { readonly disliked: DislikedSongs; readonly passOver: PassOver },
): readonly string[] =>
  trackIds.filter(
    (trackId): trackId is string =>
      trackId !== null && !disliked.has(trackId) && !passOver(trackId),
  );

/**
 * What a Jam of [members] is seeded by: a list of their orbits, named by
 * their account ids (the owner's not among them), titled from [catalogue]
 * (the owner's language). Up Next's label names it from the members
 * (`magicQueueLabel`); the title shows where a seed's does, as when a batch
 * finds no songs.
 */
export const jamSeed = (members: readonly MagicTasteMember[], catalogue: Catalogue): MagicSeed => ({
  kind: "list",
  id: `jam:${members
    .filter(isTasteAccount)
    .map((member) => member.accountId)
    .join(",")}`,
  title: catalogue.dj.modeJam,
});
