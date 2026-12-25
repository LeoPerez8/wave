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
  "./pageOpening": import.meta.resolve("./pageOpening.ts"),
  "@/library/routes": stubModule(
    `${record("openAlbum", "openArtist")}
     export const currentPath = () => globalThis.__pageOpening.path;`,
  ),
  "@/nowPlaying/sheet": stubModule(
    "export const isNowPlayingShown = () => globalThis.__pageOpening.shown;",
  ),
  "@/ytmusic/routes": stubModule(record("openYtAlbum", "openYtArtist", "openYtArtistNamed")),
  "@/settings/ytMusic": stubModule(
    "export const ytMusicEnabled = () => globalThis.__pageOpening.ytMusic;",
  ),
  "@/library/libraryRows": stubModule(
    "export const libraryRows = () => globalThis.__pageOpening.rows;",
  ),
  "@/library/readNamedRows": stubModule(
    "export const readNamedRows = (names) => globalThis.__pageOpening.read(names);",
  ),
};
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    const stub = stubs[specifier];
    return stub === undefined ? nextResolve(specifier, context) : { url: stub, shortCircuit: true };
  },
});
let opening: typeof import("./pageOpening.ts");
let followed: typeof import("./openFollowedArtist.ts");
let opened: unknown[][];
try {
  opening = await import("./pageOpening.ts");
  followed = await import("./openFollowedArtist.ts");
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

const unread = () => Promise.reject(new Error("the Library is in memory: nothing is read"));
const setUp = (state: {
  rows: unknown;
  ytMusic: boolean;
  read?: (names: readonly string[]) => Promise<unknown>;
  path?: string;
  /** Whether the tap is made over Now Playing. */
  shown?: boolean;
}) => {
  Object.assign(globalThis, { __pageOpening: { read: unread, path: "/", shown: true, ...state } });
  opened.length = 0;
};
const goToAlbum = (state: Parameters<typeof setUp>[0], albumId = "MPREb_hounds") => {
  setUp(state);
  opening.openStreamedSongAlbum(song, albumId);
  return [...opened];
};

test("Go to Album on a streamed song of an album the Library has opens the Library album, integrated", () => {
  assert.deepEqual(goToAlbum({ rows, ytMusic: true }), [
    ["openAlbum", 12, hounds, { integrated: true }],
  ]);
});

test("with Now Playing closed, an integrated album's own streamed song opens the album again", () => {
  assert.deepEqual(goToAlbum({ rows, ytMusic: true, shown: false }), [
    ["openAlbum", 12, hounds, { integrated: true, again: true }],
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

test("before the Library is in memory, a tap opens what a read of its names finds", async () => {
  const asked: (readonly string[])[] = [];
  const read = async (names: readonly string[]) => {
    asked.push(names);
    return rows;
  };
  setUp({ rows: null, ytMusic: true, read });
  await opening.openPageFor({
    kind: "album",
    title: "Hounds of Love",
    artists: ["Kate Bush"],
    browseId: "MPREb_hounds",
  });
  await opening.openPageFor({ kind: "artist", name: "Kate Bush", browseId: null });
  assert.deepEqual(opened, [
    ["openAlbum", 12, hounds, { integrated: true }],
    ["openArtist", 3, rows.artists[0], { integrated: true }],
  ]);
  assert.deepEqual(asked, [["Kate Bush"], ["Kate Bush"]]);
});

test("a Library that can't be read, or not in time, opens the YouTube Music page", async (t) => {
  const tap = { kind: "artist", name: "Kate Bush", browseId: "UC_kate" } as const;
  setUp({ rows: null, ytMusic: true });
  await opening.openPageFor(tap);
  assert.deepEqual(opened, [["openYtArtist", "UC_kate", "Kate Bush", undefined]]);

  t.mock.timers.enable({ apis: ["setTimeout"] });
  setUp({ rows: null, ytMusic: true, read: () => new Promise(() => {}) });
  const opens = opening.openPageFor(tap);
  assert.deepEqual(opened, []);
  t.mock.timers.tick(500);
  await opens;
  assert.deepEqual(opened, [["openYtArtist", "UC_kate", "Kate Bush", undefined]]);
});

test("with YT Music off, an album or artist the Library lacks opens its page, which says so", () => {
  setUp({ rows: { ...rows, artists: [], albums: [] }, ytMusic: false });
  void opening.openPageFor({ kind: "artist", name: "Kate Bush", browseId: null });
  void opening.openPageFor({
    kind: "album",
    title: "Hounds of Love",
    artists: ["Kate Bush"],
    browseId: "MPREb_hounds",
  });
  assert.deepEqual(opened, [
    ["openYtArtistNamed", "Kate Bush", false],
    ["openYtAlbum", "MPREb_hounds", undefined],
  ]);
});

test("a followed artist the Library has opens at once, integrated; any other their YouTube Music page", () => {
  setUp({ rows, ytMusic: true });
  void followed.openFollowedArtist({ name: "Kate Bush", ytBrowseId: "UC_kate" });
  void followed.openFollowedArtist({ name: "Björk", ytBrowseId: "UC_bjork" });
  void followed.openFollowedArtist({ name: "Justice" });
  assert.deepEqual(opened, [
    ["openArtist", 3, rows.artists[0], { integrated: true }],
    ["openYtArtist", "UC_bjork", "Björk", undefined],
    ["openYtArtistNamed", "Justice", false],
  ]);
});

/** The app before the Library is in memory, on [path], its reads answered by hand. */
const coldApp = () => {
  const answers: (() => void)[] = [];
  const state = {
    rows: null as unknown,
    ytMusic: true,
    path: "/",
    read: () => new Promise((resolve) => answers.push(() => resolve(rows))),
  };
  setUp(state);
  const app = (globalThis as unknown as { __pageOpening: typeof state }).__pageOpening;
  return { app, answers };
};
const kate = { kind: "artist", name: "Kate Bush", browseId: null } as const;
const justice = { kind: "artist", name: "Justice", browseId: null } as const;

test("a second tap while the first one reads opens one page, the second's, whichever answers first", async () => {
  for (const order of [
    [0, 1],
    [1, 0],
  ]) {
    const { answers } = coldApp();
    const taps = [opening.openPageFor(kate), opening.openPageFor(justice)];
    for (const at of order) answers[at]?.();
    // Both are settled: nobody goes on to look for the first one online.
    assert.deepEqual(await Promise.all(taps), [true, true]);
    assert.deepEqual(opened, [["openYtArtistNamed", "Justice", false]]);
  }
});

test("a tap with the Library in memory by then also takes the reading one's place", async () => {
  const { app, answers } = coldApp();
  const first = opening.openPageFor(kate);
  app.rows = rows;
  void opening.openPageFor(justice);
  answers[0]?.();
  await first;
  assert.deepEqual(opened, [["openYtArtistNamed", "Justice", false]]);
});

test("someone who left the screen while a tap reads isn't moved", async () => {
  const { app, answers } = coldApp();
  const tap = opening.openPageFor(kate);
  app.path = "/search";
  answers[0]?.();
  assert.equal(await tap, true);
  assert.deepEqual(opened, []);
});
