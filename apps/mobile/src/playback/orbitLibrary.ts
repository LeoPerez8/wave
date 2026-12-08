import { orbitRecordingKeys, type LibraryIdOf, type MagicTasteOwner } from "@wave/core";
import * as Effect from "effect/Effect";

import { LibraryStore } from "@/library/LibraryStore";

/**
 * Other orbits (spec #1965): this phone's songs of the summary a Magic Queue
 * follows (`MagicSession.tasteOwner`), by recording key, read once per
 * summary. Its taste and dislikes name songs so, and the session ranks this
 * Library's with them.
 */
type OrbitTracks = ReadonlyMap<string, { readonly id: number; readonly playable: boolean }>;

/** How many summaries' songs are kept: the session's, and a few taps on other orbits. */
const KEPT = 4;

/** The songs read per summary, by account and when it was built, the latest read last. */
const known = new Map<string, OrbitTracks>();

const summaryKey = (owner: MagicTasteOwner): string =>
  `${owner.accountId}\u0000${owner.summary.at}`;

/** The songs read for [owner]'s summary (the same account, built at the same time), if any. */
const readFor = (owner: MagicTasteOwner): OrbitTracks | null =>
  known.get(summaryKey(owner)) ?? null;

/**
 * Reads this phone's songs of [owner]'s summary, unless they were read for
 * it already; a failed read leaves the session to its streamed songs.
 */
export const readOrbitLibrary = (owner: MagicTasteOwner | undefined) =>
  Effect.gen(function* () {
    if (owner === undefined || readFor(owner) !== null) return;
    const store = yield* LibraryStore;
    const tracks = yield* store
      .recordingTracks(orbitRecordingKeys(owner.summary))
      .pipe(Effect.orElseSucceed((): OrbitTracks => new Map()));
    known.delete(summaryKey(owner));
    known.set(summaryKey(owner), tracks);
    for (const key of known.keys()) {
      if (known.size <= KEPT) break;
      known.delete(key);
    }
  });

/**
 * This Library's song of each recording key of [owner]'s summary, as last read
 * (`readOrbitLibrary`); with [playable], only a song with a file. Core's
 * `magicSessionTaste` and `magicSessionDisliked` name the Library's songs by it.
 */
export const orbitLibraryId =
  (owner: MagicTasteOwner | undefined, playable = false): LibraryIdOf =>
  (key) => {
    const track = owner === undefined ? undefined : readFor(owner)?.get(key);
    return track === undefined || (playable && !track.playable) ? undefined : track.id;
  };
