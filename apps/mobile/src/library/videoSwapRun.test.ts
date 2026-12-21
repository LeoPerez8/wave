import assert from "node:assert/strict";
import { test } from "node:test";

import {
  videoSwapCancelled,
  videoSwapRows,
  type TrashAnswer,
  type VideoSwapRun,
  type YtAlbumSong,
} from "@wave/core";

import {
  runVideoSwap,
  type LandedOriginal,
  type SwapVideo,
  type VideoSwapDeps,
} from "./videoSwapRun.ts";

const original = (videoId: string): YtAlbumSong => ({
  videoId,
  title: "ABISSAL",
  artists: ["Scalene"],
  album: "Respiro",
  albumId: null,
  durationMs: 212_000,
  artworkUrl: null,
  explicit: false,
  videoType: "MUSIC_VIDEO_TYPE_ATV",
});

const videos: SwapVideo[] = [1, 2, 3].map((id) => ({
  id,
  path: `/Music/video ${id}.m4a`,
  original: original(`audio${id}`),
}));

/** A phone answering each step; [log] says what it did, in order. */
const phone = (
  over: {
    answer?: TrashAnswer;
    fails?: readonly number[];
    changed?: readonly number[];
    known?: readonly number[];
    onDownload?: (video: SwapVideo, deps: VideoSwapDeps<string>) => void;
  } = {},
) => {
  const log: string[] = [];
  const shown: (VideoSwapRun | null)[] = [];
  let run: VideoSwapRun | null = null;
  const deps: VideoSwapDeps<string> = {
    progress: {
      get: () => run,
      set: (next) => {
        run = next;
        shown.push(next);
      },
    },
    download: async (video) => {
      log.push(`download ${video.original.videoId}`);
      over.onDownload?.(video, deps);
      if (over.fails?.includes(video.id) === true) return null;
      return {
        id: 100 + video.id,
        path: `/Music/original ${video.id}.m4a`,
        fresh: over.known?.includes(video.id) !== true,
      };
    },
    merge: async (video, landed) => {
      if (over.changed?.includes(video.id) === true) return null;
      log.push(`merge ${video.id} → ${landed.id}`);
      return [`moved ${video.id}`];
    },
    trash: async (paths) => {
      log.push(`trash ${paths.join(", ")}`);
      return over.answer ?? "granted";
    },
    undo: async (moved) => void log.push(`undo ${moved.join(", ")}`),
    discard: async (originals: readonly LandedOriginal[]) =>
      void log.push(`discard ${originals.map((o) => o.id).join(", ")}`),
    leave: async (ids) => void log.push(`leave ${ids.join(", ")}`),
    language: () => "pt-BR",
  };
  return { deps, log, shown, run: () => run };
};

test("downloads each original, moves the video's history to it, then asks to trash the videos once", async () => {
  const { deps, log, run } = phone();
  const outcome = await runVideoSwap(videos, deps);
  assert.deepEqual(log, [
    "download audio1",
    "merge 1 → 101",
    "download audio2",
    "merge 2 → 102",
    "download audio3",
    "merge 3 → 103",
    "trash /Music/video 1.m4a, /Music/video 2.m4a, /Music/video 3.m4a",
    "leave 1, 2, 3",
  ]);
  assert.equal(outcome.toast, "3 videoclipes trocados pela original");
  assert.equal(run(), null);
});

test("shows each step: the swapped videos leave the list as it goes", async () => {
  const lists: number[][] = [];
  const { deps } = phone({
    onDownload: () => {
      const now = deps.progress.get();
      lists.push(videoSwapRows([1, 2, 3], now).map((row) => row.id));
    },
  });
  await runVideoSwap(videos, deps);
  assert.deepEqual(lists, [[1, 2, 3], [2, 3], [3]]);
});

test("undoes everything when Android says no: the history moves back, the new originals go", async () => {
  const { deps, log } = phone({ answer: "denied", known: [2] });
  const outcome = await runVideoSwap(videos, deps);
  assert.deepEqual(log.slice(-3), [
    "trash /Music/video 1.m4a, /Music/video 2.m4a, /Music/video 3.m4a",
    "undo moved 1, moved 2, moved 3",
    // The original of video 2 was in the Library before: it stays.
    "discard 101, 103",
  ]);
  assert.deepEqual(outcome, { undo: true, leave: [], toast: "Nenhum videoclipe foi trocado" });
});

test("leaves a video whose original didn't land, or that changed meanwhile, as it is", async () => {
  const { deps, log } = phone({ fails: [1], changed: [2] });
  const outcome = await runVideoSwap(videos, deps);
  assert.deepEqual(log, [
    "download audio1",
    "download audio2",
    "discard 102",
    "download audio3",
    "merge 3 → 103",
    "trash /Music/video 3.m4a",
    "leave 3",
  ]);
  assert.equal(outcome.toast, "1 videoclipe trocado pela original");
});

test("asks nothing when no video swapped", async () => {
  const { deps, log } = phone({ fails: [1, 2, 3] });
  const outcome = await runVideoSwap(videos, deps);
  assert.equal(
    log.some((line) => line.startsWith("trash")),
    false,
  );
  assert.equal(outcome.toast, "Nenhum videoclipe foi trocado");
});

test("Cancel lets the video in progress finish and trashes what was swapped", async () => {
  const { deps, log } = phone({
    onDownload: (video) => {
      const now = deps.progress.get();
      if (video.id === 2 && now !== null) deps.progress.set(videoSwapCancelled(now));
    },
  });
  const outcome = await runVideoSwap(videos, deps);
  assert.deepEqual(log, [
    "download audio1",
    "merge 1 → 101",
    "download audio2",
    "merge 2 → 102",
    "trash /Music/video 1.m4a, /Music/video 2.m4a",
    "leave 1, 2",
  ]);
  assert.equal(outcome.toast, "2 videoclipes trocados pela original");
});

test("keeps the originals when the history couldn't move back", async () => {
  const { deps, log } = phone({ answer: "denied" });
  const outcome = await runVideoSwap(videos, {
    ...deps,
    undo: async () => {
      throw new Error("busy");
    },
  });
  assert.equal(
    log.some((line) => line.startsWith("discard")),
    false,
  );
  assert.equal(outcome.toast, "Nenhum videoclipe foi trocado");
});
