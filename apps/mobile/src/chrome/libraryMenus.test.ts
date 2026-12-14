import assert from "node:assert/strict";
import { test } from "node:test";
import { nativeMenuPlan } from "@wave/core";
import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";

const calls: string[] = [];
Object.assign(globalThis, { libraryMenusTest: calls });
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
