/**
 * The YouTube Music song an orbit seed plays (Other orbits, spec #1965; DJ Jam,
 * spec #2118): its stream, or what a search for its recording found.
 */
import { settleUnsearched, type OrbitQueueSeed } from "@wave/core";
import * as Effect from "effect/Effect";

import { searchRecordingInTurn } from "@/ytmusic/askYtMusic";

/** A seed's YouTube Music song: its stream, or what a search for it found; null otherwise. */
export const orbitSeedStream = (seed: OrbitQueueSeed) =>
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
