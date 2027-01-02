import assert from "node:assert/strict";
import { test } from "node:test";
import { releaseAnswerKey } from "@wave/core";
import { saveReleaseAnswer } from "@wave/client/db/releaseDates";
import {
  asyncReadClient,
  closeTestDatabase,
  openTestDatabase,
  type TestDatabase,
} from "@wave/client/testing";
import * as Effect from "effect/Effect";

import { loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";

/** The phone's SQLite: wave.db is `phone.library`, and the settings hold no older answers. */
const expoSqlite = stubModule(`
  export const phone = {};
  export const openDatabaseSync = () => ({ execSync: () => {} });
  export const openDatabaseAsync = async (name) => name === "wave.db" ? phone.reader : {
    getAllAsync: async () => [], runAsync: async () => {}, closeAsync: async () => {},
  };
`);

test("a song downloaded after a restart gets the release date Wave found before it", async () => {
  // docs/spec/playlists.md: a YT Music entry has no file, so the date the lookup found for it is
  // written when the song is downloaded.
  const song = { title: "Running Up That Hill", artist: "Kate Bush", album: null };
  const library = await openTestDatabase();
  saveReleaseAnswer(library, releaseAnswerKey(song), {
    date: "1985-08-05",
    source: "first-release",
    retryAt: null,
  });

  const [{ LibraryStore, layer }, { downloadReleaseDate }, { phone }] = await loadWithStubs<
    [
      typeof import("./LibraryStore.ts"),
      typeof import("./releaseAnswers.ts"),
      { readonly phone: { library?: TestDatabase; reader?: ReturnType<typeof asyncReadClient> } },
    ]
  >(
    [
      import.meta.resolve("./LibraryStore.ts"),
      import.meta.resolve("./releaseAnswers.ts"),
      expoSqlite,
    ],
    {
      ...nativeStubs(),
      "expo-sqlite": expoSqlite,
      "drizzle-orm/expo-sqlite": stubModule(`
      import { phone } from ${JSON.stringify(expoSqlite)};
      export const drizzle = () => phone.library;
    `),
      "expo-sqlite/kv-store": stubModule(`
      export const Storage = {
        getItemSync: () => null, setItemSync: () => {}, removeItemSync: () => {},
        getItemAsync: async () => null,
      };
    `),
      "@/lib/backgroundWork": stubModule(`
      export const namedAsyncWork = (name, run) => run();
      export const freeTurn = async () => {};
    `),
    },
  );
  phone.library = library;
  phone.reader = asyncReadClient(library);
  const frames = globalThis.requestAnimationFrame;
  globalThis.requestAnimationFrame = (draw) => {
    setImmediate(() => draw(performance.now()));
    return 0;
  };
  try {
    await Effect.runPromise(LibraryStore.use(() => Effect.void).pipe(Effect.provide(layer)));
    // The answers come in just after the Library opens, once it has drawn.
    for (let wait = 0; wait < 100 && downloadReleaseDate(song) === null; wait++)
      await new Promise((resolve) => setTimeout(resolve, 10));
    assert.equal(downloadReleaseDate(song), "1985-08-05");
  } finally {
    globalThis.requestAnimationFrame = frames;
    closeTestDatabase(library);
  }
});
