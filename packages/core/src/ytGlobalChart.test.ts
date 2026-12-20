import assert from "node:assert/strict";
import { test } from "node:test";

import {
  westernTop,
  chartAlbum,
  YT_CHART_READ_MS,
  parseYtGlobalChart,
  storedYtGlobalChart,
  withYtGlobalChartRead,
  ytGlobalChartReadDue,
  type YtGlobalChartEntry,
} from "./index.ts";

const NOW = Date.UTC(2026, 11, 19, 12);

const song = (videoId: string) => ({
  videoId,
  title: `Song ${videoId}`,
  artists: ["Someone", "Another"],
  album: null,
  albumId: null,
  durationMs: 178_000,
  artworkUrl: `https://lh3.example/${videoId}`,
  explicit: false,
  videoType: "MUSIC_VIDEO_TYPE_OMV",
});

const entries = (positions: readonly number[]): YtGlobalChartEntry[] =>
  positions.map((position) => ({ position, song: song(`v${position}`) }));

test("the global chart is read when none is kept, then once a week", () => {
  assert.equal(ytGlobalChartReadDue(null, { now: NOW }), true);
  const kept = withYtGlobalChartRead(null, entries([1, 2]), NOW);
  assert.equal(ytGlobalChartReadDue(kept, { now: NOW + YT_CHART_READ_MS - 1 }), false);
  assert.equal(ytGlobalChartReadDue(kept, { now: NOW + YT_CHART_READ_MS }), true);
  // A clock set back reads it again rather than waiting a week from the future.
  assert.equal(ytGlobalChartReadDue(kept, { now: NOW - 1 }), true);
  // Not again within ten minutes of a read that failed.
  assert.equal(ytGlobalChartReadDue(null, { now: NOW, failedAt: NOW - 60_000 }), false);
  assert.equal(ytGlobalChartReadDue(null, { now: NOW, failedAt: NOW - 11 * 60_000 }), true);
});

test("a read keeps the chart's top 50 places, with the positions the chart gave", () => {
  const read = entries(Array.from({ length: 100 }, (_, index) => index + 1).filter((p) => p !== 7));
  const kept = withYtGlobalChartRead(null, read, NOW);
  assert.equal(kept?.readAt, NOW);
  assert.equal(kept?.entries.length, 49);
  assert.deepEqual(
    kept?.entries.slice(5, 7).map((entry) => entry.position),
    [6, 8],
  );
  assert.equal(kept?.entries.at(-1)?.position, 50);
});

test("a read that found nothing leaves the kept chart as it was", () => {
  const kept = withYtGlobalChartRead(null, entries([1]), NOW);
  assert.equal(withYtGlobalChartRead(kept, [], NOW + 1), kept);
  assert.equal(withYtGlobalChartRead(null, [], NOW), null);
});

test("the kept chart is saved and read back, and anything unreadable is nothing", () => {
  const kept = withYtGlobalChartRead(null, entries([1, 3]), NOW);
  assert.deepEqual(parseYtGlobalChart(storedYtGlobalChart(kept)), kept);
  assert.equal(storedYtGlobalChart(null), null);
  assert.equal(parseYtGlobalChart(null), null);
  assert.equal(parseYtGlobalChart("not json"), null);
  assert.equal(parseYtGlobalChart(JSON.stringify({ readAt: "x", entries: [] })), null);
  // An unreadable row is left out; the others keep their places.
  const stored = JSON.stringify({
    readAt: NOW,
    entries: [
      { position: 1, song: song("a") },
      { position: 2, song: { title: "no video" } },
      { position: "3", song: song("c") },
      { position: 4, song: song("d") },
    ],
  });
  assert.deepEqual(
    parseYtGlobalChart(stored)?.entries.map((entry) => [entry.position, entry.song.videoId]),
    [
      [1, "a"],
      [4, "d"],
    ],
  );
});

test("a cross-market hit beats a local number one and a repeated video scores once per country", () => {
  const [one, two] = entries([1, 2]);
  const result = westernTop([[one!, two!, one!], [{ ...two!, position: 3 }]]);
  assert.deepEqual(
    result.map((row) => [row.position, row.song.videoId]),
    [
      [1, "v2"],
      [2, "v1"],
    ],
  );
  assert.equal(westernTop([entries(Array.from({ length: 100 }, (_, i) => i + 1))]).length, 50);
});
test("a chart video borrows only the matching audio album and survives storage", () => {
  const video = song("video");
  const audio = { ...video, videoId: "audio", album: "Record", albumId: "MPRE1" };
  assert.equal(
    chartAlbum(video, [
      { ...audio, artists: ["Other"] },
      { ...audio, title: "Different" },
    ]),
    video,
  );
  const enriched = chartAlbum(video, [audio]);
  assert.deepEqual(enriched, { ...video, album: "Record", albumId: "MPRE1" });
  const kept = withYtGlobalChartRead(null, [{ position: 1, song: enriched }], NOW);
  assert.equal(parseYtGlobalChart(storedYtGlobalChart(kept))?.entries[0]?.song.albumId, "MPRE1");
});
