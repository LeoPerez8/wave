import assert from "node:assert/strict";
import { test } from "node:test";

import { publishArtistPhotoBatch, type ArtistPhoto } from "./artistPhotoBatch.ts";

test("an artist photo lookup pass publishes one complete map update", () => {
  const initial = new Map([
    ["already-cached", { path: "/old.jpg", thumbPath: "/old-thumb.jpg", revision: 1 }],
  ]);
  const calls: ((current: ReadonlyMap<string, ArtistPhoto>) => ReadonlyMap<string, ArtistPhoto>)[] =
    [];
  publishArtistPhotoBatch(
    [
      { key: "artist-a", path: "/a.jpg", thumbPath: "/a-thumb.jpg", revision: 2 },
      { key: "artist-b", path: "/b.jpg", thumbPath: "/b-thumb.jpg", revision: 3 },
    ],
    (update) => calls.push(update),
  );
  assert.equal(calls.length, 1);
  const result = calls[0]!(initial);
  assert.equal(result.size, 3);
  assert.equal(result.get("artist-a")?.path, "/a.jpg");
  assert.equal(result.get("artist-b")?.thumbPath, "/b-thumb.jpg");
  assert.equal(initial.size, 1);
});

test("a photo fetched again at its old path keeps its path and takes the new revision", () => {
  const initial = new Map([
    ["artist-a", { path: "/a.jpg", thumbPath: "/a-thumb.jpg", revision: 1 }],
  ]);
  let update!: (current: ReadonlyMap<string, ArtistPhoto>) => ReadonlyMap<string, ArtistPhoto>;
  publishArtistPhotoBatch(
    [{ key: "artist-a", path: "/a.jpg", thumbPath: "/a-thumb.jpg", revision: 9 }],
    (next) => (update = next),
  );
  assert.deepEqual(update(initial).get("artist-a"), {
    path: "/a.jpg",
    thumbPath: "/a-thumb.jpg",
    revision: 9,
  });
});

test("an empty photo lookup pass emits no store update", () => {
  let calls = 0;
  publishArtistPhotoBatch([], () => calls++);
  assert.equal(calls, 0);
});
