import assert from "node:assert/strict";
import { test } from "node:test";

import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";

// The canvas registry (docs/canvas.md › Scenarios): the Design preview's eight
// states on real routes, found by name, and an unknown name is an error naming it.

const none = stubModule(`export default {};`);
const [{ CANVAS_SCENARIOS, canvasScenario }] = await loadWithStubs<
  [typeof import("./scenarios.tsx")]
>([import.meta.resolve("./scenarios.tsx")], {
  "@/library/LibraryStore": stubModule(`export const LibraryStore = {};`),
  "@/library/runtime": stubModule(`export const appRuntime = {};`),
  "@/playback/ActionsMenu": stubModule(
    `export const openAlbumActions = () => {}, openTrackActions = () => {};`,
  ),
  "@/playback/Queue": stubModule(`export const queueState = { get: () => null };`),
  "@/library/SongSortButton": stubModule(`export const openSortMenu = () => {};`),
  "@/library/songSort": stubModule(
    `export const setSongSort = () => {}, settingSongSortNow = () => "title";`,
  ),
  "@/library/importPlaylistLink": stubModule(`export const openPlaylistImport = () => {};`),
  "@/library/PlaylistSheets": stubModule(`export const newPlaylist = async () => null;`),
  "@/localisation/localisation": stubModule(`export const currentLocalisation = () => ({});`),
  "@/motion/pressedRect": stubModule(`export const runPressedAt = () => {};`),
  "@/search/queryRequest": stubModule(`export const openSearch = () => {};`),
  "@/catalog/grid": stubModule(`export const grid = { row: 64 };`),
  "expo-router": stubModule(`export const router = {};`),
  "effect/Effect": none,
});

const PREVIEW_STATES = [
  "song-card-open",
  "song-card-open-long-title",
  "album-card-open",
  "sort-card-open",
  "import-playlists-card-open",
  "new-playlist-prompt-open",
  "search-field",
  "kind-cards",
];

test("every Design preview state opens by name on a real route", () => {
  for (const name of PREVIEW_STATES) {
    const scenario = canvasScenario(name);
    assert.equal(scenario?.name, name);
    assert.match(scenario.route, /^\//);
  }
});

test("Search's field has its filled and focused states too", () => {
  const names = CANVAS_SCENARIOS.map((scenario) => scenario.name);
  assert.ok(names.includes("search-field-filled"));
  assert.ok(names.includes("search-field-focused"));
});

test("no state opens nothing", () => {
  assert.equal(canvasScenario(null), null);
});

test("an unknown scenario is an error that names it", () => {
  assert.throws(() => canvasScenario("nope"), /nope/);
});
