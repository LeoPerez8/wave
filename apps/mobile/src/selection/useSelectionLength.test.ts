import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import type { AlbumRow, GenreRow, SongRow } from "@wave/client";
import type { SelectionLength } from "@wave/core";

import type { LibraryRows } from "../library/libraryRows.ts";
import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";
import type { ActionItems } from "../playback/actionTargets.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const MIN = 60_000;
const song = (id: number, minutes: number, genre: string) =>
  ({ id, durationMs: minutes * MIN, albumId: 1, artistIds: [1], genre }) as unknown as SongRow;
const genre = (id: number, name: string): GenreRow => ({ id, name, sort: name, trackCount: 2 });
const nuMetal = genre(1, "Nu Metal");
const metal = genre(2, "Metal");
const funk = genre(3, "Brazilian Funk");

const library = {
  /** Each genre's songs as it lists them: song 2 is in both metals, song 4 is tagged Soul & Funk. */
  listed: { 1: [1, 2], 2: [2, 3], 3: [4] } as Record<number, number[]>,
  reads: [] as number[],
  failing: false,
  rows: {
    songs: [
      song(1, 1, "Nu Metal"),
      song(2, 2, "Metal"),
      song(3, 4, "Metal"),
      song(4, 8, "Soul & Funk"),
    ],
    albums: [] as AlbumRow[],
    artists: [],
    genres: [nuMetal, metal, funk],
  } as LibraryRows,
};
Object.assign(globalThis, { waveLengths: library });

const [{ useSelectionLength }] = await loadWithStubs<[typeof import("./useSelectionLength.ts")]>(
  [import.meta.resolve("./useSelectionLength.ts")],
  {
    "@/library/libraryRows": stubModule(`
      export const libraryRows = () => globalThis.waveLengths.rows;
      export const subscribeLibraryRows = () => () => {};
    `),
    "@/library/sectionSongs": stubModule(`
      export const collectionSongIds = async (kind, id) => {
        globalThis.waveLengths.reads.push(id);
        if (globalThis.waveLengths.failing) throw new Error("read failed");
        return globalThis.waveLengths.listed[id];
      };
    `),
    "@/playback/actionTargets": stubModule(`
      export const genreItemIds = (item) => (item.genres ?? [item]).map((genre) => genre.id);
    `),
  },
);

const family = { name: "Metal", sort: "metal", trackCount: 3, genres: [metal, nuMetal] };
const genres = (...items: readonly object[]) =>
  ({ kind: "genre", items }) as unknown as ActionItems;

test("genres and families last their listed songs, each once, whatever the songs' own tags", async () => {
  const drawn: SelectionLength[] = [];
  function Heading({ target }: { target: ActionItems | null }) {
    drawn.push(useSelectionLength(target));
    return null;
  }
  const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 5)));
  let tree!: ReactTestRenderer;
  await act(() => {
    tree = create(createElement(Heading, { target: null }));
  });
  const lengthOf = async (target: ActionItems | null) => {
    await act(() => tree.update(createElement(Heading, { target })));
    await settle();
    return drawn.at(-1);
  };
  try {
    assert.deepEqual(library.reads, [], "nothing is read until a genre is checked");
    library.failing = true;
    assert.deepEqual(await lengthOf(genres(funk)), { ms: 0, partial: true });
    library.failing = false;
    library.reads.length = 0;
    await lengthOf(null);
    assert.deepEqual(await lengthOf(genres(family)), { ms: 7 * MIN, partial: false });
    assert.deepEqual(await lengthOf(genres(family, nuMetal)), { ms: 7 * MIN, partial: false });
    assert.deepEqual(await lengthOf(genres(funk)), { ms: 8 * MIN, partial: false });
    assert.deepEqual(await lengthOf(genres(funk, metal)), { ms: 14 * MIN, partial: false });
    assert.deepEqual(library.reads.sort(), [1, 2, 3], "each genre is read once");
    // A selection started anew never shows the last one's length.
    await lengthOf(null);
    drawn.length = 0;
    assert.deepEqual(await lengthOf(genres(metal)), { ms: 6 * MIN, partial: false });
    assert.deepEqual([...new Set(drawn.map(({ ms }) => ms))], [0, 6 * MIN]);
  } finally {
    await act(() => tree.unmount());
  }
});
