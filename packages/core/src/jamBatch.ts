/**
 * A DJ Jam's fair batches (docs/spec.md, DJ Jam; spec #2118): once a batch is
 * ranked with the blended taste, its places are shared among the taste
 * members, so everyone gets a turn in every batch. Each song picked keeps its
 * attribution, the members whose taste scored it, which Up Next draws in the
 * adder cell collaborative playlists use.
 */
import { jamTurnMatch } from "./jamTaste.ts";
import { initialOf, type EntryAdder } from "./collaborativePage.ts";
import {
  magicSessionIsJam,
  magicTasteMemberId,
  type MagicSession,
  type MagicSong,
} from "./magicQueue.ts";
import { isTasteAccount } from "./tasteAccount.ts";
import { tasteWeight, type TasteProfile } from "./tasteProfile.ts";

/**
 * A Jam member's taste on this phone (`magicSessionMemberTastes`): the member
 * by `magicTasteMemberId`, and their taste profile, null while unknown (the
 * owner's, before it's read), which scores nothing.
 */
export interface JamMemberTaste {
  readonly member: string;
  readonly taste: TasteProfile | null;
}

/**
 * The members of [tastes] whose taste scores [song] (raises its weight in a
 * pick), strongest first, ties in the members' order.
 */
export const jamSongMembers = (song: MagicSong, tastes: readonly JamMemberTaste[]): string[] =>
  tastes
    .flatMap(({ member, taste }) => {
      const weight = taste === null ? 1 : tasteWeight(taste, song);
      return weight > 1 ? [{ member, weight }] : [];
    })
    .sort((a, b) => b.weight - a.weight)
    .map(({ member }) => member);

/**
 * Each of [members] members' share of a batch of [size] places: equal, the
 * remainder's extra places going to the members from a point that moves on
 * with each batch ([batch], the batches taken before), so no member keeps
 * them.
 */
const shares = (members: number, size: number, batch: number): number[] => {
  const base = Math.floor(size / members);
  const extra = size % members;
  const from = (batch * extra) % members;
  return Array.from(
    { length: members },
    (_, at) => base + ((at - from + members) % members < extra ? 1 : 0),
  );
};

/**
 * A batch's places for songs new to the owner: [places] of them, the songs
 * [isNew] says are new (Adjust's New music share).
 */
export interface JamNewMusic<S> {
  readonly places: number;
  readonly isNew: (song: S) => boolean;
}

/**
 * A Jam batch's songs by shares, a step per candidate: [ranked] walked in
 * order, a song taken while any member with a strong match
 * still has places in their share ([size] shared by
 * `shares`), and counted for each of them, so a shared song fills several
 * shares at once. With [newMusic], new songs take no more than its places
 * and the others no more than the rest, so the shares keep New music's share.
 * The songs in [lastResort] come after them, only for the members whose taste
 * strongly matches none of [ranked], taken or not. What's left of the shares is left for
 * the ranking to fill.
 */
export function* jamSharedBatchSteps<S extends MagicSong>(
  ranked: Iterable<S>,
  lastResort: Iterable<S>,
  tastes: readonly JamMemberTaste[],
  size: number,
  batch: number,
  newMusic?: JamNewMusic<S>,
): Generator<void, S[]> {
  const left = shares(tastes.length, size, batch);
  const matches = tastes.map(({ taste }) => jamTurnMatch(taste));
  const picked: S[] = [];
  const seen = new Set<string>();
  // The members with a strong match in [ranked].
  const served = new Set<number>();
  // Places left for new songs and for the others.
  const room = { new: newMusic?.places ?? size, other: size - (newMusic?.places ?? 0) };
  function* take(songs: Iterable<S>, last: boolean): Generator<void> {
    for (const song of songs) {
      yield;
      if (picked.length >= size || left.every((places) => places <= 0)) return;
      if (seen.has(song.trackId)) continue;
      seen.add(song.trackId);
      const members = matches.flatMap((match, index) => (match(song) ? [index] : []));
      if (!last) for (const index of members) served.add(index);
      const kind = newMusic === undefined || newMusic.isNew(song) ? "new" : "other";
      if (newMusic !== undefined && room[kind] <= 0) continue;
      const due = members.filter((index) => left[index]! > 0 && !(last && served.has(index)));
      if (due.length === 0) continue;
      picked.push(song);
      room[kind] -= 1;
      for (const index of due) left[index]! -= 1;
    }
  }
  yield* take(ranked, false);
  yield* take(lastResort, true);
  return picked;
}

/**
 * The members whose taste brought [trackId] into [session], a Jam
 * (`MagicSession.jamAttribution`), strongest first; none for a song no
 * member's taste scored, or outside a Jam.
 */
export const magicJamAttribution = (
  session: Pick<MagicSession, "jamAttribution"> | null,
  trackId: string,
): readonly string[] => session?.jamAttribution?.[trackId] ?? [];

/** The owner, as Up Next's adder cell draws them in a Jam: their account's name and photo. */
export interface JamOwnerLook {
  readonly name: string;
  readonly photoUrl: string | null;
}

/**
 * Up Next's adder cell for [trackId] over [session], a Jam: the first member
 * whose taste brought it (their photo, else initial), the others stacked
 * after (`more`), and whose orbits it's from for the spoken label (`orbits`,
 * null for the owner, drawn as [owner]). Null outside a Jam, or for a song
 * no member brought.
 */
export const jamEntryAdder = (
  session: MagicSession | null,
  trackId: string,
  owner: JamOwnerLook,
): EntryAdder | null => {
  if (session === null || !magicSessionIsJam(session)) return null;
  const members = new Map(
    (session.tasteMembers ?? []).map((member) => [magicTasteMemberId(member), member] as const),
  );
  const looks = magicJamAttribution(session, trackId).flatMap(
    (id): { name: string; photoUrl: string | null; orbit: string | null }[] => {
      const member = members.get(id);
      if (member === undefined) return [];
      return isTasteAccount(member)
        ? [{ name: member.name, photoUrl: member.photo ?? null, orbit: member.name }]
        : [{ name: owner.name, photoUrl: owner.photoUrl, orbit: null }];
    },
  );
  const [first, ...more] = looks;
  if (first === undefined) return null;
  return {
    initial: initialOf(first.name),
    name: first.name,
    photoUrl: first.photoUrl,
    more: more.map(({ name, photoUrl }) => ({ initial: initialOf(name), photoUrl })),
    orbits: looks.map(({ orbit }) => orbit),
  };
};
