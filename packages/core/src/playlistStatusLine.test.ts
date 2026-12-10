import assert from "node:assert/strict";
import test from "node:test";

import { playlistStatusDetailsOffered, playlistStatusLine } from "./index.ts";

test("a playlist shows only its highest-priority status", () => {
  assert.equal(
    playlistStatusLine({
      importProgress: true,
      downloadProgress: true,
      ytMusicRead: true,
      unavailableTryAgain: true,
      releaseDates: true,
      privateCopyNotice: true,
    }),
    "importProgress",
  );
  assert.equal(
    playlistStatusLine({
      downloadProgress: true,
      ytMusicRead: true,
      unavailableTryAgain: true,
      releaseDates: true,
      privateCopyNotice: true,
    }),
    "downloadProgress",
  );
  assert.equal(
    playlistStatusLine({
      ytMusicRead: true,
      unavailableTryAgain: true,
      releaseDates: true,
      privateCopyNotice: true,
    }),
    "ytMusicRead",
  );
  assert.equal(
    playlistStatusLine({
      unavailableTryAgain: true,
      releaseDates: true,
      privateCopyNotice: true,
    }),
    "unavailableTryAgain",
  );
  assert.equal(playlistStatusLine({ releaseDates: true, privateCopyNotice: true }), "releaseDates");
  assert.equal(playlistStatusLine({ privateCopyNotice: true }), "privateCopyNotice");
  assert.equal(playlistStatusLine({}), null);
});

test("a playlist offers its status details only while it has a status", () => {
  assert.equal(playlistStatusDetailsOffered({}), false);
  assert.equal(
    playlistStatusDetailsOffered({
      importProgress: false,
      downloadProgress: false,
      ytMusicRead: false,
      unavailableTryAgain: false,
      releaseDates: false,
      privateCopyNotice: false,
      importResult: false,
      tryingAgain: false,
    }),
    false,
  );
  assert.equal(playlistStatusDetailsOffered({ releaseDates: true }), true);
  assert.equal(playlistStatusDetailsOffered({ privateCopyNotice: true }), true);
  // Shown only in the card, never under the name.
  assert.equal(playlistStatusDetailsOffered({ importResult: true }), true);
  assert.equal(playlistStatusDetailsOffered({ tryingAgain: true }), true);
});
