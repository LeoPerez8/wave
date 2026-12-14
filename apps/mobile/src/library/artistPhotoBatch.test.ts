import assert from "node:assert/strict";
import { test } from "node:test";

import { publishArtistPhotoBatch } from "./artistPhotoBatch.ts";

test("an artist photo lookup pass publishes one complete map update", () => {
  const initial = new Map([["already-cached", { path: "/old.jpg", thumbPath: "/old-thumb.jpg" }]]);
  const calls: ((
    current: ReadonlyMap<string, { path: string; thumbPath: string }>,
  ) => ReadonlyMap<string, { path: string; thumbPath: string }>)[] = [];
  publishArtistPhotoBatch(
    [
      { key: "artist-a", path: "/a.jpg", thumbPath: "/a-thumb.jpg" },
      { key: "artist-b", path: "/b.jpg", thumbPath: "/b-thumb.jpg" },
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

test("an empty photo lookup pass emits no store update", () => {
  let calls = 0;
  publishArtistPhotoBatch([], () => calls++);
  assert.equal(calls, 0);
});
