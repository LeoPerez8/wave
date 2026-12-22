import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { routedSystemPath, waveLinkPath } from "./systemPath.ts";

describe("which path expo-router takes from a link Android hands Wave", () => {
  const link = "https://music.youtube.com/watch?v=dQw4w9WgXcQ&si=abc";

  test("a song link that opened Wave starts it at its root, the inbox playing the song", () => {
    assert.equal(routedSystemPath({ path: link, initial: true }), "/");
    assert.equal(routedSystemPath({ path: "HTTP://open.spotify.com/track/x", initial: true }), "/");
  });

  test("a song link reaching a Wave already open leaves the screen where it is", () => {
    assert.equal(routedSystemPath({ path: link, initial: false }), null);
  });

  test("Wave's own link that started it routes there", () => {
    const own = "wave://settings/library";
    assert.equal(routedSystemPath({ path: own, initial: true }), own);
  });

  test("Wave's own link reaching a Wave already started is left to its inbox, so it opens once", () => {
    assert.equal(routedSystemPath({ path: "wave://settings/library", initial: false }), null);
  });

  test("a wave:// link names its route with two slashes or three, its query kept", () => {
    assert.equal(waveLinkPath("wave://settings/library"), "/settings/library");
    assert.equal(waveLinkPath("wave:///library/album/7"), "/library/album/7");
    assert.equal(waveLinkPath("wave://settings/history?at=12"), "/settings/history?at=12");
    assert.equal(waveLinkPath("wave://"), "/");
  });
});
