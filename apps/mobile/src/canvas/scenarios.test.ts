import assert from "node:assert/strict";
import { test } from "node:test";

import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";

// The canvas registry (docs/canvas.md › Scenarios): the initial eight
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
  "@/library/SongDetails": stubModule(`export const openSongDetails = () => {};`),
  "@/library/releaseSong": stubModule(
    `export const libraryReleaseSong = () => ({}), streamedReleaseSong = libraryReleaseSong;`,
  ),
  "@/library/SortMenu": stubModule(`export const openSortMenu = () => {};`),
  "@/library/songSort": stubModule(
    `export const setSongSort = () => {}, settingSongSortNow = () => "title";`,
  ),
  "@/library/importPlaylistLink": stubModule(`export const openPlaylistImport = () => {};`),
  "@/library/PlaylistSheets": stubModule(`export const newPlaylist = async () => null;`),
  "@/localisation/localisation": stubModule(`export const currentLocalisation = () => ({});`),
  "@/motion/pressedRect": stubModule(
    `export const runPressedAt = () => {}, pressedRect = () => undefined;`,
  ),
  "@/home/DiscoverSettings": stubModule(`export const openDiscoverSettings = () => {};`),
  "@/lib/discoverSettings": stubModule(`export const magicQueueMoods = { set: () => {} };`),
  "@/search/queryRequest": stubModule(`export const openSearch = () => {};`),
  "@/catalog/grid": stubModule(`export const twoLineRowHeight = () => 64;`),
  "expo-router": stubModule(`export const router = {};`),
  "effect/Effect": none,
});

const INITIAL_STATES = [
  "song-card-open",
  "song-card-open-long-title",
  "album-card-open",
  "sort-card-open",
  "import-playlists-card-open",
  "new-playlist-prompt-open",
  "search-field",
  "kind-cards",
];

test("every initial canvas state opens by name on a real route", () => {
  for (const name of INITIAL_STATES) {
    const scenario = canvasScenario(name);
    assert.equal(scenario?.name, name);
    assert.match(scenario.route, /^\//);
  }
});

test("a plain song's menu sheet has an expanded scenario, on Songs (#2001)", () => {
  const scenario = canvasScenario("song-card-more");
  assert.equal(scenario?.route, "/library/songs");
  assert.equal(scenario?.target, "plain-song");
});

test("Search's field has its filled and focused states too", () => {
  const names = CANVAS_SCENARIOS.map((scenario) => scenario.name);
  assert.ok(names.includes("search-field-filled"));
  assert.ok(names.includes("search-field-focused"));
});

test("approved Canvas screens have deterministic populated states (#3060)", () => {
  const routes = {
    "home-most-played-songs": "/",
    "home-most-played-albums": "/",
    "home-most-played-artists": "/",
    "home-most-played-favorites": "/",
    "approved-downloads": "/settings/downloads",
    "downloads-single-failure": "/settings/downloads",
    "approved-music-folders": "/music-folders",
    "public-profile-switch": "/settings/accounts",
    "history-months": "/settings/history",
    "approved-dj-jam": "/dj",
    "approved-all-orbits-picker": "/",
    "approved-discover-mix": "/",
    "approved-library-recently-played": "/library",
    "library-upcoming-shows": "/library",
    "approved-artist-discography": "/library/artists",
    "approved-album-long-title": "/library/albums",
    "approved-library-six-categories": "/library",
    "approved-artist-detail": "/library/artists",
    "artists-with-photos": "/library/artists",
    "approved-album-detail": "/library/albums",
    "approved-search-results": "/search",
    "approved-followed-artists": "/settings/followed-artists",
    "approved-playlists": "/playlists",
    "approved-smart-playlist": "/",
    "approved-collaboration": "/library/playlists",
    "approved-library-health": "/settings/library-health",
    "approved-duplicates": "/settings/library-health/duplicates",
  };
  for (const [name, route] of Object.entries(routes))
    assert.equal(canvasScenario(name)?.route, route, name);
});

test("the main screens and every Settings route have named scenarios", () => {
  const routes = {
    home: "/",
    "home-title-hint": "/",
    "home-recap": "/",
    "home-recap-swipe": "/",
    "home-recap-dismissed": "/",
    "dj-artists": "/dj",
    "dj-artist-search": "/dj",
    "now-playing": "/",
    "mini-player-menu": "/",
    "now-playing-menu": "/",
    "now-playing-menu-expanded": "/",
    "mini-player-menu-streamed": "/",
    "yt-song-menu": "/search",
    "now-playing-lyrics": "/",
    "now-playing-translated": "/",
    "now-playing-translation-failed": "/",
    "mini-player-notice": "/",
    "now-playing-notice": "/",
    "player-to-queue": "/",
    "up-next": "/",
    "up-next-magic-search": "/",
    "up-next-magic-refining": "/",
    "up-next-magic-ready": "/",
    related: "/",
    "related-last": "/",
    "related-one": "/",
    "related-loading": "/",
    "related-failed": "/",
    "related-selecting": "/",
    "now-playing-from-playlist": "/",
    "now-playing-from-long-name": "/",
    "now-playing-from-magic": "/",
    "now-playing-from-added": "/",
    "now-playing-from-album": "/",
    "now-playing-library-album": "/",
    "up-next-added": "/",
    "up-next-added-magic": "/",
    "up-next-added-alone": "/",
    "up-next-removed": "/",
    "up-next-removed-several": "/",
    library: "/library",
    "library-scanning": "/library",
    "library-songs": "/library/songs",
    "library-albums": "/library/albums",
    "library-artists": "/library/artists",
    "library-albums-favorites": "/library/albums",
    "library-artists-favorites": "/library/artists",
    "library-songs-by-date": "/library/songs",
    "library-albums-sorted": "/library/albums",
    "library-albums-sort-card": "/library/albums",
    "library-artists-sorted": "/library/artists",
    "library-artists-sort-card": "/library/artists",
    "library-genres": "/library/genres",
    "library-favorites": "/library/favorites",
    "library-favorites-removed": "/library/favorites",
    "library-favorites-removed-several": "/library/favorites",
    "playlist-added": "/library/songs",
    "playlist-added-several": "/library/songs",
    "playlist-deleted": "/playlists",
    "playlist-deleted-several": "/playlists",
    "recent-searches": "/search",
    "recent-searches-cleared": "/search",
    "recognize-listening": "/search",
    "recognize-match": "/search",
    "recognized-removed": "/library/recognized",
    "recognized-cleared": "/library/recognized",
    "recognized-selecting": "/library/recognized",
    "recognized-menu": "/library/recognized",
    "dislike-removed": "/settings/disliked-songs",
    "dislikes-listed": "/settings/disliked-songs",
    "history-plays": "/settings/history",
    "history-search": "/settings/history",
    "history-no-results": "/settings/history",
    "history-play-removed": "/settings/history",
    "history-plays-removed": "/settings/history",
    "history-selecting": "/settings/history",
    "stats-songs": "/library/stats/song-lists",
    "stats-songs-disliked": "/library/stats/song-lists",
    "stats-main": "/library/stats",
    "stats-main-short": "/library/stats",
    "stats-habits": "/library/stats/habits",
    "stats-habits-hour": "/library/stats/habits",
    "music-folders": "/music-folders",
    playlists: "/playlists",
    "playlists-pinned": "/playlists",
    "playlists-pinned-grid": "/playlists",
    "playlists-pinned-large": "/playlists",
    "playlist-menu-pin": "/library/playlists",
    "playlist-menu-unpin": "/library/playlists",
    "search-results": "/search",
    album: "/library/albums",
    "album-cover": "/library/albums",
    "yt-album-cover": "/library/albums",
    artist: "/library/artists",
    playlist: "/library/playlists",
    "playlist-by-release-date": "/library/playlists",
    "playlist-current-song": "/library/playlists",
    "playlist-current-song-by-date": "/library/playlists",
    settings: "/settings",
    "share-lyrics": "/",
    "share-song": "/",
    "colour-picker": "/settings/appearance",
  };
  for (const [name, route] of Object.entries(routes)) {
    assert.equal(canvasScenario(name)?.route, route, name);
  }
  for (const page of [
    "library",
    "appearance",
    "touch-and-motion",
    "layout",
    "swipe-actions",
    "swipe-actions-left",
    "swipe-actions-right",
    "playback",
    "history",
    "followed-artists",
    "disliked-songs",
    "lyrics-and-tags",
    "downloads",
    "accounts",
    "version-history",
  ]) {
    const route = `/settings/${page.replace("swipe-actions-", "swipe-actions/")}`;
    assert.equal(canvasScenario(`settings-${page}`)?.route, route, page);
  }
});

test("no state opens nothing", () => {
  assert.equal(canvasScenario(null), null);
});

test("an unknown scenario is an error that names it", () => {
  assert.throws(() => canvasScenario("nope"), /nope/);
});

test("Adjust recommendations' card has its Mood states on Home (#2088)", () => {
  for (const name of ["discover-card-open", "discover-card-moods"])
    assert.equal(canvasScenario(name)?.route, "/", name);
});

test("a genre's page has its Find field, matches and no-match states (#2663)", () => {
  for (const name of ["genre", "genre-find", "genre-find-none"])
    assert.equal(canvasScenario(name)?.route, "/library/genres", name);
});

test("Genres has its families, one open, every genre and Find (#2856)", () => {
  for (const name of ["", "-open", "-every-genre", "-find"])
    assert.equal(canvasScenario(`genre-families${name}`)?.route, "/library/genres", name);
});

test("Genres has probable songs or none, and a genre's page lists them (#2813)", () => {
  for (const name of ["genres-with-probable", "genres-without-probable", "genre-with-probable"])
    assert.equal(canvasScenario(name)?.route, "/library/genres", name);
});

test("Remove Downloads has its menu, question and nothing-to-remove states (#2657)", () => {
  for (const name of ["menu", "ask", "ask-offline", "ask-offline-off", "nothing-menu", "nothing"])
    assert.equal(canvasScenario(`remove-downloads-${name}`)?.route, "/library/playlists", name);
  for (const name of ["album-menu", "album-ask"])
    assert.equal(canvasScenario(`remove-downloads-${name}`)?.route, "/library/albums", name);
});

test("Search in Settings has its found and no-match states (#2664)", () => {
  for (const name of ["settings-search", "settings-search-none"])
    assert.equal(canvasScenario(name)?.route, "/settings", name);
});

test("every action that lacked Undo has a state with its toast (#80)", () => {
  const routes = {
    "undo-release-hidden": "/",
    "undo-artist-unfollowed": "/library/artists",
    "undo-playlist-image-removed": "/library/playlists",
    "undo-playlist-replaced": "/playlists",
    "undo-failed-downloads-cleared": "/settings/downloads",
    "undo-downloads-cancelled": "/settings/downloads",
    "undo-dj-cleared": "/dj",
    "undo-release-date-cleared": "/library/songs",
    "undo-colour-removed": "/settings/appearance",
    "undo-theme-restored": "/settings/appearance",
  };
  for (const [name, route] of Object.entries(routes))
    assert.equal(canvasScenario(name)?.route, route, name);
});

test("playlist motion includes a focused filter and selected Timeline recovery", () => {
  for (const name of [
    "playlist-filtered",
    "playlist-suggestions",
    "playlist-suggestions-offline",
    "playlist-timeline-recover",
  ]) {
    assert.equal(canvasScenario(name)?.target, null);
  }
});

test("download verification and playlist import states open on their own pages", () => {
  assert.equal(canvasScenario("download-verifying")?.route, "/settings/downloads");
  for (const name of [
    "playlist-import-offline",
    "playlist-import-matching",
    "playlist-import-retry",
  ])
    assert.equal(canvasScenario(name)?.route, "/library/playlists");
});
