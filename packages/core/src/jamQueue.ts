/**
 * A DJ Jam's seeds (docs/spec.md, DJ Jam; spec #2118): every account
 * member's orbit songs, and the owner's In your orbit songs when the owner is
 * in it, each knowing whose orbit it's from, so each batch's radios take
 * turns among the members (`magicBatchRadios`). The song most of them
 * share opens it (`jamFirstSong`).
 */
import type { Catalogue } from "./catalogueEn.ts";
import type { DislikedSongs } from "./dislikes.ts";
import { splitCredit } from "./credits.ts";
import { blendedTaste, jamMinimum, jamArtistScore } from "./jamTaste.ts";
import {
  magicTasteMemberId,
  magicArtistKey,
  OWNER_MEMBER_ID,
  type MagicSeed,
  type MagicTasteAccount,
  type MagicTasteMember,
} from "./magicQueue.ts";
import { isTasteAccount } from "./tasteAccount.ts";
import {
  orbitQueueSeeds,
  orbitSongSeed,
  type LibraryIdOf,
  type OrbitQueueSeed,
} from "./orbitQueue.ts";
import { orbitTaste } from "./orbitSummary.ts";
import type { PassOver } from "./queue.ts";
import type { TasteProfile } from "./tasteProfile.ts";
import { ytTrackId } from "./ytMusic.ts";

/**
 * A Jam's seed, and the members (`magicTasteMemberId`) whose orbit it's from
 * (for a shared opener, the members who strongly like it).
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
  readonly ownOrbit: readonly (OrbitQueueSeed & { readonly credit?: string })[];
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
  if (!isTasteAccount(member)) {
    if (!ownTaste) return [];
    const minimum = jamMinimum(ownTaste.songs);
    return [...ownTaste.songs]
      .filter(([, score]) => score >= minimum)
      .sort(([, a], [, b]) => b - a)
      .map(([trackId]): TasteSong => [trackId, null]);
  }
  const libraryId = playableId(member);
  const minimum = jamMinimum(member.summary.taste.songs);
  return member.summary.taste.songs.flatMap(([key, score]): TasteSong[] => {
    if (score < minimum) return [];
    if (key.startsWith(ytTrackId(""))) return [[key, null]];
    const id = libraryId(key);
    return [[id === undefined ? `key:${key}` : String(id), key]];
  });
};

/** A song that could open a Jam (`jamFirstSong`), and the members who strongly like it. */
interface FirstSongCandidate {
  /** Its orbit seed; null for a song only in someone's top taste. */
  readonly seed: OrbitQueueSeed | null;
  readonly trackId: string | null;
  readonly members: string[];
}

interface OrbitEntry {
  readonly member: string;
  readonly seed: OrbitQueueSeed;
  readonly key?: string;
  readonly video?: string | null;
  readonly credit?: string;
}

/** Keep the original credit and identities even when this phone plays a local file. */
const orbitEntries = (
  members: readonly MagicTasteMember[],
  options: JamSeedOptions,
): OrbitEntry[] =>
  members
    .flatMap((member): OrbitEntry[] => {
      const id = magicTasteMemberId(member);
      if (!isTasteAccount(member))
        return options.ownOrbit.map((seed) => ({
          member: id,
          seed,
          ...(seed.credit && { credit: seed.credit }),
        }));
      const playable = options.playableId(member);
      return member.summary.orbit.map((song) => ({
        member: id,
        seed: orbitSongSeed(song, playable),
        key: song.recordingKey,
        video: song.videoId,
        credit: song.credit || song.albumArtist,
      }));
    })
    .filter(({ seed }) => options.ytMusic || seed.from === "library");

/**
 * Every song in the orbit or top taste of any of [members], in the order
 * met, each once by every name it goes by (its seed, its track id and its
 * recording key or video). Orbits supply seeds, only strong scores count members.
 */
const firstSongCandidates = (
  members: readonly MagicTasteMember[],
  options: JamSeedOptions,
  orbit: readonly OrbitEntry[],
  profiles: readonly TasteProfile[],
) => {
  const candidates: FirstSongCandidate[] = [];
  const byName = new Map<string, FirstSongCandidate>();
  const add = (
    names: readonly (string | null)[],
    member: string | null,
    make: () => Omit<FirstSongCandidate, "members">,
  ): void => {
    const known = names
      .map((name) => (name === null ? undefined : byName.get(name)))
      .find((candidate) => candidate !== undefined);
    const candidate = known ?? { ...make(), members: [] };
    if (known === undefined) candidates.push(candidate);
    for (const name of names) if (name !== null) byName.set(name, candidate);
    if (member !== null && !candidate.members.includes(member)) candidate.members.push(member);
  };
  for (const { seed, key, video } of orbit) {
    const trackId = seedTrackId(seed);
    add(
      [
        seedKey(seed),
        trackId,
        key === undefined ? null : `key:${key}`,
        video == null ? null : ytTrackId(video),
      ],
      null,
      () => ({ seed, trackId }),
    );
  }
  for (const member of members)
    for (const [trackId, key] of topTaste(member, options))
      add([trackId, key === null ? null : `key:${key}`], magicTasteMemberId(member), () => ({
        seed: null,
        trackId,
      }));
  // Use the same identities for the blend as for counting strong matches.
  const scoreKey = (candidate: FirstSongCandidate) => candidate.trackId ?? seedKey(candidate.seed!);
  const canonicalTaste = (profile: TasteProfile): TasteProfile => {
    const songs = new Map<string, number>();
    for (const [id, score] of profile.songs) {
      const candidate = byName.get(id);
      const key = candidate ? scoreKey(candidate) : id;
      // A recording and its video represent one preference per person.
      songs.set(key, Math.max(songs.get(key) ?? -Infinity, score));
    }
    return { ...profile, songs };
  };
  const blend = blendedTaste(profiles.map(canonicalTaste));
  const scoreOf = (candidate: FirstSongCandidate) =>
    blend.songs.get(scoreKey(candidate)) ?? -Infinity;
  return { candidates, scoreOf };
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
  { candidates, scoreOf }: ReturnType<typeof firstSongCandidates>,
  members: readonly MagicTasteMember[],
  disliked: DislikedSongs,
): JamQueueSeed | null => {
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

/** Prefer an artist everyone likes. An equal score keeps the first orbit song encountered. */
const artistOpener = (
  orbit: readonly OrbitEntry[],
  profiles: readonly TasteProfile[],
): OrbitEntry | undefined => {
  const score = jamArtistScore(profiles);
  let best: OrbitEntry | undefined;
  let highest = 0;
  for (const entry of orbit) {
    const artists =
      entry.seed.from === "library" ? splitCredit(entry.credit ?? "") : entry.seed.song.artists;
    for (const artist of artists) {
      const value = score(magicArtistKey(artist));
      if (value > highest) {
        highest = value;
        best = entry;
      }
    }
  }
  return best;
};

/**
 * The song a Jam of [members] opens with, and who of them has it: the song
 * strongly liked by the most members, two at least, a tie going
 * to the higher blended score (`blendedTaste`, then the order picked); its
 * members in the order picked. A song only in taste plays from the Library
 * (its title is the Library's).
 * With none shared, try an artist everyone likes, then the owner's orbit, then the
 * first picked guest's. Never a disliked one ([disliked]), nor, with YouTube Music off,
 * one the Library lacks. Null with no such song.
 */
export const jamFirstSong = (
  members: readonly MagicTasteMember[],
  options: JamSeedOptions,
): JamQueueSeed | null => {
  const orbit = orbitEntries(members, options);
  const profiles = members.flatMap((member) => {
    if (!isTasteAccount(member)) return options.ownTaste ? [options.ownTaste] : [];
    const playable = options.playableId(member);
    return [orbitTaste(member.summary, (key) => playable(key) ?? `key:${key}`)];
  });
  const disliked = options.disliked ?? new Set();
  const shared = sharedFirstSong(
    firstSongCandidates(members, options, orbit, profiles),
    members,
    disliked,
  );
  if (shared !== null) return shared;
  const eligible = orbit.filter(({ seed }) => {
    const trackId = seedTrackId(seed);
    return trackId === null || !disliked.has(trackId);
  });
  const guest = members.find(isTasteAccount);
  const opener =
    (profiles.length === members.length ? artistOpener(eligible, profiles) : undefined) ??
    eligible.find((entry) => entry.member === OWNER_MEMBER_ID) ??
    eligible.find((entry) => entry.member === guest?.accountId);
  return opener === undefined ? null : { seed: opener.seed, members: [opener.member] };
};

/**
 * The seeds of a Jam of [members], each once with every member whose orbit
 * holds it: the opener first (`jamFirstSong`, with those who brought it),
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
