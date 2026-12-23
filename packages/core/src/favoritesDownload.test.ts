import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  downloadingList,
  FAVORITES_ORIGIN,
  favoritesDownload,
  favoritesDownloadButton,
  favoritesDownloadView,
} from "./index.ts";
import type {
  FavoritesDownloadEntry,
  FavoritesDownloadInput,
  YtDownloadJournalJob,
  YtSong,
} from "./index.ts";

const song = (videoId: string): YtSong & { readonly albumId: null } => ({
  videoId,
  title: `Song ${videoId}`,
  artists: ["Artist"],
  album: null,
  durationMs: 200_000,
  artworkUrl: null,
  explicit: false,
  albumId: null,
});

const job = (id: string, patch: Partial<YtDownloadJournalJob> = {}): YtDownloadJournalJob => ({
  id,
  song: song(id),
  phase: "queued",
  ...patch,
});

const stream = (videoId: string): FavoritesDownloadEntry => ({
  source: "stream",
  song: song(videoId),
});
const library = (id: number, path: string | null): FavoritesDownloadEntry => ({
  source: "library",
  track: { id, path },
});

const nothingInLibrary = (): boolean => false;

/** Where the Favorites Download stands and what acting on it does. */
const favoritesDownloadBoth = (
  entries: readonly FavoritesDownloadEntry[],
  input: FavoritesDownloadInput<YtSong>,
) => ({
  ...favoritesDownloadView(entries, input.inLibrary)(input.jobs),
  ...favoritesDownload(entries, input),
});

describe("the Favorites screen's Download", () => {
  test("queues every favorite without a file and every starred missing song, nothing else", () => {
    const entries: FavoritesDownloadEntry[] = [
      stream("a"),
      library(1, "/one.mp3"),
      library(7, null),
      {
        source: "unavailable",
        song: {
          title: "Gone",
          artists: ["X"],
          album: null,
          durationMs: null,
          artworkUrl: null,
          reason: "notFound",
        },
      },
      stream("b"),
    ];
    const view = favoritesDownloadBoth(entries, { inLibrary: nothingInLibrary, jobs: [] });
    assert.deepEqual(view.actions, ["downloadPlaylist"]);
    assert.deepEqual(
      view.toDownload.map(({ song: { videoId } }) => videoId),
      ["a", "b"],
    );
    assert.deepEqual(view.missingToDownload, [7]);
    assert.equal(view.line, null);
    assert.equal(favoritesDownloadButton(view)?.label, "Download");
  });

  test("is hidden once every favorite has a file, not Downloaded", () => {
    const view = favoritesDownloadBoth([library(1, "/one.mp3"), library(2, "/two.mp3")], {
      inLibrary: nothingInLibrary,
      jobs: [],
    });
    assert.deepEqual(view.actions, []);
    assert.equal(favoritesDownloadButton(view), null);
  });

  test("counts both kinds on the progress line, and Cancel stops both", () => {
    const entries = [stream("a"), library(7, null), library(8, null)];
    const view = favoritesDownloadBoth(entries, {
      inLibrary: nothingInLibrary,
      jobs: [job("a", { phase: "transferring" }), job("missing:7"), job("missing:8")],
    });
    assert.equal(view.line, "Downloading · 0 of 3");
    assert.deepEqual(view.actions, ["cancelPlaylistDownload"]);
    assert.deepEqual([...view.toCancel].sort(), ["a", "missing:7", "missing:8"]);
    assert.equal(favoritesDownloadButton(view, "pt-BR")?.label, "Cancelar");
  });

  test("a missing song filled in counts as saved; Retry Failed asks for both kinds again", () => {
    const entries = [stream("a"), library(7, "/seven.mp3"), library(8, null)];
    const view = favoritesDownloadBoth(entries, {
      inLibrary: nothingInLibrary,
      jobs: [
        job("a", { phase: "failed", reason: "account" }),
        job("missing:7", { phase: "completed", acknowledged: true, saved: { path: "/seven.mp3" } }),
        job("missing:8", { phase: "failed", reason: "account" }),
      ],
    });
    assert.deepEqual(view.actions, ["retryFailed"]);
    assert.deepEqual(
      view.toRetry.map(({ song: { videoId } }) => videoId),
      ["a"],
    );
    assert.deepEqual(view.missingToRetry, [8]);
    assert.deepEqual(view.missingToDownload, []);

    const going = favoritesDownloadBoth(entries, {
      inLibrary: nothingInLibrary,
      jobs: [
        job("a"),
        job("missing:7", { phase: "completed", acknowledged: true, saved: { path: "/seven.mp3" } }),
      ],
    });
    assert.equal(going.line, "Downloading · 1 of 2");
  });

  test("a favorite without a file the Library already has isn't asked for", () => {
    const view = favoritesDownloadBoth([stream("a")], {
      inLibrary: ({ videoId }) => videoId === "a",
      jobs: [],
    });
    assert.deepEqual(view.actions, []);
  });
});

describe("FAVORITES_ORIGIN", () => {
  test("songs the Favorites Download queued wait under Favorites in Downloading", () => {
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
      origin: FAVORITES_ORIGIN,
    });
    const { groups } = downloadingList([job("touch"), job("crush")]);
    assert.deepEqual(
      groups.map((group) => [group.name, group.line]),
      [["Favorites", "2 songs left"]],
    );
  });
});
