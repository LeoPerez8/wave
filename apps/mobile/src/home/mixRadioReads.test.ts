import assert from "node:assert/strict";
import { test } from "node:test";
import * as Effect from "effect/Effect";
import type { DiscoverMixSeed } from "@wave/core";
import { createRadioPageCatalog, memoryRadioPageRows } from "../ytmusic/radioPageCatalog.ts";
import { createCachedArtistRadioReader, artistRadioCacheId } from "./cachedArtistRadio.ts";
import { mixRadioCacheIds, readMixRadios } from "./mixRadioReads.ts";

test("Artist mixes start their radios in parallel and reuse pages younger than seven days", async () => {
  const seeds: DiscoverMixSeed[] = Array.from({ length: 4 }, (_, i) => ({
    id: `artist:Artist ${i}`,
    kind: "artist",
    name: `Artist ${i}`,
    from: "library",
  }));
  let now = 1;
  const cache = createRadioPageCatalog(memoryRadioPageRows(), () => now);
  const page = { songs: [], continuation: "next" };
  let requests = 0;
  const finishes: (() => void)[] = [];
  /** Lets the cache answer, off the JS thread, until [count] network reads have started. */
  const started = async (count: number) => {
    for (let i = 0; i < 50 && requests < count; i++)
      await new Promise((resolve) => setTimeout(resolve, 0));
  };
  const read = createCachedArtistRadioReader({
    cache,
    live: () =>
      Effect.callback<typeof page>((resume) => {
        requests++;
        finishes.push(() => resume(Effect.succeed(page)));
      }),
    note: () => Effect.void,
  });
  const cold = Effect.runPromise(readMixRadios(seeds, read));
  await started(4);
  assert.equal(requests, 4, "every network read starts before any response");
  finishes.splice(0).forEach((finish) => finish());
  const result = await cold;
  assert.deepEqual(
    result.map((pages) => pages.map((radio) => radio.artists[0])),
    [["Artist 0"], ["Artist 1"], ["Artist 2"], ["Artist 3"]],
  );
  now += 7 * 86400000 - 1;
  assert.deepEqual(await Effect.runPromise(readMixRadios(seeds, read)), result);
  assert.equal(requests, 4, "fresh radios make no network requests");
  now++;
  // One recently refreshed radio leaves three due at the seven-day boundary.
  await Effect.runPromise(cache.put(artistRadioCacheId("Artist 0"), page));
  const stale = Effect.runPromise(readMixRadios(seeds, read));
  await started(7);
  assert.equal(requests, 7);
  finishes.splice(0).forEach((finish) => finish());
  assert.deepEqual(await stale, result);
});

test("a rerank's cached radios are every artist of every seed", () => {
  const seeds: DiscoverMixSeed[] = [
    { id: "artist:A", kind: "artist", name: "A", from: "library" },
    {
      id: "artist:B",
      kind: "artist",
      name: "B",
      from: "library",
      artists: [
        { id: 1, name: "B" },
        { id: 2, name: "C" },
      ],
    },
  ];
  assert.deepEqual(mixRadioCacheIds(seeds), [
    artistRadioCacheId("A"),
    artistRadioCacheId("B"),
    artistRadioCacheId("C"),
  ]);
});
