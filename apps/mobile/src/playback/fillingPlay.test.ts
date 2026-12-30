import assert from "node:assert/strict";
import { test } from "node:test";

import { loadWithStubs, stubImports } from "../perf/renderHarness.ts";

const harness = { filling: null as unknown, plays: 0 };
Object.assign(globalThis, { __fillingPlayTest: harness });
const shared = "globalThis.__fillingPlayTest";

const actionsUrl = import.meta.resolve("./actions.ts");
const [{ playDiscoverSongs }] = await loadWithStubs<[typeof import("./actions.ts")]>(
  [actionsUrl],
  stubImports([actionsUrl], /^(@wave\/|effect\/)/, {
    "@/library/runtime": { appRuntime: "{ runPromise: (work) => Effect.runPromise(work) }" },
    "@/settings/ytMusic": { ytMusicEnabled: "() => true" },
    "./fillingPlay": {
      fillingPlay: `{ get: () => ${shared}.filling, set: (next) => { ${shared}.filling = next; } }`,
    },
    "./Queue": {
      Queue: `Effect.succeed({ dispatch: () => Effect.sync(() => { ${shared}.plays += 1; }) })`,
    },
  }),
);

const mix = () => ({ kind: "discoverMix", id: "followed-artists" }) as const;
const songs = [{ source: "stream", song: { videoId: "a", artists: ["Ana"] } }] as never;

test("playing a list ends an earlier play of the same list still adding its songs", async () => {
  const filling = mix();
  harness.filling = filling;
  await playDiscoverSongs(songs, undefined, filling);
  assert.equal(harness.filling, filling, "the play's own start keeps it filling");
  await playDiscoverSongs(songs, 0, mix());
  assert.equal(harness.filling, null);
  assert.equal(harness.plays, 2);
});
