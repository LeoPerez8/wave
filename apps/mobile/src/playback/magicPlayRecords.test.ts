import assert from "node:assert/strict";
import { test } from "node:test";
import {
  MAGIC_QUEUE_CONTEXT,
  completeMagicRadioBatch,
  createMagicPlayLog,
  rankRadioSongs,
  startStreamedMagicQueue,
  type MagicPlayRecord,
  type MagicSession,
  type YtAlbumSong,
} from "@wave/core";

import { magicPlayRecorder } from "./magicPlayRecords.ts";

const song = (videoId: string): YtAlbumSong => ({
  videoId,
  title: `Song ${videoId}`,
  artists: [`Artist ${videoId}`],
  album: null,
  albumId: null,
  durationMs: 200_000,
  artworkUrl: null,
  explicit: false,
});

const end = (trackId: string, listenedMs: number) => ({
  play: {
    trackId,
    context: { kind: MAGIC_QUEUE_CONTEXT, id: "s1" },
    startedAt: 0,
    endReason: "skipped" as const,
    listenedMs,
  },
  byNext: true,
});

test("a Magic Queue play on the phone records its batch and slot", () => {
  const started = startStreamedMagicQueue(song("seed"), { id: "s1", ytShare: 1 }).session;
  const ranked = rankRadioSongs(
    { artists: ["Artist seed"] },
    {
      pages: [{ id: "song:seed", artists: [], songs: ["a", "b", "c"].map(song) }],
      popularityOf: () => 0.7,
    },
    { popularity: 4 },
  );
  let session: MagicSession | null = completeMagicRadioBatch(started, ranked, []).session;
  let kept: readonly MagicPlayRecord[] = [];
  const lines: string[] = [];
  const record = magicPlayRecorder({
    session: () => session,
    save: (next) => (session = next),
    plays: createMagicPlayLog({
      load: () => kept,
      save: (records) => (kept = records),
      reportedAt: () => null,
      setReportedAt: () => {},
      log: (line) => lines.push(line),
      now: () => 0,
    }),
  });
  record(end("yt:b", 60_000));
  assert.deepEqual(
    kept.map((play) => ({
      session: play.session,
      batch: play.batch,
      slot: play.slot,
      popularity: play.popularity,
      popularityStep: play.popularityStep,
      earlySkip: play.earlySkip,
    })),
    [{ session: "s1", batch: 1, slot: 1, popularity: 0.7, popularityStep: 4, earlySkip: false }],
  );
  // The saved session no longer holds the song's origin: a replay isn't the batch's play.
  record(end("yt:b", 1_000));
  assert.equal(kept.length, 1);
  assert.equal(lines.length, 1);
  assert.doesNotMatch(lines[0]!, /Song|Artist/);
  // No Magic Queue playing: nothing is kept.
  session = null;
  record(end("yt:c", 1_000));
  assert.equal(kept.length, 1);
});
