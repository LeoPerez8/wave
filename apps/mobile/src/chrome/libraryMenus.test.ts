import assert from "node:assert/strict";
import { test } from "node:test";
import { catalogueOf, nativeMenuPlan } from "@wave/core";
import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";

const calls: string[] = [];
Object.assign(globalThis, { libraryMenusTest: calls, libraryMenusStrings: catalogueOf("en") });
const [{ librarySectionMenu }] = await loadWithStubs<[typeof import("./libraryMenus.ts")]>(
  [import.meta.resolve("./libraryMenus.ts")],
  {
    "@/playback/itemActions": stubModule(
      "export const itemActionPress = (context) => (entry) => () => globalThis.libraryMenusTest.push(context.target.kind + ':' + entry.action + '@' + context.here)",
    ),
    "@/playback/playTarget": stubModule(
      "export const playTarget = (target, shuffle) => globalThis.libraryMenusTest.push(target.items[0].slug + (shuffle ? ':shuffle' : ':play'))",
    ),
    "@/settings/ytMusic": stubModule("export const ytMusicEnabled = () => true"),
    "@/library/hooks": stubModule("export const favoriteEntriesQuery = 'favorites'"),
    "@/library/sharedQueries": stubModule(
      "export const libraryQueryResult = (query) => Promise.resolve([{ source: 'library', track: { id: 1, path: null } }])",
    ),
    "@/ytmusic/libraryFinder": stubModule("export const knownLibraryFinder = () => null"),
    "@/library/favoritesMenuFacts": stubModule(
      "export const useFavoritesMenuFacts = () => undefined",
    ),
    "@/ytmusic/listDownloadProgress": stubModule(
      "export const useListDownloadLines = () => new Map()",
    ),
    "@/ytmusic/YtDownloads": stubModule(
      "export const useOwnerPause = () => ({ all: false, groups: [] }), downloadGroupControlsNow = () => null, runFavoritesDownloadAction = (action, entries) => globalThis.libraryMenusTest.push('favorites:' + action + ':' + entries.length)",
    ),
    "@/ytmusic/DownloadGroupControls": stubModule(
      "export const toggleDownloadGroup = (key, resume) => globalThis.libraryMenusTest.push(key + (resume ? ':resume' : ':pause'))",
    ),
    "@/localisation/localisation": stubModule(
      "export const currentLocalisation = () => ({ language: 'en', strings: globalThis.libraryMenusStrings })",
    ),
  },
);

const songs = { slug: "songs", label: "Songs" } as never;

test("a Library entry publishes its whole menu (Play, Shuffle, Core's entries) ahead of the hold", () => {
  const menu = librarySectionMenu(songs, "/library");
  const plan = nativeMenuPlan(undefined, {
    item: "library:songs",
    title: "Songs",
    entries: menu.entries,
    language: "en",
  });
  assert.deepEqual(
    plan.rows.map(({ action, label }) => [action, label]),
    [
      ["play", "Play"],
      ["shuffle", "Shuffle"],
      ["playNext", "Play Next"],
      ["addToQueue", "Add to Queue"],
      ["addToPlaylist", "Add to Playlist"],
    ],
  );
  assert.ok(plan.rows.every((row) => row.enabled && !row.destructive));
});

test("a chosen row runs the entry as the React menu would, and nothing else", () => {
  const menu = librarySectionMenu(songs, "/library");
  menu.run("shuffle");
  menu.run("addToPlaylist");
  menu.run("deletePlaylist");
  assert.deepEqual(calls, ["songs:shuffle", "section:addToPlaylist@/library"]);
});

const favorites = { slug: "favorites", label: "Favorites" } as never;
const rows = (menu: ReturnType<typeof librarySectionMenu>) =>
  nativeMenuPlan(undefined, {
    item: "library:favorites",
    title: "Favorites",
    entries: menu.entries,
    language: "en",
  }).rows.map(({ action, label }) => [action, label]);

test("Favorites' menu has its Download, or Cancel and Pause while its songs are on their way", async () => {
  const idle = { downloadable: true, onItsWay: false, paused: false };
  assert.deepEqual(rows(librarySectionMenu(favorites, "/library", idle)).slice(2, 6), [
    ["playNext", "Play Next"],
    ["addToQueue", "Add to Queue"],
    ["addToPlaylist", "Add to Playlist"],
    ["downloadPlaylist", "Download Favorites"],
  ]);
  const going = librarySectionMenu(favorites, "/library", { ...idle, onItsWay: true });
  assert.deepEqual(
    rows(going).filter(([action]) => /Download|Downloads/.test(action!)),
    [
      ["pauseDownloads", "Pause Downloads"],
      ["cancelPlaylistDownload", "Cancel Favorites Download"],
    ],
  );
  assert.deepEqual(
    rows(librarySectionMenu(favorites, "/library", { ...idle, onItsWay: true, paused: true }))
      .map(([action]) => action)
      .filter((action) => action!.endsWith("Downloads")),
    ["resumeDownloads"],
  );
  // Nothing to download, or facts not read yet: no download entries.
  assert.ok(
    !rows(librarySectionMenu(favorites, "/library", { ...idle, downloadable: false })).some(
      ([action]) => action === "downloadPlaylist",
    ),
  );
  assert.ok(
    !rows(librarySectionMenu(favorites, "/library")).some(([a]) => a === "downloadPlaylist"),
  );
  // Another entry never has them.
  assert.ok(
    !rows(librarySectionMenu(songs, "/library", idle)).some(([a]) => a === "downloadPlaylist"),
  );
  calls.length = 0;
  going.run("cancelPlaylistDownload");
  going.run("pauseDownloads");
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(calls, ["favorites:favorites:pause", "favorites:cancelPlaylistDownload:1"]);
});
