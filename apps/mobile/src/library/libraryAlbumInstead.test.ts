import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";

// A YouTube Music album's page gives way to the Library's album once its read names it (#2579).

const hounds = { id: 12, title: "Hounds of Love", albumArtistIds: [3] };
const compilation = { id: 13, title: "Now 50", albumArtistIds: [4], year: 2001, trackCount: 40 };
const rows = {
  songs: [],
  genres: [],
  artists: [
    { id: 3, name: "Kate Bush" },
    { id: 4, name: "Various Artists" },
  ],
  albums: [hounds, compilation],
};
const app = { rows: rows as unknown, replaced: [] as unknown[][] };
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, __albumInstead: app });

const [{ useLibraryAlbumInstead }] = await loadWithStubs<
  [typeof import("./libraryAlbumInstead.ts")]
>([import.meta.resolve("./libraryAlbumInstead.ts")], {
  "@/nowPlaying/sheet": stubModule("export const isNowPlayingShown = () => false;"),
  "@/library/libraryRows": stubModule(
    "export const libraryRows = () => globalThis.__albumInstead.rows;",
  ),
  "@/library/readNamedRows": stubModule("export const readNamedRows = async () => null;"),
  "@/library/routes": stubModule(`
    export const openAlbum = () => {}, openArtist = () => {}, currentPath = () => "/";
    export const replaceWithAlbum = (...args) => void globalThis.__albumInstead.replaced.push(args);
  `),
  "@/settings/ytMusic": stubModule("export const ytMusicEnabled = () => true;"),
  "@/ytmusic/routes": stubModule(
    "export const openYtAlbum = () => {}, openYtArtist = () => {}, openYtArtistNamed = () => {};",
  ),
});

type Release = Parameters<typeof useLibraryAlbumInstead>[0];

/** The album page showing [release] (null while it's read), in front or not. */
const page = async () => {
  app.replaced.length = 0;
  app.rows = rows;
  let tree: ReactTestRenderer | undefined;
  const Page = (props: { release: Release; inFront: boolean }) => {
    useLibraryAlbumInstead(props.release, props.inFront);
    return null;
  };
  return {
    show: (release: Release, inFront = true) =>
      act(async () => {
        const element = createElement(Page, { release, inFront });
        if (tree === undefined) tree = create(element);
        else tree.update(element);
      }),
    leave: () => act(async () => tree?.unmount()),
  };
};
const facts = { year: null, songCount: 12 };
const read = { ...facts, title: "Hounds of Love (2018 Remaster)", artists: ["Kate Bush"] };

test("a page read as an album the Library has is replaced by the Library's, once", async () => {
  const album = await page();
  await album.show(null);
  assert.deepEqual(app.replaced, []);
  await album.show(read);
  await album.show(read);
  assert.deepEqual(app.replaced, [[12, hounds, { integrated: true }]]);
});

test("a compilation's page is replaced by the Library's compilation", async () => {
  const album = await page();
  await album.show({ ...facts, title: "Now 50", artists: ["Various Artists"], year: 2001 });
  assert.deepEqual(app.replaced, [[13, compilation, { integrated: true }]]);
});

test("a namesake compilation, and a re-recording of the Library's album, stay", async () => {
  const album = await page();
  await album.show({ ...facts, title: "Now 50", artists: ["Various Artists"], year: 2014 });
  await album.show({ ...read, title: "Hounds of Love (Kate's Version)" });
  assert.deepEqual(app.replaced, []);
});

test("another artist's album of the same title stays", async () => {
  const album = await page();
  await album.show({ ...facts, title: "Hounds of Love", artists: ["The Futureheads"] });
  assert.deepEqual(app.replaced, []);
});

test("while another screen is in front it waits, so Back doesn't stay on the YouTube Music copy", async () => {
  const album = await page();
  await album.show(null);
  await album.show(read, false);
  assert.deepEqual(app.replaced, []);
  await album.show(read, true);
  assert.equal(app.replaced.length, 1);
});

test("a page left before its album was read replaces nothing", async () => {
  const album = await page();
  await album.show(null);
  await album.leave();
  assert.deepEqual(app.replaced, []);
});

test("an album that joins the Library while its page is open stays open", async () => {
  const album = await page();
  app.rows = { ...rows, albums: [] };
  await album.show(read);
  app.rows = rows;
  await album.show(read);
  assert.deepEqual(app.replaced, []);
});
