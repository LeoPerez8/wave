/**
 * A DJ Jam's fair batches (docs/spec.md, DJ Jam; spec #2118): once a batch is
 * ranked with the blended taste, its places are shared among the taste
 * members, so everyone gets a turn in every batch. Each song picked keeps its
 * attribution, the members whose taste scored it, which Up Next draws in the
 * adder cell collaborative playlists use.
 */
import { initialOf, type EntryAdder } from "./collaborativePage.ts";
import {
  magicSessionIsJam,
  magicTasteMemberId,
  type MagicSession,
  type MagicSong,
} from "./magicQueue.ts";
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
 * A Jam batch's songs by shares, a step per candidate: [ranked] walked in
 * order, a song taken while any member whose taste scores it
 * (`jamSongMembers`) still has places in their share ([size] shared by
 * `shares`), and counted for each of them, so a shared song fills several
 * shares at once. What's left of the shares is left for the ranking to fill.
 */
export function* jamSharedBatchSteps<S extends MagicSong>(
  ranked: Iterable<S>,
  tastes: readonly JamMemberTaste[],
  size: number,
  batch: number,
): Generator<void, S[]> {
  const left = shares(tastes.length, size, batch);
  const at = new Map(tastes.map(({ member }, index) => [member, index]));
  const picked: S[] = [];
  const seen = new Set<string>();
  for (const song of ranked) {
    yield;
    if (picked.length >= size || left.every((places) => places <= 0)) break;
    if (seen.has(song.trackId)) continue;
    seen.add(song.trackId);
    const due = jamSongMembers(song, tastes)
      .map((member) => at.get(member)!)
      .filter((index) => left[index]! > 0);
    if (due.length === 0) continue;
    picked.push(song);
    for (const index of due) left[index]! -= 1;
  }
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
      return "owner" in member
        ? [{ name: owner.name, photoUrl: owner.photoUrl, orbit: null }]
        : [{ name: member.name, photoUrl: member.photo ?? null, orbit: member.name }];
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
