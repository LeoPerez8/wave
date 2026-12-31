import assert from "node:assert/strict";
import { test } from "node:test";

import { brokenCovers, coverRecovery, type StoredCover } from "./coverRecovery.ts";

const song = { title: "Flow", artist: "River", videoId: "song:42" };
const art = "https://lh3.googleusercontent.com/cover=w120-h120";
const setup = (missingHq = false) => {
  const disk = new Map<string, StoredCover>();
  const downloads: string[] = [];
  const searches: string[] = [];
  const state = { allowed: true, eligible: false };
  const start = () =>
    coverRecovery({
      allowed: () => state.allowed,
      read: async (key) => disk.get(key),
      save: async (key, value) => {
        disk.set(key, value);
      },
      find: async () => ({ eligible: state.eligible, artworkUrl: null, videoId: null }),
      search: async (identity) => {
        searches.push(identity.title);
        return art;
      },
      cache: async (url) => {
        downloads.push(url);
        if (missingHq && url.endsWith("/hq720.jpg")) throw new Error("missing");
        return "file:///" + downloads.length;
      },
    });
  return { start, state, downloads, searches };
};

test("a displayed song qualifies when counted and retains its upgrade across an offline restart", async () => {
  const { start, state, downloads } = setup();
  const resolve = start();
  await resolve(art, song, 120);
  assert.deepEqual(downloads, []);
  state.eligible = true;
  assert.equal(await resolve(art, song, 120), "file:///1");
  assert.equal(await resolve(art, song, 600), "file:///2");
  state.allowed = false;
  assert.equal(await start()(undefined, song, 900), "file:///2");
  assert.deepEqual(downloads, [art, "https://lh3.googleusercontent.com/cover=w600-h600"]);
});

test("a missing synthetic song searches by credit only when enabled, its album reuses the saved art", async () => {
  const { start, state, searches, downloads } = setup();
  state.eligible = true;
  state.allowed = false;
  const track = { ...song, album: "Ocean" };
  assert.equal(await start()(undefined, track, 120), undefined);
  assert.deepEqual(searches, []);
  state.allowed = true;
  assert.equal(await start()(undefined, track, 120), "file:///1");
  state.allowed = false;
  assert.equal(
    await start()(undefined, { title: "Ocean", artist: "River", isAlbum: true }, 120),
    "file:///1",
  );
  assert.deepEqual(searches, ["Flow"]);
  assert.deepEqual(downloads, [art]);
});

test("a smaller request finishing after an upgrade cannot replace the larger cover", async () => {
  const disk = new Map<string, StoredCover>();
  const slow = Promise.withResolvers<string>();
  const started = Promise.withResolvers<void>();
  const resolve = coverRecovery({
    allowed: () => true,
    read: async (key) => disk.get(key),
    save: async (key, value) => {
      disk.set(key, value);
    },
    find: async () => ({ eligible: true, artworkUrl: null, videoId: null }),
    search: async () => undefined,
    cache: async (url) => {
      if (url !== art) return "file:///large";
      started.resolve();
      return slow.promise;
    },
  });
  const small = resolve(art, song, 120);
  await started.promise;
  await resolve(art, song, 600);
  slow.resolve("file:///small");
  await small;
  assert.equal(await resolve(art, song, 120), "file:///large");
});

test("matching album art fills gaps but never displaces an explicit cover from a different edition", async () => {
  const { start, state, downloads } = setup();
  state.eligible = true;
  const track = { ...song, album: "Ocean" };
  await start()(art, track, 600);
  const edition = "https://lh3.googleusercontent.com/remaster=w120-h120";
  assert.equal(await start()(edition, { ...track, videoId: "video000001" }, 120), "file:///2");
  assert.equal(downloads.at(-1), edition);
});
test("maxres upgrades the row thumbnail when hq720 is missing and survives a restart", async () => {
  const { start, state, downloads } = setup(true);
  state.eligible = true;
  const track = { ...song, videoId: "0fllyJTBsRU" };
  const show = start();
  assert.equal(await show(undefined, track, 120), "file:///1");
  assert.equal(await show(undefined, track, 600), "file:///3");
  assert.equal(await start()(undefined, track, 720), "file:///3");
  assert.deepEqual(
    downloads.map((url) => url.split("/").at(-1)),
    ["mqdefault.jpg", "hq720.jpg", "maxresdefault.jpg"],
  );
});

test("an eligible mosaic tile with only its original address survives an offline restart", async () => {
  const { start, state, downloads } = setup();
  state.eligible = true;
  const tile = { title: "", artist: "", isMosaic: true };
  await start()(art, tile, 120);
  state.allowed = false;
  assert.equal(await start()(art, tile, 120), "file:///1");
  assert.deepEqual(downloads, [art]);
});

test("a kept file that can't be drawn is downloaded again once, then left alone (#3358)", () => {
  const broken = brokenCovers();
  const cover = { path: "file:///1", url: art, pixels: 120 };
  assert.equal(broken.usable(cover), cover);
  broken.add(cover.path);
  assert.ok(broken.has(cover.path));
  assert.equal(broken.usable(cover), undefined, "so its cover is asked for again");
  assert.equal(broken.downloaded(cover.path), cover.path);
  assert.ok(!broken.has(cover.path));
  broken.add(cover.path);
  assert.equal(broken.usable(cover), cover, "never downloaded a third time");
  broken.downloaded(cover.path);
  assert.ok(broken.has(cover.path), "nor shown");
});
