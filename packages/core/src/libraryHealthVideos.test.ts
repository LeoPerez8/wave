import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  healthAllInOrder,
  healthContext,
  healthCount,
  healthFixIds,
  healthFixStarted,
  healthRow,
  healthSourceLine,
  healthVideoOriginal,
  libraryHealth,
  NO_HEALTH_RUN,
  ONLINE_PROBLEMS,
  videoSwapCancelled,
  videoSwapNext,
  videoSwapProgress,
  videoSwapRows,
  videoSwapStarted,
  videoSwapStep,
  videosSwapped,
  writePlaylistYtSong,
  type HealthContext,
  type HealthSong,
  type YtAlbumSong,
} from "./index.ts";
import { en } from "./catalogueEn.ts";
import { ptBR } from "./cataloguePtBr.ts";

const original: YtAlbumSong = {
  videoId: "audio1",
  title: "ABISSAL",
  artists: ["Scalene"],
  album: "Respiro",
  albumId: "MPREb_1",
  durationMs: 212_000,
  artworkUrl: null,
  explicit: false,
  videoType: "MUSIC_VIDEO_TYPE_ATV",
};

const STORED = writePlaylistYtSong(original);

const song = (id: number, over: Partial<HealthSong> = {}): HealthSong => ({
  id,
  path: `/music/${id}.m4a`,
  albumId: 1,
  recordingKey: `album\u001fsong ${id}\u001f1.${id}`,
  durationMs: 235_000,
  hasLyrics: true,
  genre: "Rock",
  trackNumber: id,
  year: 2001,
  explicit: "clean",
  thumbPath: "/thumbs/1.jpg",
  albumless: null,
  ...over,
});

const QUIET: HealthContext = {
  online: true,
  lookupsOn: true,
  run: null,
  lookedUp: [],
  stopped: null,
};

describe("Music Videos' count", () => {
  it("counts a music video only once its original was found", () => {
    const songs = [
      song(1, { videoType: "omv", original: STORED }),
      song(2, { videoType: "ugc", original: STORED }),
      song(3, { videoType: "omv", original: null }),
      song(4, { videoType: "song", original: STORED }),
      song(5, { original: STORED }),
    ];
    const health = libraryHealth(songs);
    assert.deepEqual(health.counts.videos.ids, [1, 2]);
    assert.equal(healthCount(health, "videos"), 2);
  });

  it("takes a file without a recorded kind that came without an album as a music video", () => {
    const inferred = song(1, { videoType: null, albumless: "video", original: STORED });
    assert.deepEqual(healthVideoOriginal(inferred), original);
    assert.equal(healthVideoOriginal(song(2, { albumless: "song", original: STORED })), null);
  });

  it("counts the videos against the share in order", () => {
    const songs = [song(1, { videoType: "omv", original: STORED }), song(2), song(3), song(4)];
    const health = libraryHealth(songs);
    assert.equal(health.inOrder, 3);
    assert.equal(health.percent, 75);
    assert.equal(healthAllInOrder(health), false);
  });

  it("never sends a video to Fix Songs", () => {
    const health = libraryHealth([song(1, { videoType: "omv", original: STORED, genre: null })]);
    assert.deepEqual(healthFixIds(health, ["videos"]), []);
    assert.deepEqual(healthFixIds(health), [1]);
    const { ids, state } = healthFixStarted(NO_HEALTH_RUN, health, [...ONLINE_PROBLEMS, "videos"]);
    assert.deepEqual(ids, [1]);
    assert.equal(state.sent.videos, undefined);
  });
});

describe("Music Videos' row", () => {
  it("offers See with the original as its source, and says None (masculine) at zero", () => {
    assert.deepEqual(healthRow("videos", 3, QUIET), {
      source: "swap",
      action: "see",
      disabled: false,
    });
    const zero = healthRow("videos", 0, QUIET);
    assert.equal(healthSourceLine(zero, en.libraryHealth), "None");
    assert.equal(healthSourceLine(zero, ptBR.libraryHealth), "Nenhum");
    assert.equal(
      healthSourceLine(healthRow("duplicates", 0, QUIET), ptBR.libraryHealth),
      "Nenhuma",
    );
    assert.equal(
      healthSourceLine(healthRow("videos", 3, QUIET), ptBR.libraryHealth),
      "Trocar pela original",
    );
  });

  it("keeps See offline: only the list's Swap needs the network", () => {
    assert.equal(healthRow("videos", 3, { ...QUIET, online: false }).disabled, false);
  });

  it("says how far a swap is while it runs, with no button", () => {
    const health = libraryHealth([song(1, { videoType: "omv", original: STORED })]);
    const context = healthContext(NO_HEALTH_RUN, health, {
      online: true,
      lookupsOn: true,
      running: false,
      videoSwap: { done: 1, total: 3 },
    });
    const row = healthRow("videos", 2, context);
    assert.equal(row.action, null);
    assert.equal(healthSourceLine(row, ptBR.libraryHealth), "Trocando… 1 de 3");
    assert.equal(healthSourceLine(row, en.libraryHealth), "Swapping… 1 of 3");
  });
});

describe("Swap for the Original", () => {
  it("counts the video it's on in its progress: 1 of 3 while the first downloads", () => {
    const started = videoSwapStarted([1, 2, 3]);
    assert.deepEqual(videoSwapProgress(started), { done: 1, total: 3 });
    const last = videoSwapStep(videoSwapStep(started, true), true);
    assert.deepEqual(videoSwapProgress(last), { done: 3, total: 3 });
    assert.deepEqual(videoSwapProgress(videoSwapStep(last, true)), { done: 3, total: 3 });
  });

  it("goes through the videos in order: the one it's on downloads, the rest are queued", () => {
    const run = videoSwapStarted([1, 2, 3]);
    assert.equal(videoSwapNext(run), 1);
    assert.deepEqual(videoSwapRows([1, 2, 3], run), [
      { id: 1, state: "downloading" },
      { id: 2, state: "queued" },
      { id: 3, state: "queued" },
    ]);
  });

  it("takes a swapped video out of the list and keeps one whose swap failed", () => {
    let run = videoSwapStep(videoSwapStarted([1, 2, 3]), true);
    assert.deepEqual(videoSwapRows([1, 2, 3], run), [
      { id: 2, state: "downloading" },
      { id: 3, state: "queued" },
    ]);
    run = videoSwapStep(run, false);
    assert.deepEqual(run.swapped, [1]);
    assert.deepEqual(videoSwapRows([1, 2, 3], run), [
      { id: 2, state: null },
      { id: 3, state: "downloading" },
    ]);
    run = videoSwapStep(run, true);
    assert.equal(videoSwapNext(run), null);
    assert.deepEqual(videoSwapStep(run, true), run);
  });

  it("lists every video as it is when no swap runs", () => {
    assert.deepEqual(videoSwapRows([4, 5], null), [
      { id: 4, state: null },
      { id: 5, state: null },
    ]);
  });

  it("lets the video in progress finish on Cancel and drops the queued ones", () => {
    const run = videoSwapCancelled(videoSwapStep(videoSwapStarted([1, 2, 3]), true));
    assert.deepEqual(run.ids, [1, 2]);
    assert.equal(videoSwapNext(run), 2);
    assert.deepEqual(videoSwapRows([1, 2, 3], run), [
      { id: 2, state: "downloading" },
      { id: 3, state: null },
    ]);
    assert.equal(videoSwapNext(videoSwapStep(run, true)), null);
  });

  it("asks once per video, even when given one twice", () => {
    assert.deepEqual(videoSwapStarted([1, 1, 2]).ids, [1, 2]);
  });
});

describe("after Android's answer", () => {
  it("takes the swapped videos out of the Library once trashed, and says how many", () => {
    assert.deepEqual(videosSwapped([1, 2, 3], "granted", "pt-BR"), {
      undo: false,
      leave: [1, 2, 3],
      toast: "3 videoclipes trocados pela original",
    });
    assert.equal(
      videosSwapped([1], "granted", "en").toast,
      "1 music video swapped for the original",
    );
    assert.equal(
      videosSwapped([1], "granted", "pt-BR").toast,
      "1 videoclipe trocado pela original",
    );
  });

  it("undoes everything when Android says no or can't ask", () => {
    for (const answer of ["denied", "failed", "busy"] as const) {
      const outcome = videosSwapped([1, 2], answer, "en");
      assert.deepEqual(outcome, { undo: true, leave: [], toast: "No music video was swapped" });
    }
    assert.equal(videosSwapped([1], "denied", "pt-BR").toast, "Nenhum videoclipe foi trocado");
  });

  it("asks nothing and undoes nothing when no video was swapped", () => {
    assert.deepEqual(videosSwapped([], null, "en"), {
      undo: false,
      leave: [],
      toast: "No music video was swapped",
    });
  });
});
