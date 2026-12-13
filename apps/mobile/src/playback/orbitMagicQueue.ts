/**
 * A Magic Queue from another account's orbit (spec #1965): seeded by one of
 * its songs or by all 9, it follows that account's taste
 * (`MagicSession.tasteMembers`, one member). Core resolves each seed (`orbitQueueSeeds`):
 * the Library's song of the same recording, else the stream by its video,
 * else a YouTube Music search as an unsearched entry gets (`settleUnsearched`).
 * With YT Music off only Library songs play, and the queue says so. A tap
 * that can start nothing says why in a toast.
 */
import {
  orbitQueueSeeds,
  settleUnsearched,
  type MagicTasteAccount,
  type OrbitQueueSeed,
  type YtSong,
} from "@wave/core";
import * as Effect from "effect/Effect";

import { LibraryStore } from "@/library/LibraryStore";
import { currentLocalisation } from "@/localisation/localisation";
import { showToast } from "@/overlay/toast";
import { ytMusicEnabled } from "@/settings/ytMusic";
import { searchRecordingInTurn } from "@/ytmusic/askYtMusic";

import { startMagicQueue, startStreamedMagicQueue } from "./MagicQueue";
import { orbitLibraryId, readOrbitLibrary } from "./orbitLibrary";

/** A seed's YouTube Music song: its stream, or what a search for it found; null otherwise. */
const streamOf = (seed: OrbitQueueSeed) =>
  Effect.gen(function* () {
    if (seed.from === "stream") return seed.song;
    if (seed.from !== "search") return null;
    const answer = yield* Effect.tryPromise(() => searchRecordingInTurn("playing", seed.song)).pipe(
      Effect.orElseSucceed(() => null),
    );
    if (answer === null) return null;
    const settled = settleUnsearched(seed.song, answer);
    return settled.kind === "found" ? settled.becomes.song : null;
  });

/**
 * Says why a tap on an orbit ([which]) started nothing: YouTube Music is off
 * and the Library lacks its songs, or none could be found to play.
 */
const sayNothingPlays = (which: number | "all"): void => {
  const text = currentLocalisation().strings.playbackText;
  void showToast(
    !ytMusicEnabled()
      ? text.yTMusicIsOffSoOnlyYourLibraryPlays
      : which === "all"
        ? text.couldntStartTheMagicQueue
        : text.couldntPlayTheSong,
  );
};

/**
 * Starts a Magic Queue that follows [owner]'s taste from its orbit's song at
 * [which], or from all 9. When no seed can play nothing starts, and a toast
 * says why (`sayNothingPlays`).
 */
export const startOrbitMagicQueue = (owner: MagicTasteAccount, which: number | "all") =>
  Effect.gen(function* () {
    const store = yield* LibraryStore;
    yield* readOrbitLibrary(owner);
    const { seeds } = orbitQueueSeeds(owner.summary, which, {
      playableId: orbitLibraryId(owner, true),
      ytMusic: ytMusicEnabled(),
    });
    const libraryIds = seeds.flatMap((seed) =>
      seed.from === "library" ? [Number(seed.trackId)] : [],
    );
    const rows = libraryIds.length === 0 ? [] : yield* store.songsByIds(libraryIds);
    // The searches run together: the queue starts once the slowest answers.
    const streamed = (yield* Effect.all(
      seeds.filter((seed) => seed.from !== "library").map(streamOf),
      { concurrency: "unbounded" },
    )).filter((song): song is YtSong => song !== null);
    const start = { tasteMembers: [owner] };
    if (which !== "all") {
      const seed = seeds[0];
      const row = rows[0];
      if (seed?.from === "library" && row !== undefined)
        return yield* startMagicQueue(
          { kind: "track", id: String(row.id), title: seed.title },
          [row],
          [],
          undefined,
          start,
        );
      const song = streamed[0];
      if (song !== undefined) return yield* startStreamedMagicQueue(song, start);
      sayNothingPlays(which);
      return;
    }
    if (rows.length === 0 && streamed.length === 0) {
      sayNothingPlays(which);
      return;
    }
    yield* startMagicQueue(
      { kind: "list", id: `orbit:${owner.accountId}`, title: owner.name },
      rows,
      streamed,
      undefined,
      start,
    );
  });
