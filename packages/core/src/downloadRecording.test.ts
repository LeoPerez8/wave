import assert from "node:assert/strict";
import { test } from "node:test";

import {
  receivedRecordingMatches,
  sameDownloadRecording,
  ytDownloadSharedJob,
  type YtDownloadJournalJob,
  type YtSong,
} from "./index.ts";

const song: YtSong = {
  videoId: "requested",
  title: "Get Lucky",
  artists: ["Daft Punk", "Pharrell Williams"],
  album: "Random Access Memories",
  durationMs: 370_000,
  artworkUrl: null,
  explicit: false,
};
test("received tags and actual duration are checked before trusted tags replace them", () => {
  assert.equal(
    receivedRecordingMatches(
      song,
      { title: "Get Lucky (Live)", artist: "Daft Punk", album: null },
      370_000,
    ),
    false,
  );
  assert.equal(
    receivedRecordingMatches(
      song,
      { title: "Get Lucky", artist: "Pharrell Williams", album: null },
      370_000,
    ),
    false,
  );
  assert.equal(
    receivedRecordingMatches(
      song,
      { title: "Get Lucky", artist: "Daft Punk", album: "Live in Paris" },
      370_000,
    ),
    false,
  );
  assert.equal(
    receivedRecordingMatches(song, { title: null, artist: null, album: null }, 380_000),
    false,
  );
  assert.equal(
    receivedRecordingMatches(song, { title: null, artist: null, album: null }, 371_000),
    true,
  );
  assert.equal(
    receivedRecordingMatches(
      song,
      { title: "Get Lucky", artist: "Daft Punk, Pharrell Williams", album: "Compilation" },
      370_000,
    ),
    true,
  );
  // The artist tag splits into artists as the Library splits credits.
  assert.equal(
    receivedRecordingMatches(
      song,
      { title: "Get Lucky", artist: "Daft Punk; Pharrell Williams", album: null },
      370_000,
    ),
    true,
  );
  assert.equal(
    receivedRecordingMatches(
      song,
      { title: "Get Lucky", artist: "Daft Punk with Pharrell Williams", album: null },
      370_000,
    ),
    true,
  );
  // A vinyl rip's title tag may start with its side.
  assert.equal(
    receivedRecordingMatches(
      song,
      { title: "A2 Get Lucky", artist: "Daft Punk", album: null },
      370_000,
    ),
    true,
  );
  assert.equal(
    receivedRecordingMatches(
      song,
      { title: "A2 Lose Yourself", artist: "Daft Punk", album: null },
      370_000,
    ),
    false,
  );
});

test("different result ids join only a known same recording without collapsing editions or guests", () => {
  assert.equal(
    sameDownloadRecording(song, { ...song, videoId: "other", durationMs: 372_000 }),
    true,
  );
  assert.equal(sameDownloadRecording(song, { ...song, videoId: "other", durationMs: null }), false);
  assert.equal(
    sameDownloadRecording(song, { ...song, videoId: "other", title: "Get Lucky (Radio Edit)" }),
    false,
  );
  assert.equal(
    sameDownloadRecording(song, { ...song, videoId: "other", artists: ["Pharrell Williams"] }),
    false,
  );
  assert.equal(
    sameDownloadRecording(song, {
      ...song,
      videoId: "other",
      artists: ["Daft Punk", "Different Guest"],
    }),
    false,
  );
});

test("simultaneous result ids share one journal job while duration chains cannot widen identity", () => {
  const second = { ...song, videoId: "second", durationMs: 372_000 };
  const third = { ...song, videoId: "third", durationMs: 374_000 };
  const requested: YtDownloadJournalJob = { id: "requested", song, phase: "transferring" };
  assert.equal(ytDownloadSharedJob([requested], second), "requested");
  const shared = { ...requested, aliases: [second] };
  // 374 s is within tolerance of 372 s but not of the requested 370 s.
  assert.equal(ytDownloadSharedJob([shared], third), null);
  assert.equal(ytDownloadSharedJob([{ ...shared, phase: "failed" }], second), null);
  assert.equal(ytDownloadSharedJob([{ ...shared, phase: "cancelled" }], second), null);
  assert.equal(
    ytDownloadSharedJob([{ ...shared, phase: "completed", acknowledged: true }], second),
    null,
  );
  // A job the Library couldn't import has failed: retrying it starts a new one.
  assert.equal(
    ytDownloadSharedJob([{ ...shared, phase: "completed", importFailure: "noFolder" }], second),
    null,
  );
});
