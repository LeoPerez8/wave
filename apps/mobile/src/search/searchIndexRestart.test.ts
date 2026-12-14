import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { test } from "node:test";
import * as core from "../../../../packages/core/src/index.ts";

test("Search drops a late scan read across restart and removes missing rows by ID", async () => {
  const turns: (() => void)[] = [];
  const drain = async () => {
    for (let n = 0; n < 50; n++) {
      turns.shift()?.();
      await Promise.resolve();
    }
    assert.equal(turns.length, 0);
  };
  const old = { id: 1, title: "Old", artist: "Singer", album: "Album" };
  const fresh = { ...old, title: "Fresh" };
  let songs = [old];
  let reads = 0;
  const patches: number[][] = [];
  const delayed = Promise.withResolvers<typeof songs>();
  let change: (event: core.LibraryChange) => void;
  const lists = Object.fromEntries(
    ["songs", "albums", "artists", "genres", "playlists"].map((name) => [
      name,
      { reads: { tracks: true }, read: name },
    ]),
  );
  const deps = {
    ...core,
    libraryListQueries: lists,
    registerPerfMeta: () => {},
    perfMark: () => {},
    whenFree: (run: () => void) => turns.push(run),
    inSlice: (_name: string, run: () => void) => run(),
    onLibraryChange: (listen: typeof change) => {
      change = listen;
      return () => {};
    },
    publishLibraryRows: () => {},
    LibraryStore: {
      use: (read: (store: unknown) => unknown) =>
        read({
          songsWithIds: (ids: number[]) => {
            patches.push(ids);
            return patches.length === 1 ? delayed.promise : [];
          },
        }),
    },
    appRuntime: {
      runPromise: async (read: unknown) => {
        if (read === "songs") {
          reads++;
          return songs;
        }
        return typeof read === "string" ? [] : read;
      },
    },
    useEffect: () => {},
    useMemo: (read: () => unknown) => read(),
    useSightedStore: (_subscribe: unknown, read: () => unknown) => read(),
    libraryFinderOver: () => () => null,
  };
  const source = readFileSync(new URL("./searchIndex.ts", import.meta.url), "utf8")
    .replace(/import[\s\S]*?from "[^"]+";/g, "")
    .replace(/export /g, "");
  const api = new Function(
    ...Object.keys(deps),
    stripTypeScriptTypes(source) + "\nreturn { startSearchIndex, useSearchIndex };",
  )(...Object.values(deps)) as typeof import("./searchIndex");
  const stop = api.startSearchIndex();
  await drain();
  assert.equal(api.useSearchIndex(true)?.index.search("old").top?.name, "Old");
  change!({ kind: "tracks", ids: [1], burst: true });
  await drain();
  stop();
  songs = [fresh];
  const finish = api.startSearchIndex();
  await drain();
  delayed.resolve([old]);
  await drain();
  assert.equal(api.useSearchIndex(true)?.index.search("fresh").top?.name, "Fresh");
  change!({ kind: "tracks", ids: [1] });
  await drain();
  assert.deepEqual(api.useSearchIndex(true)?.songs, []);
  assert.equal(api.useSearchIndex(true)?.index.search("fresh").top, null);
  assert.equal(reads, 2);
  assert.deepEqual(patches, [[1], [1]]);
  finish();
});
