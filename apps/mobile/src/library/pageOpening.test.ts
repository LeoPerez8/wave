import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";

import { stubModule } from "../perf/reactCompilerBuilds.ts";

// Where a streamed song's Go to Album leads (#2579): the routes it opens are stubbed and recorded.
const calls = stubModule("export const calls = [];");
const record = (...names: string[]) =>
  `import { calls } from ${JSON.stringify(calls)};
   ${names
     .map(
       (name) =>
         `export const ${name} = (...args) => void calls.push([${JSON.stringify(name)}, ...args]);`,
     )
     .join("\n")}`;
const stubs: Record<string, string> = {
  "@/library/routes": stubModule(record("openAlbum", "openArtist")),
  "@/ytmusic/routes": stubModule(record("openYtAlbum", "openYtArtist", "openYtArtistNamed")),
  "@/settings/ytMusic": stubModule(
    "export const ytMusicEnabled = () => globalThis.__pageOpening.ytMusic;",
  ),
  "@/library/libraryRows": stubModule(
    "export const libraryRows = () => globalThis.__pageOpening.rows;",
  ),
};
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    const stub = stubs[specifier];
    return stub === undefined ? nextResolve(specifier, context) : { url: stub, shortCircuit: true };
  },
});
let opening: typeof import("./pageOpening.ts");
let opened: unknown[][];
try {
  opening = await import("./pageOpening.ts");
  ({ calls: opened } = (await import(calls)) as { calls: unknown[][] });
} finally {
  hooks.deregister();
}

const hounds = { id: 12, title: "Hounds of Love", albumArtistIds: [3] };
const rows = { songs: [], genres: [], artists: [{ id: 3, name: "Kate Bush" }], albums: [hounds] };
const song = {
  album: "Hounds of Love (2018 Remaster)",
  artists: ["Kate Bush"],
  artworkUrl: "https://a/hounds.jpg",
};

const goToAlbum = (state: { rows: unknown; ytMusic: boolean }, albumId = "MPREb_hounds") => {
  Object.assign(globalThis, { __pageOpening: state });
  opened.length = 0;
  opening.openStreamedSongAlbum(song, albumId);
  return [...opened];
};

test("Go to Album on a streamed song of an album the Library has opens the Library album, integrated", () => {
  assert.deepEqual(goToAlbum({ rows, ytMusic: true }), [
    ["openAlbum", 12, hounds, { integrated: true }],
  ]);
});

test("Go to Album on a streamed song of an album the Library lacks opens its YouTube Music page", () => {
  const other = { ...rows, albums: [] };
  assert.deepEqual(goToAlbum({ rows: other, ytMusic: true }), [
    [
      "openYtAlbum",
      "MPREb_hounds",
      { title: "Hounds of Love (2018 Remaster)", line: "", artworkUrl: "https://a/hounds.jpg" },
    ],
  ]);
});

test("before the Library is read, Go to Album opens the YouTube Music page without waiting", () => {
  assert.deepEqual(goToAlbum({ rows: null, ytMusic: true })[0]?.[0], "openYtAlbum");
});
