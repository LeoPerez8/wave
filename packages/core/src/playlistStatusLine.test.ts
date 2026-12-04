import assert from "node:assert/strict";
import test from "node:test";

import { playlistStatusLine } from "./index.ts";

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
  assert.equal(
    playlistStatusLine({ releaseDates: true, privateCopyNotice: true }),
    "releaseDates",
  );
  assert.equal(playlistStatusLine({ privateCopyNotice: true }), "privateCopyNotice");
  assert.equal(playlistStatusLine({}), null);
});
