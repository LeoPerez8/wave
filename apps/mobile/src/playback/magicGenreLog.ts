/**
 * Writes one app log line for each batch a Magic Queue adds: how many of its streamed candidates
 * have a genre known (docs/spec.md, App log, Magic Queue genres; Core's `magicGenreCoverageLine`).
 */
import { magicGenreCoverageLine, magicGenreCoverageSteps, type MagicRanking } from "@wave/core";
import { lastFmFills } from "@wave/client/genreClassifier";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";

import { freeTurnEffect } from "@/lib/backgroundWork";
import { namedWork, runSteps } from "@/lib/stepped";
import { appLog } from "@/log/appLog";

/**
 * Counts what a queued batch's [rankings] read, [taken] being its tracks: on free turns, with
 * nothing read but the Last.fm index that ships with Wave.
 */
export const logMagicGenres = (
  rankings: readonly MagicRanking[],
  taken: readonly string[],
): Effect.Effect<void> =>
  Effect.gen(function* () {
    yield* freeTurnEffect;
    const fills = yield* Effect.promise(lastFmFills);
    const coverage = yield* runSteps(
      magicGenreCoverageSteps(rankings, new Set(taken), ({ title, artists, album, durationMs }) =>
        fills({ title, credit: artists.join(", "), album, durationMs: durationMs ?? 0 }),
      ),
      freeTurnEffect,
    );
    appLog("info", "MagicQueue", magicGenreCoverageLine(coverage));
  }).pipe(
    Effect.catchCause((cause) =>
      Effect.sync(() => {
        const error = Cause.squash(cause);
        // Its message could hold a song's name.
        const why = error instanceof Error ? error.name : typeof error;
        appLog("warn", "MagicQueue", `Magic Queue batch genres not counted: ${why}`);
      }),
    ),
    namedWork("Magic Queue genre log"),
  );
