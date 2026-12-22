import assert from "node:assert/strict";
import { test } from "node:test";
import type { FollowRelease } from "@wave/core";

import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";

// The Library album a new release's menu is about: the one its card says, or the one its tap opens.
// Its press keeps the menu only when the handler opens it, or asks to, before it returns.

const kept = { id: 4, title: "Kept" };
const found = { id: 5, title: "Found" };
const app = {
  /** The Library in memory, or null before it's read. */
  rows: null as { albums: unknown[] } | null,
  /** What a tap on the release opens in the Library. */
  found: null as typeof found | null,
  taps: [] as unknown[],
  reads: 0,
  held: 0,
  allowed: true,
};
Object.assign(globalThis, { __releaseAlbum: { app, kept } });

const [{ withReleaseLibraryAlbum }] = await loadWithStubs<
  [typeof import("./releaseLibraryAlbum.ts")]
>([import.meta.resolve("./releaseLibraryAlbum.ts")], {
  "@/library/pageOpening": stubModule(`
    const { app } = globalThis.__releaseAlbum;
    export const withPageDestination = async (tap, then) => {
      app.taps.push(tap);
      if (app.rows === null) await null;
      return then(app.found === null ? undefined : { kind: "album", album: app.found });
    };`),
  "@/library/libraryRows": stubModule(
    "export const libraryRows = () => globalThis.__releaseAlbum.app.rows;",
  ),
  "@/motion/pressedRect": stubModule(
    "export const pressedMenuAllowed = () => () => globalThis.__releaseAlbum.app.allowed;",
  ),
  "@/overlay/overlay": stubModule(
    "export const followUp = (work) => { globalThis.__releaseAlbum.app.held++; return work(); };",
  ),
  "@/library/LibraryStore": stubModule(
    "export const LibraryStore = { use: (read) => read({ linkRows: (ids) => ids }) };",
  ),
  "@/library/runtime": stubModule(`
    const { app, kept } = globalThis.__releaseAlbum;
    export const appRuntime = {
      runPromise: async ({ albumId }) => {
        app.reads++;
        return { album: albumId === kept.id ? kept : null };
      },
    };`),
});

const release = (libraryAlbumId: number | null) =>
  ({ title: "Found", libraryAlbumId, browseId: "MPREb_f" }) as unknown as FollowRelease;

const reset = (state: Partial<typeof app>) =>
  Object.assign(app, {
    rows: null,
    found: null,
    taps: [],
    reads: 0,
    held: 0,
    allowed: true,
    ...state,
  });

/** Runs the menu of the release matched with [libraryAlbumId]; what it opened so far, live. */
const menu = (libraryAlbumId: number | null) => {
  const opened: unknown[] = [];
  const done = withReleaseLibraryAlbum(release(libraryAlbumId), "Björk", (owned) => {
    opened.push(owned);
  });
  return { opened, done };
};

test("with the Library in memory the menu opens before the press returns, reading nothing", () => {
  reset({ rows: { albums: [kept, found] }, found });
  assert.deepEqual(menu(4).opened, [kept]);
  assert.deepEqual(menu(null).opened, [found]);
  // The matched album is gone: another copy of it.
  assert.deepEqual(menu(9).opened, [found]);
  reset({ rows: { albums: [] } });
  assert.deepEqual(menu(null).opened, [null]);
  assert.deepEqual(app.taps, [
    { kind: "album", title: "Found", artists: ["Björk"], browseId: null },
  ]);
  assert.equal(app.reads, 0);
});

test("before the Library is in memory the menu waits for its album, the press held", async () => {
  reset({ found });
  const matched = menu(4);
  assert.deepEqual([matched.opened, app.held], [[], 1]);
  await matched.done;
  assert.deepEqual(matched.opened, [kept]);
  const gone = menu(9);
  await gone.done;
  assert.deepEqual(gone.opened, [found]);
});

test("a finger that moved away while the album is read opens no menu", async () => {
  reset({ found });
  const moved = menu(4);
  app.allowed = false;
  await moved.done;
  assert.deepEqual(moved.opened, []);
});
