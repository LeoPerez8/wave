import assert from "node:assert/strict";
import { test } from "node:test";

import type { CatalogSong, DjAudioFeatures } from "@wave/core";
import * as Effect from "effect/Effect";

import { magicQueueMoodInputs } from "./magicQueueMood.ts";

const features: DjAudioFeatures = { energy: 0.7, valence: 0.4, acousticness: 0.2, mode: 1 };
const catalog: readonly CatalogSong[] = [
  {
    song: {
      videoId: "video-1",
      title: "Song",
      artists: ["Artist"],
      album: null,
      albumId: null,
      durationMs: 180_000,
      artworkUrl: null,
      explicit: false,
    },
    firstSeenAt: 1,
    lastSeenAt: 2,
    radios: [],
  },
];

test("Magic Queue mood inputs preserve cached features and key genres by video id", async () => {
  const readIds: string[][] = [];
  const store = {
    djCatalogMoodFeatures: () => Effect.succeed(new Map([["video-1", features]])),
    djLibraryMoodFeatures: () => Effect.succeed(new Map([["42", features]])),
    songGenres: (ids: readonly (number | string)[]) => {
      readIds.push([...ids].map(String));
      return Effect.succeed([{ id: "video-1", genre: "Rock" }]);
    },
  };

  const inputs = await Effect.runPromise(magicQueueMoodInputs(store, catalog, ["energy"]));

  assert.deepEqual(inputs, {
    moodFeatures: new Map([["video-1", features]]),
    libraryMoodFeatures: new Map([["42", features]]),
    moodGenres: new Map([["video-1", "Rock"]]),
  });
  assert.deepEqual(readIds, [["video-1"]]);
});

test("Magic Queue mood inputs skip cached reads when no mood is selected", async () => {
  const calls: string[] = [];
  const store = {
    djCatalogMoodFeatures: () => {
      calls.push("catalog");
      return Effect.succeed(new Map<string, DjAudioFeatures>());
    },
    djLibraryMoodFeatures: () => {
      calls.push("library");
      return Effect.succeed(new Map<string, DjAudioFeatures>());
    },
    songGenres: () => {
      calls.push("genres");
      return Effect.succeed([]);
    },
  };

  const inputs = await Effect.runPromise(magicQueueMoodInputs(store, catalog, []));

  assert.deepEqual(inputs, {
    moodFeatures: new Map(),
    libraryMoodFeatures: new Map(),
    moodGenres: new Map(),
  });
  assert.deepEqual(calls, []);
});
