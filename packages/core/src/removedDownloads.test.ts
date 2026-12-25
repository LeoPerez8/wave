import assert from "node:assert/strict";
import { test } from "node:test";

import { downloadsAskedAgain, downloadsThatStay } from "./index.ts";
import type { YtDownloadJournalJob, YtSong } from "./index.ts";

const song = (videoId: string, title: string): YtSong => ({
  videoId,
  title,
  artists: ["Night Ferry"],
  album: null,
  durationMs: 200_000,
  artworkUrl: null,
  explicit: false,
});
const job = (
  id: string,
  title: string,
  phase: YtDownloadJournalJob["phase"] = "queued",
  aliases: readonly YtSong[] = [],
): YtDownloadJournalJob => ({ id, song: song(id, title), phase, aliases });

test("Undo leaves alone a song whose recording was asked for since under another id", () => {
  const after = [
    job("a", "Harbor", "cancelled"),
    job("b", "Tide", "cancelled"),
    job("c", "Pier", "failed"),
    job("other", "Buoy"),
  ];
  const stayed = downloadsThatStay(after);
  assert.deepEqual([...stayed], ["other"]);
  const now = [
    job("a", "Harbor", "cancelled"),
    job("b", "Tide", "cancelled", [song("b2", "Lantern")]),
    job("c", "Pier", "cancelled"),
    job("other", "Buoy"),
    job("a2", "Harbor", "transferring"),
    job("b3", "Lantern"),
  ];
  assert.deepEqual(downloadsAskedAgain(now, stayed), ["a", "b"]);
});

test("only what was asked for since and is on its way counts", () => {
  const same = job("twin", "Harbor");
  const cancelled = job("a", "Harbor", "cancelled");
  const stayed = downloadsThatStay([cancelled, same]);
  // The twin was downloading beside it all along, so Undo brings back exactly what was there.
  assert.deepEqual(downloadsAskedAgain([cancelled, same], stayed), []);
  // One asked for since that failed or was cancelled again doesn't stand in its way.
  for (const phase of ["failed", "cancelled"] as const)
    assert.deepEqual(downloadsAskedAgain([cancelled, job("a2", "Harbor", phase)], stayed), []);
  assert.deepEqual(downloadsAskedAgain([cancelled], stayed), []);
});
