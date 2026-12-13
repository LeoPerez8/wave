/**
 * A DJ Jam's seeds (docs/spec.md, DJ Jam; spec #2118): every account
 * member's orbit songs, and the owner's In your orbit songs when the owner is
 * in it, each knowing whose orbit it's from, so each batch's radios take
 * turns among the members (`magicBatchRadios`). The first song opens it.
 */
import { en } from "./catalogueEn.ts";
import {
  magicTasteMemberId,
  type MagicSeed,
  type MagicTasteAccount,
  type MagicTasteMember,
} from "./magicQueue.ts";
import { orbitQueueSeeds, type LibraryIdOf, type OrbitQueueSeed } from "./orbitQueue.ts";
import type { OrbitSong } from "./orbitSummary.ts";

/** A Jam's seed, and the members (`magicTasteMemberId`) whose orbit it's from. */
export interface JamQueueSeed {
  readonly seed: OrbitQueueSeed;
  readonly members: readonly string[];
}

/**
 * The song a Jam of [members] opens with: the top orbit song of the first
 * member who isn't the owner, with who that is; null with no such member.
 */
export const jamFirstSong = (
  members: readonly MagicTasteMember[],
): { readonly accountId: string; readonly song: OrbitSong } | null => {
  const first = members.find((member): member is MagicTasteAccount => !("owner" in member));
  const song = first?.summary.orbit[0];
  return first === undefined || song === undefined ? null : { accountId: first.accountId, song };
};

/** What tells two seeds of the same song apart from others: its Library song, video or search. */
const seedKey = (seed: OrbitQueueSeed): string =>
  seed.from === "library"
    ? `library:${seed.trackId}`
    : seed.from === "stream"
      ? `stream:${seed.song.videoId}`
      : `search:${seed.song.title.toLowerCase()}\u0000${seed.song.artists.join(",").toLowerCase()}`;

/**
 * The seeds of a Jam of [members], each once with every member whose orbit
 * holds it: the first song first (`jamFirstSong`), then each member's orbit
 * in their order, the owner's In your orbit songs ([ownOrbit]) for the
 * owner. An account's songs play as an orbit's do (`orbitQueueSeeds`: this
 * Library's file by recording key, [playableId] of the account, else a stream,
 * else a search); with YouTube Music off ([ytMusic]) only the Library's do.
 */
export const jamQueueSeeds = (
  members: readonly MagicTasteMember[],
  {
    playableId,
    ytMusic,
    ownOrbit,
  }: {
    readonly playableId: (account: MagicTasteAccount) => LibraryIdOf;
    readonly ytMusic: boolean;
    readonly ownOrbit: readonly OrbitQueueSeed[];
  },
): readonly JamQueueSeed[] => {
  const seeds = new Map<string, { seed: OrbitQueueSeed; members: string[] }>();
  const add = (seed: OrbitQueueSeed, member: string): void => {
    if (!ytMusic && seed.from !== "library") return;
    const key = seedKey(seed);
    const known = seeds.get(key);
    if (known === undefined) seeds.set(key, { seed, members: [member] });
    else if (!known.members.includes(member)) known.members.push(member);
  };
  const opening = jamFirstSong(members);
  const ofAccount = (account: MagicTasteAccount, which: number | "all") =>
    orbitQueueSeeds(account.summary, which, { playableId: playableId(account), ytMusic }).seeds;
  if (opening !== null) {
    const account = members.find(
      (member): member is MagicTasteAccount =>
        !("owner" in member) && member.accountId === opening.accountId,
    )!;
    for (const seed of ofAccount(account, 0)) add(seed, account.accountId);
  }
  for (const member of members) {
    const id = magicTasteMemberId(member);
    const own = "owner" in member ? ownOrbit : ofAccount(member, "all");
    for (const seed of own) add(seed, id);
  }
  return [...seeds.values()];
};

/**
 * What a Jam of [members] is seeded by: a list of their orbits, named by
 * their account ids (the owner's not among them). Up Next names it from the
 * members (`magicQueueLabel`), never from this.
 */
export const jamSeed = (members: readonly MagicTasteMember[]): MagicSeed => ({
  kind: "list",
  id: `jam:${members.flatMap((member) => ("owner" in member ? [] : [member.accountId])).join(",")}`,
  title: en.dj.modeJam,
});
