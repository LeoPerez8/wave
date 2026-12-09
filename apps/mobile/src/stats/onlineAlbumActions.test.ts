import assert from "node:assert/strict";
import { test } from "node:test";

import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";

// A played album the Library has no file of opens a YT Music album's menu once its page is
// found (#2028), not a menu with only Select.

const harness = {
  ytMusic: true,
  found: [] as { title: string; artists: string[]; browseId: string }[],
  menus: [] as { head: unknown; id: unknown; onSelect: unknown }[],
  selectOnly: [] as string[],
};
Object.assign(globalThis, { __onlineAlbumTest: harness });
const t = "globalThis.__onlineAlbumTest";

const [{ openOnlineAlbumActions }] = await loadWithStubs<
  [typeof import("./onlineAlbumActions.ts")]
>([import.meta.resolve("./onlineAlbumActions.ts")], {
  "effect/Effect": stubModule(`export const flatMap = () => null;`),
  "@/library/runtime": stubModule(
    `export const appRuntime = { runPromise: async () => ${t}.found };`,
  ),
  "@/localisation/localisation": stubModule(
    `export const currentLocalisation = () => ({ strings: {
       itemActions: { labels: { select: "Select" } },
       stats: { albumNotFound: "Album not found", albumNotFoundMessage: "",
                albumFailed: "Couldn't open album", albumFailedMessage: "" },
     } });`,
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
  "@/ytmusic/YtMusic": stubModule(`export const YtMusic = {};`),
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

const reset = () => Object.assign(harness, { ytMusic: true, found: [], menus: [], selectOnly: [] });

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
