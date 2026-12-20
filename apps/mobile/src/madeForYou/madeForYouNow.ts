import * as Effect from "effect/Effect";

import { libraryChangeVersion } from "@/library/libraryChanges";

import { readGlobalChartIfDue } from "./globalChart";
import type { SmartPlaylist } from "./madeForYou";
import {
  madeForYouPlaylistsOf,
  madeForYouSourcesNow,
  readMadeForYouLibrary,
  sameFields,
  type MadeForYouSources,
} from "./madeForYouInputs";

/** The car's last answer, with what it was worked out from. */
let last: {
  readonly sources: MadeForYouSources;
  readonly version: number;
  readonly playlists: readonly SmartPlaylist[];
} | null = null;

/**
 * Every smart playlist at this moment, in Home's order (Core's
 * `madeForYouPlaylists`): what Android Auto asks when it lists, opens, pages
 * or plays one (spec #2420, "the car evaluates on opening"). The same inputs
 * as Home's `useMadeForYou` (`madeForYouInputs.ts`), read from the Library
 * directly, without screens or shared queries, so a playlist that joins Made
 * for you reaches the car with no change of its own. Worked out once per
 * change: the last answer stands while the Library (`libraryChangeVersion`),
 * the local day and every other source are as they were, so paging a list
 * reads nothing again. New releases for you uses the kept lookup and starts
 * none. Global top draws the kept chart (`home.ytGlobalChart`) with its
 * Library copies while YT Music is on, and, as Home does, asks for a new chart
 * when one is due and the phone is online (`readGlobalChartIfDue`), off the
 * car's path: the next opening has it.
 */
export const madeForYouNow = Effect.gen(function* () {
  const sources = yield* madeForYouSourcesNow;
  if (sources.ytMusic) readGlobalChartIfDue();
  const version = libraryChangeVersion();
  if (last !== null && last.version === version && sameFields(last.sources, sources)) {
    return last.playlists;
  }
  const library = yield* readMadeForYouLibrary(sources);
  const playlists: readonly SmartPlaylist[] = madeForYouPlaylistsOf(sources, library);
  last = { sources, version, playlists };
  return playlists;
});
