/**
 * Each way to start a Magic Queue on the phone names itself (docs/spec.md, App log, Magic Queue
 * plays). Another account's orbit and a Jam are in their own tests, and Core names DJ's.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { beforeEach, test } from "node:test";
import { setImmediate } from "node:timers/promises";

import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";

const HARNESS = "__magicQueueStartsTest";
const harness = {
  /** The queues started: from a Library song or a stream, and from where. */
  started: [] as string[],
  /** How the song link ends. */
  ending: null as unknown,
};
Object.assign(globalThis, { [HARNESS]: harness });
const shared = `globalThis.${HARNESS}`;

const MODULES = [
  "./magicQueueStart.ts",
  "./mixedSongsActions.ts",
  "./itemActions.ts",
  "../home/magicQueueSection.ts",
  "../home/inYourOrbit.ts",
  "../search/playSearchSong.ts",
  "../ytmusic/YtSongActions.tsx",
  "../library/openSongLink.ts",
].map((path) => import.meta.resolve(path));

const start = (kind: string, how: string) =>
  `(...args) => Effect.sync(() => { ${shared}.started.push(${kind} + " " + args[${how}].startedFrom); return true; })`;
const magicQueue = {
  startMagicQueue: start(`"library"`, "4"),
  startStreamedMagicQueue: start(`(args[2] ? "stream's file" : "stream")`, "1"),
};
const finder = { currentLibraryFinder: `async () => () => null` };
const runtime = { appRuntime: `{ runPromise: (work) => Effect.runPromise(work) }` };

/** What the starts need of their imports, by export. */
const FAKES: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  "@/playback/MagicQueue": magicQueue,
  "./MagicQueue": magicQueue,
  "@/library/runtime": runtime,
  "./runtime": runtime,
  "@/library/LibraryStore": {
    LibraryStore: `Effect.succeed({ matchingSong: () => Effect.succeed(null) })`,
  },
  "@/settings/ytMusic": { ytMusicEnabled: `() => true` },
  "@/ytmusic/libraryFinder": finder,
  "./libraryFinder": finder,
  "./streamedArtist": { streamedArtistContextNow: `() => ({ enabled: false })` },
  "./YtDownloads": { ytDownloadStatusNow: `() => null` },
  "./actionTargets": {
    isLibraryTrack: `(item) => "song" in item`,
    magicSeed: `() => ({ kind: "track", id: "7", title: "Invented" })`,
    targetEntries: `async () => []`,
  },
  "@wave/client": { songHasFile: `(song) => song.path !== null` },
  "@wave/client/songLinkEnding": { songLinkEnding: `async () => ${shared}.ending` },
};

/** Loaded for real, so a start passes through them as it does in the app. */
const REAL =
  /^(react|effect\/.*|@wave\/core|(@\/playback|\.)\/magicQueueStart|\.\/magicQueueSection|\.\/streamedMagicQueueStart)$/;

/** Stubs for every other import of [MODULES]: [FAKES], and the rest answers anything asked of it. */
const stubs = (): Record<string, string> => {
  const names = new Map<string, Set<string>>();
  for (const url of MODULES)
    for (const [, clause, from] of readFileSync(new URL(url), "utf8").matchAll(
      /^import (?!type )([^;]*?) from "([^"]+)";/gms,
    )) {
      if (REAL.test(from!)) continue;
      const own = names.get(from!) ?? new Set();
      names.set(from!, own);
      for (const name of clause!.replace(/^[^{]*\{|\}[^}]*$/g, "").split(","))
        if (/^\s*\w+/.test(name) && !/^\s*type /.test(name)) own.add(name.trim().split(" ")[0]!);
    }
  return Object.fromEntries(
    [...names].map(([from, own]) => [
      from,
      stubModule(`
        import * as Effect from ${JSON.stringify(import.meta.resolve("effect/Effect"))};
        const any = new Proxy(function () {}, {
          get: (_, key) => (key === "then" ? undefined : key === Symbol.toPrimitive ? () => "" : any),
          apply: () => any,
          construct: () => any,
        });
        export default any;
        ${[...own].map((name) => `export const ${name} = ${FAKES[from]?.[name] ?? "any"};`).join("\n")}`),
    ]),
  );
};

const [starts, mixed, items, section, orbit, search, yt, link] = await loadWithStubs<
  [
    typeof import("./magicQueueStart.ts"),
    typeof import("./mixedSongsActions.ts"),
    typeof import("./itemActions.ts"),
    typeof import("../home/magicQueueSection.ts"),
    typeof import("../home/inYourOrbit.ts"),
    typeof import("../search/playSearchSong.ts"),
    typeof import("../ytmusic/YtSongActions.tsx"),
    typeof import("../library/openSongLink.ts"),
  ]
>(MODULES as never, stubs());

const file = { id: 7, title: "Invented", path: "/invented.flac" } as never;
const stream = { videoId: "invented", title: "Invented", artists: ["Someone"] } as never;

const startedBy = async (start: () => unknown): Promise<string[]> => {
  harness.started = [];
  await start();
  for (let turn = 0; turn < 10; turn++) await setImmediate();
  return harness.started;
};

beforeEach(() => {
  harness.ending = null;
});

test("Home's Magic Queue section and In your orbit name themselves apart", async () => {
  assert.deepEqual(await startedBy(() => section.startMagicQueueFrom(file, "home")), [
    "library home",
  ]);
  assert.deepEqual(await startedBy(() => section.startStreamedMagicQueueFrom(stream, "home")), [
    "stream home",
  ]);
  const tiles = [
    { source: "library", song: file },
    { source: "stream", song: stream },
  ] as const;
  assert.deepEqual(await startedBy(() => orbit.tapInYourOrbit(tiles, 0)), [
    "library in-your-orbit",
  ]);
  assert.deepEqual(await startedBy(() => orbit.tapInYourOrbit(tiles, 1)), ["stream in-your-orbit"]);
});

test("a song tapped in Search names Search", async () => {
  assert.deepEqual(
    await startedBy(() => search.playSearchSong({ source: "library", track: file })),
    ["library search"],
  );
  assert.deepEqual(
    await startedBy(() => search.playSearchSong({ source: "stream", song: stream })),
    ["stream search"],
  );
});

test("every long-press menu names the menu", async () => {
  const press = items.itemActionPress({
    target: { kind: "track", items: [{ song: file }] },
    surface: "menu",
    finish: () => {},
    here: "/",
    find: () => null,
  });
  assert.deepEqual(await startedBy(press({ action: "magicQueue" } as never)), ["library menu"]);
  assert.deepEqual(await startedBy(() => yt.runYtSongAction(stream, "magicQueue")), [
    "stream menu",
  ]);
  assert.deepEqual(
    await startedBy(() =>
      mixed.runMixedSongsAction("magicQueue", { kind: "album", id: "1", title: "Invented" }, []),
    ),
    ["library menu"],
  );
  assert.deepEqual(await startedBy(() => starts.startMagicQueueFromStream(stream, file, "menu")), [
    "stream's file menu",
  ]);
});

test("a song link names the link", async () => {
  const open = () => link.openSongLink({} as never, { openPlaylist: () => {} });
  harness.ending = { play: "magicQueue", from: "library", seed: {}, track: file };
  assert.deepEqual(await startedBy(open), ["library link"]);
  harness.ending = { play: "magicQueue", from: "stream", song: stream };
  assert.deepEqual(await startedBy(open), ["stream link"]);
});
