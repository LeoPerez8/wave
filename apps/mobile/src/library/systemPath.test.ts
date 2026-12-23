import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { routedSystemPath, waveLinkPath } from "./systemPath.ts";

describe("which path expo-router takes from a link Android hands Wave", () => {
  /** Wave's native inbox, holding [pending]. */
  const phone = (pending: string | null = null, granted = true) => ({
    hasAllFilesAccess: () => granted,
    takeOpenedLink: () => {
      const taken = pending;
      pending = null;
      return taken;
    },
  });
  const link = "https://music.youtube.com/watch?v=dQw4w9WgXcQ&si=abc";

  test("a song link that opened Wave starts it at its root, the inbox playing the song", () => {
    assert.equal(routedSystemPath({ path: link, initial: true }, phone()), "/");
    assert.equal(
      routedSystemPath({ path: "HTTP://open.spotify.com/track/x", initial: true }, phone()),
      "/",
    );
  });

  test("a song link reaching a Wave already open leaves the screen where it is", () => {
    assert.equal(routedSystemPath({ path: link, initial: false }, phone()), null);
  });

  test("Wave's own link that started it routes there", () => {
    const own = "wave://settings/library";
    assert.equal(routedSystemPath({ path: own, initial: true }, phone(own)), own);
  });

  test("a root mounted again on the same link starts at its root, so the link opens once", () => {
    const own = "wave://settings/library";
    const inbox = phone(own);
    assert.equal(routedSystemPath({ path: own, initial: true }, inbox), own);
    assert.equal(routedSystemPath({ path: own, initial: true }, inbox), "/");
  });

  test("with no file access yet, the link waits in its inbox for the Library's screens", () => {
    const own = "wave:///library/album/7";
    const inbox = phone(own, false);
    assert.equal(routedSystemPath({ path: own, initial: true }, inbox), "/");
    assert.equal(inbox.takeOpenedLink(), own);
  });

  test("Wave's own link reaching a Wave already started is left to its inbox, so it opens once", () => {
    const own = "wave://settings/library";
    const inbox = phone(own);
    assert.equal(routedSystemPath({ path: own, initial: false }, inbox), null);
    assert.equal(inbox.takeOpenedLink(), own);
  });

  test("a wave:// link names its route with two slashes or three, its query kept", () => {
    assert.equal(waveLinkPath("wave://settings/library"), "/settings/library");
    assert.equal(waveLinkPath("wave:///library/album/7"), "/library/album/7");
    assert.equal(waveLinkPath("wave://settings/history?at=12"), "/settings/history?at=12");
    assert.equal(waveLinkPath("wave://"), "/");
  });
});
