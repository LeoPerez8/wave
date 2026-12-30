import assert from "node:assert/strict";
import test from "node:test";

import { albumArtworkTag, mosaicArtworkTag } from "./sharedArtwork.ts";

test("album artwork uses a stable id shared by its tile and page", () => {
  assert.equal(albumArtworkTag(42), "wave-album-42");
  assert.equal(albumArtworkTag("42"), "wave-album-42");
});

test("mosaic cells use stable, URI-safe artwork tags", () => {
  assert.equal(
    mosaicArtworkTag("file:///music/cover art.jpg"),
    "wave-mosaic-file%3A%2F%2F%2Fmusic%2Fcover%20art.jpg",
  );
  assert.notEqual(mosaicArtworkTag("cover-a"), mosaicArtworkTag("cover-b"));
});
