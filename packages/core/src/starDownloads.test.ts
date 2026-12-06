import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  FAVORITES_DOWNLOAD_ORIGIN,
  downloadingList,
  starOnlyDownloadsToCancel,
  ytSongStarred,
  type YtDownloadJournalJob,
  type YtDownloadStatus,
} from "./index.ts";

const waiting: YtDownloadStatus = { kind: "queued" };
const transferring: YtDownloadStatus = {
  kind: "downloading",
  received: 1_000,
  total: 4_000,
  phase: "transferring",
};
const saving: YtDownloadStatus = { kind: "saving" };
const failed: YtDownloadStatus = { kind: "failed", reason: "offline" };
const done: YtDownloadStatus = { kind: "done", path: "/music/Daft Punk/Touch.m4a" };

describe("FAVORITES_DOWNLOAD_ORIGIN", () => {
  test("songs a star queued wait under Favorites in Downloading", () => {
    const job = (id: string): YtDownloadJournalJob => ({
      id,
      song: {
        videoId: id,
        title: id,
        artists: ["Daft Punk"],
        album: null,
        durationMs: null,
        artworkUrl: null,
        explicit: false,
      },
      phase: "queued",
      origin: FAVORITES_DOWNLOAD_ORIGIN,
    });
    const { groups } = downloadingList([job("touch"), job("crush")]);
    assert.deepEqual(
      groups.map((group) => [group.name, group.line]),
      [["Favorites", "2 songs left"]],
    );
  });
});

describe("ytSongStarred", () => {
  test("a YT Music song is starred as its pending favorite", () => {
    assert.equal(ytSongStarred("v1", null, new Set(), new Set(["v1"])), true);
    assert.equal(ytSongStarred("v1", null, new Set([7]), new Set()), false);
  });

  test("once the Library has it, the Library song's star counts", () => {
    assert.equal(ytSongStarred("v1", { id: 7 }, new Set([7]), new Set()), true);
    assert.equal(ytSongStarred("v1", { id: 7 }, new Set(), new Set()), false);
  });

  test("while the arriving file settles its pending favorite, the star stays lit", () => {
    assert.equal(ytSongStarred("v1", { id: 7 }, new Set(), new Set(["v1"])), true);
  });
});

describe("starOnlyDownloadsToCancel", () => {
  const statuses = new Map<string, YtDownloadStatus>([
    ["waiting", waiting],
    ["transferring", transferring],
    ["saving", saving],
    ["failed", failed],
    ["done", done],
    ["missing:7", waiting],
  ]);
  const statusOf = (id: string): YtDownloadStatus | null => statuses.get(id) ?? null;

  test("cancels each download only a star asked for that is waiting or failed: favoriting no longer downloads", () => {
    const stored = JSON.stringify(["waiting", "failed", "missing:7"]);
    assert.deepEqual(starOnlyDownloadsToCancel(stored, statusOf), [
      "waiting",
      "failed",
      "missing:7",
    ]);
  });

  test("lets one already downloading or saving finish, and leaves one done or gone", () => {
    const stored = JSON.stringify(["transferring", "saving", "done", "gone"]);
    assert.deepEqual(starOnlyDownloadsToCancel(stored, statusOf), []);
  });

  test("leaves downloads the owner asked for: only the stored star-asked ones are cancelled", () => {
    assert.deepEqual(starOnlyDownloadsToCancel(JSON.stringify(["failed"]), statusOf), ["failed"]);
  });

  test("cancels nothing when nothing, or nothing readable, is stored", () => {
    assert.deepEqual(starOnlyDownloadsToCancel(null, statusOf), []);
    assert.deepEqual(starOnlyDownloadsToCancel("not json", statusOf), []);
  });
});
