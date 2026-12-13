import {
  JAM_MAX_MEMBERS,
  knownPages,
  magicSessionAccounts,
  orbitRecordingKeys,
  type LibraryIdOf,
  type MagicSession,
  type MagicTasteAccount,
} from "@wave/core";
import * as Effect from "effect/Effect";

import { LibraryStore } from "@/library/LibraryStore";

/**
 * Other orbits (spec #1965): this phone's songs of the summary a Magic Queue
 * follows (`MagicSession.tasteMembers`), by recording key, read once per
 * summary. Its taste and dislikes name songs so, and the session ranks this
 * Library's with them.
 */
type OrbitTracks = ReadonlyMap<string, { readonly id: number; readonly playable: boolean }>;

/**
 * The songs read per summary, by account and when it was built: a Jam's
 * every account (at most 6 people), and a few taps on other orbits.
 */
const known = knownPages<OrbitTracks>(JAM_MAX_MEMBERS + 2);

const summaryKey = (owner: MagicTasteAccount): string =>
  `${owner.accountId}\u0000${owner.summary.at}`;

/** The songs read for [owner]'s summary (the same account, built at the same time), if any. */
const readFor = (owner: MagicTasteAccount): OrbitTracks | null =>
  known.get(summaryKey(owner)) ?? null;

/**
 * Reads this phone's songs of [owner]'s summary, unless they were read for
 * it already; a failed read leaves the session to its streamed songs.
 */
export const readOrbitLibrary = (owner: MagicTasteAccount | undefined) =>
  Effect.gen(function* () {
    if (owner === undefined || readFor(owner) !== null) return;
    const store = yield* LibraryStore;
    const tracks = yield* store
      .recordingTracks(orbitRecordingKeys(owner.summary))
      .pipe(Effect.orElseSucceed((): OrbitTracks => new Map()));
    known.set(summaryKey(owner), tracks);
  });

/**
 * This Library's song of each recording key of [owner]'s summary, as last read
 * (`readOrbitLibrary`); with [playable], only a song with a file. Core's
 * `magicSessionTaste` and `magicSessionDisliked` name the Library's songs by it.
 */
export const orbitLibraryId =
  (owner: MagicTasteAccount | undefined, playable = false): LibraryIdOf =>
  (key) => {
    const track = owner === undefined ? undefined : readFor(owner)?.get(key);
    return track === undefined || (playable && !track.playable) ? undefined : track.id;
  };

/**
 * Reads this phone's songs of every account [session] follows
 * (`magicSessionAccounts`), each unless read already (`readOrbitLibrary`).
 */
export const readSessionOrbitLibraries = (session: Pick<MagicSession, "tasteMembers">) =>
  Effect.forEach(magicSessionAccounts(session), readOrbitLibrary, { discard: true });

/**
 * This Library's song of each recording key named by the summaries of the
 * accounts [session] follows, as last read (`readSessionOrbitLibraries`):
 * what Core's `magicSessionTaste` and `magicSessionDisliked` take.
 */
export const sessionOrbitLibraryId = (session: Pick<MagicSession, "tasteMembers">): LibraryIdOf => {
  const ids = magicSessionAccounts(session).map((account) => orbitLibraryId(account));
  return (key) => {
    for (const id of ids) {
      const found = id(key);
      if (found !== undefined) return found;
    }
    return undefined;
  };
};
