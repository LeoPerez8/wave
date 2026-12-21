import assert from "node:assert/strict";
import { test } from "node:test";
import type { FollowRelease } from "@wave/core";

import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";

// The Library album a new release's menu is about: the one its card says, or the one its tap opens.

const kept = { id: 4, title: "Kept" };
const found = { id: 5, title: "Found" };
const library = { found: null as typeof found | null, taps: [] as unknown[] };
Object.assign(globalThis, { __releaseAlbum: { library, kept } });

const [{ releaseLibraryAlbum }] = await loadWithStubs<[typeof import("./releaseLibraryAlbum.ts")]>(
  [import.meta.resolve("./releaseLibraryAlbum.ts")],
  {
    "@/library/pageOpening": stubModule(`
      const { library } = globalThis.__releaseAlbum;
      export const withPageDestination = async (tap, then) => {
        library.taps.push(tap);
        return then(library.found === null ? undefined : { kind: "album", album: library.found });
      };`),
    "@/library/LibraryStore": stubModule(
      "export const LibraryStore = { use: (read) => read({ linkRows: (ids) => ids }) };",
    ),
    "@/library/runtime": stubModule(`
      const { kept } = globalThis.__releaseAlbum;
      export const appRuntime = {
        runPromise: async ({ albumId }) => ({ album: albumId === kept.id ? kept : null }),
      };`),
  },
);

const release = (libraryAlbumId: number | null) =>
  ({ title: "Found", libraryAlbumId, browseId: "MPREb_f" }) as unknown as FollowRelease;

test("a release the feed didn't match is the Library album its tap opens", async () => {
  library.found = found;
  assert.equal(await releaseLibraryAlbum(release(null), "Björk"), found);
  assert.deepEqual(library.taps, [
    { kind: "album", title: "Found", artists: ["Björk"], browseId: null },
  ]);
  library.found = null;
  assert.equal(await releaseLibraryAlbum(release(null), "Björk"), null);
});

test("a release the feed matched is that album, or another copy once it's gone", async () => {
  library.found = found;
  assert.equal(await releaseLibraryAlbum(release(4), "Björk"), kept);
  assert.equal(await releaseLibraryAlbum(release(9), "Björk"), found);
});
