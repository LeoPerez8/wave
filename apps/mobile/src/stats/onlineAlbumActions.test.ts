import assert from "node:assert/strict";
import { test } from "node:test";

import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";

// A played album the Library has no file of opens a YT Music album's menu once its page is
// found (#2028), not a menu with only Select; one the Library has by now opens the Library
// album's menu, as its tap opens the Library album (#2579).

const harness = {
  ytMusic: true,
  found: [] as { title: string; artists: string[]; browseId: string }[],
  menus: [] as { head: unknown; id: unknown; onSelect: unknown }[],
  selectOnly: [] as string[],
  /** The Library album a tap on the played album opens. */
  library: null as { id: number; title: string } | null,
  libraryMenus: [] as unknown[][],
};
Object.assign(globalThis, { __onlineAlbumTest: harness });
const t = "globalThis.__onlineAlbumTest";

const [{ openOnlineAlbumActions }] = await loadWithStubs<
  [typeof import("./onlineAlbumActions.ts")]
>([import.meta.resolve("./onlineAlbumActions.ts")], {
  "./searchYtAlbums": stubModule(`export const searchYtAlbums = async () => ${t}.found;`),
  "@/localisation/localisation": stubModule(
    `export const currentLocalisation = () => ({ strings: {
       itemActions: { labels: { select: "Select" } },
       stats: { albumNotFound: "Album not found", albumNotFoundMessage: "",
                albumFailed: "Couldn't open album", albumFailedMessage: "" },
     } });`,
  ),
  "@/library/pageOpening": stubModule(
    `export const withPageDestination = async (tap, then) =>
       then(${t}.library === null ? undefined : { kind: "album", album: ${t}.library });`,
  ),
  "@/motion/pressedRect": stubModule(`export const pressedMenuAllowed = () => () => true;`),
  "@/overlay/overlay": stubModule(`export const followUp = (work) => work();`),
  "@/playback/ActionsMenu": stubModule(
    `export const openAlbumActions = (...args) => { ${t}.libraryMenus.push(args); };`,
  ),
  "@/overlay/selectOnlyMenu": stubModule(
    `export const openSelectOnlyMenu = (title) => { ${t}.selectOnly.push(title); };`,
  ),
  "@/settings/ytMusic": stubModule(`export const ytMusicEnabled = () => ${t}.ytMusic;`),
  "@/ytmusic/YtAlbumActions": stubModule(
    `export const openFoundYtAlbumActions = (head, find, options) => {
       ${t}.menus.push({ head, id: find().then((found) => found), onSelect: options.onSelect });
     };`,
  ),
});

const album = {
  id: "online:Album",
  online: true,
  title: "Album",
  artists: ["A"],
  albumId: null,
  albumArtist: "A",
  artworkUrl: "cover",
} as unknown as Parameters<typeof openOnlineAlbumActions>[0];

const reset = () =>
  Object.assign(harness, {
    ytMusic: true,
    found: [],
    menus: [],
    selectOnly: [],
    library: null,
    libraryMenus: [],
  });

test("an album the Library has opens the Library album's menu, with YT Music on or off", () => {
  const onSelect = () => undefined;
  for (const ytMusic of [true, false]) {
    reset();
    harness.ytMusic = ytMusic;
    harness.library = { id: 4, title: "Album" };
    openOnlineAlbumActions(album, { onSelect });
    assert.deepEqual(harness.libraryMenus, [[harness.library, { onSelect }]]);
    assert.deepEqual([...harness.menus, ...harness.selectOnly], []);
  }
});

test("a streamed album opens a YT Music album's menu on the page a search finds, with Select", async () => {
  reset();
  harness.found = [{ title: "Album", artists: ["A"], browseId: "MPREb_album" }];
  const onSelect = () => undefined;
  openOnlineAlbumActions(album, { onSelect });
  const [menu] = harness.menus;
  assert.deepEqual(menu?.head, { title: "Album", line: "A", artworkUrl: "cover" });
  assert.equal(await menu?.id, "MPREb_album");
  assert.equal(menu?.onSelect, onSelect);
  assert.deepEqual(harness.selectOnly, []);
});

test("a streamed album YT Music doesn't have says it wasn't found", async () => {
  reset();
  openOnlineAlbumActions(album, {});
  assert.deepEqual(await harness.menus[0]?.id, { title: "Album not found", message: "" });
});

test("with YT Music off a streamed album offers only Select, and nothing without it", () => {
  reset();
  harness.ytMusic = false;
  openOnlineAlbumActions(album, { onSelect: () => undefined });
  openOnlineAlbumActions(album, {});
  assert.deepEqual(harness.selectOnly, ["Album"]);
  assert.deepEqual(harness.menus, []);
});
