import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import type { SongLink } from "@wave/core";

import { loadWithStubs, stubImports } from "../perf/renderHarness.ts";

/**
 * Pages open under Now Playing: each opener that can run over it (Recognize's card, a toast, a
 * link from another app) makes it leave, so the page is in sight (#2639).
 */
const app = {
  shown: true,
  path: "/",
  ending: {} as unknown,
  toast: null as { run: () => void } | null,
  events: [] as unknown[],
};
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, __pagesOver: app });
const event = (name: string) =>
  `(value) => { globalThis.__pagesOver.events.push(["${name}", value]); }`;
const router = `{ push: ${event("push")}, navigate: ${event("navigate")} }`;

const urls = [
  "../search/queryRequest.ts",
  "../recognize/recognizedSongActions.ts",
  "../library/findLyricsAndGenre.ts",
  "../library/importPlaylistLink.tsx",
  "../library/openSongLink.ts",
  "./leaveNowPlaying.ts",
].map((file) => import.meta.resolve(file)) as [string, string, string, string, string, string];

const [search, recognize, fixSongs, imports, links] = await loadWithStubs<
  [
    typeof import("../search/queryRequest.ts"),
    typeof import("../recognize/recognizedSongActions.ts"),
    typeof import("../library/findLyricsAndGenre.ts"),
    typeof import("../library/importPlaylistLink.tsx"),
    typeof import("../library/openSongLink.ts"),
    typeof import("./leaveNowPlaying.ts"),
  ]
>(
  urls,
  stubImports(
    urls,
    /^(@wave\/core|react|effect\/.*|@\/nowPlaying\/leaveNowPlaying|@\/search\/queryRequest)$/,
    {
      "@/nowPlaying/sheet": {
        isNowPlayingShown: "() => globalThis.__pagesOver.shown",
        closeNowPlayingForLink: `(go) => {
          globalThis.__pagesOver.events.push("player leaves");
          globalThis.__pagesOver.shown = false;
          go();
        }`,
        openNowPlaying: `() => { globalThis.__pagesOver.events.push("player opens"); }`,
      },
      "@/lib/timingRouter": { router },
      "@/library/routes": { currentPath: "() => globalThis.__pagesOver.path" },
      "@/library/recognizedSongs": { RECOGNIZED_SONGS_PATH: `"/library/recognized"` },
      "./routes": { openPlaylist: event("playlist") },
      "./importPlaylists": { saveImportedPlaylist: "async () => ({ playlistId: 4 })" },
      "react-native": { AppState: `{ currentState: "active", addEventListener: () => ({}) }` },
      "@/overlay/toast": {
        showToast: "async (text, action) => { globalThis.__pagesOver.toast = action ?? null; }",
      },
      "@wave/client/songLinkEnding": {
        songLinkEnding: "async () => globalThis.__pagesOver.ending",
      },
      "./pageOpening": { openPageFor: event("page") },
      "./runtime": { appRuntime: "{ runPromise: async () => undefined }" },
    },
  ),
);

beforeEach(() => {
  Object.assign(app, { shown: true, path: "/", toast: null });
  app.events.length = 0;
});

test("Search in Wave opens Search in sight", () => {
  search.openSearch("Le Freak Chic");
  assert.deepEqual(app.events, ["player leaves", ["navigate", "/search"]]);
});

test("with Now Playing closed, a page only opens", () => {
  app.shown = false;
  search.openSearch("Le Freak Chic");
  assert.deepEqual(app.events, [["navigate", "/search"]]);
});

test("Search in Wave from a page over the tabs opens over it, so Back returns to that page", () => {
  Object.assign(app, { shown: false, path: "/library/playlist/4" });
  search.openSearch("Le Freak Chic");
  assert.deepEqual(app.events, [["navigate", "/search"]]);
});

/** A mounted Search screen, which keeps the queries it's asked for. */
const searchScreen = async () => {
  const asked: string[] = [];
  const onQuery = (query: string) => void asked.push(query);
  function Screen() {
    search.useSearchRequests(onQuery);
    return null;
  }
  let tree!: ReactTestRenderer;
  await act(async () => {
    tree = create(createElement(Screen));
  });
  return { asked, close: () => act(async () => tree.unmount()) };
};

test("the query goes to the Search that shows: the kept tab, or the one opened over a page", async () => {
  // A Search opened by the tests above takes the query they left waiting.
  await (await searchScreen()).close();
  const kept = await searchScreen();
  search.openSearch("Le Freak Chic");
  assert.deepEqual(kept.asked, ["Le Freak Chic"]);
  app.path = "/library/playlist/4";
  search.openSearch("Good Times Chic");
  const over = await searchScreen();
  assert.deepEqual(over.asked, ["Good Times Chic"]);
  assert.deepEqual(kept.asked, ["Le Freak Chic"]);
  await over.close();
  await kept.close();
});

test("See recognized songs opens their page in sight, or uncovers it when it is already there", () => {
  recognize.openRecognizedSongs();
  assert.deepEqual(app.events, ["player leaves", ["push", "/library/recognized"]]);
  app.events.length = 0;
  Object.assign(app, { shown: true, path: "/library/recognized" });
  recognize.openRecognizedSongs();
  assert.deepEqual(app.events, ["player leaves"]);
});

test("See on Fix Songs' toast opens Library Health in sight", async () => {
  fixSongs.followFixSongsSummary();
  await new Promise((resolve) => setImmediate(resolve));
  app.toast!.run();
  assert.deepEqual(app.events, ["player leaves", ["push", "/settings/library-health"]]);
});

test("a playlist imported from a link opens in sight", async () => {
  await imports.saveLinkImport({ name: "Mix" } as Parameters<typeof imports.saveLinkImport>[0]);
  assert.deepEqual(app.events, ["player leaves", ["playlist", 4]]);
});

test("album and artist links open their page in sight; a song link opens Now Playing", async () => {
  const open = async (ending: unknown) => {
    Object.assign(app, { shown: true, ending });
    app.events.length = 0;
    await links.openSongLink({ service: "ytMusic", videoId: "x" } as unknown as SongLink, {
      openPlaylist: () => assert.fail(),
    });
    return [...app.events];
  };
  assert.deepEqual(await open({ album: "MPREb_a", read: null }), [
    "player leaves",
    ["page", { kind: "album", title: "", artists: [], browseId: "MPREb_a" }],
  ]);
  assert.deepEqual(await open({ artist: "UC1", name: "Chic" }), [
    "player leaves",
    ["page", { kind: "artist", name: "Chic", browseId: "UC1" }],
  ]);
  assert.deepEqual(await open({ play: "song", from: "library", seed: {}, track: {} }), [
    "player opens",
  ]);
});
