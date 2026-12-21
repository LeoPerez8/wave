import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { throttledFailures, throttledFailuresLine } from "./index.ts";
import type { ThrottledFailureJob, ThrottledFailuresInput, YtSong } from "./index.ts";

const song = (videoId: string): YtSong => ({
  videoId,
  title: `Song ${videoId}`,
  artists: ["Artist"],
  album: null,
  durationMs: null,
  artworkUrl: null,
  explicit: false,
});

/** A YouTube download that failed as unavailable at its first attempt: what Oct 18 left. */
const refused = (
  videoId: string,
  patch: Partial<ThrottledFailureJob> = {},
): ThrottledFailureJob => ({
  id: videoId,
  song: song(videoId),
  phase: "failed",
  reason: "ytUnavailable",
  source: "youtube",
  attempts: 1,
  ...patch,
});

const input = (
  patch: Partial<ThrottledFailuresInput<YtSong>> = {},
): ThrottledFailuresInput<YtSong> => ({
  inLibrary: () => false,
  missingTrackIds: new Set(),
  ...patch,
});

const ids = (jobs: readonly ThrottledFailureJob[], given = input()) =>
  throttledFailures(jobs, given).map((failed) => failed.id);

describe("the songs YouTube's Oct 18 limit failed go back to the queue once", () => {
  test("a song that failed as unavailable at its first attempt goes again, as its Retry asks", () => {
    const [failed, ...rest] = throttledFailures([refused("a")], input());
    assert.deepEqual(rest, []);
    assert.equal(failed?.id, "a");
    assert.deepEqual(failed?.retry, { kind: "song", song: song("a") });
  });

  test("only that failure: other reasons, later attempts, local files and imports stay as they are", () => {
    const jobs = [
      refused("twice", { attempts: 2 }),
      refused("offline", { reason: "offline" }),
      refused("failed", { reason: "failed" }),
      refused("mp3", { source: "mp3" }),
      refused("queued", { phase: "queued" }),
      refused("unimported", { phase: "completed", importFailure: "ytUnavailable" }),
      refused("kept"),
    ];
    assert.deepEqual(ids(jobs), ["kept"]);
  });

  test("a song failed under the new rules, after YouTube's refusals were retried, isn't asked again", () => {
    assert.deepEqual(ids([refused("retried", { refusedAt: 1_000 }), refused("old")]), ["old"]);
  });

  test("a song downloaded since, or a missing song found since, is left alone", () => {
    const jobs = [refused("landed"), refused("missing:7"), refused("missing:8"), refused("still")];
    const given = input({
      inLibrary: (s) => s.videoId === "landed",
      missingTrackIds: new Set([8]),
    });
    assert.deepEqual(ids(jobs, given), ["missing:8", "still"]);
  });

  test("an update never starts a replacement without confirmation", () => {
    assert.deepEqual(ids([refused("downgrade:4")]), []);
  });

  test("the app log says how many went back", () => {
    assert.equal(
      throttledFailuresLine(655),
      "655 songs that failed as unavailable while YouTube limited downloads went back to the queue",
    );
    assert.equal(
      throttledFailuresLine(1),
      "1 song that failed as unavailable while YouTube limited downloads went back to the queue",
    );
    assert.equal(
      throttledFailuresLine(0),
      "No songs that failed as unavailable while YouTube limited downloads needed to go back to the queue",
    );
  });
});
