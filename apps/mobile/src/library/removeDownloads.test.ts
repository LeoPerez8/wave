import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";
import type { AlertSpec, LeavingSong } from "@wave/core";
import { catalogueOf } from "@wave/core";
import type { DownloadedFile, DownloadsOf } from "@wave/client/db/removeDownloads";

import { createRemoveDownloads, type RemoveDownloadsPorts } from "./removeDownloads.ts";

const file = (id: number, patch: Partial<DownloadedFile> = {}): DownloadedFile => ({
  id,
  path: `/Music/${id}.m4a`,
  title: `Song ${id}`,
  sizeBytes: 4_000_000,
  videoId: `v${id}`,
  inAnotherPlaylist: false,
  starred: false,
  onYouTubeMusic: true,
  ...patch,
});
const LIST: DownloadsOf = { kind: "playlist", id: 1 };
const NO_STARS = { ids: new Set<number>(), videos: new Set<string>() };
const leaving: LeavingSong = {
  videoId: "v1",
  title: "Song 1",
  artist: "Artist",
  artists: ["Artist"],
  album: "Album",
  durationMs: 200_000,
  explicit: false,
};

/** The flow over [songs], answering the question with [answer]; [reads] replaces each read in turn. */
const setUp = (
  reads: readonly (readonly DownloadedFile[] | Error)[],
  patch: Partial<RemoveDownloadsPorts> = {},
  answer = true,
) => {
  const log: string[] = [];
  const alerts: AlertSpec[] = [];
  let read = 0;
  const remove = createRemoveDownloads({
    read: async () => {
      const songs = reads[Math.min(read++, reads.length - 1)]!;
      if (songs instanceof Error) throw songs;
      return songs;
    },
    stars: async () => NO_STARS,
    online: () => true,
    ytMusicOn: () => true,
    language: () => "en",
    ask: async (alert) => {
      alerts.push(alert);
      return alert.action !== undefined && answer;
    },
    failed: async (error) => void log.push(`failed: ${(error as Error).message}`),
    playing: () => null,
    leaving: async () => leaving,
    deleteSongs: async (songs, { filesGone }) => {
      log.push(`delete ${songs.map(({ id }) => id).join()}`);
      await filesGone?.(songs);
      log.push("left the queue");
    },
    streamInstead: async (trackId, song) => void log.push(`${trackId} streams ${song.videoId}`),
    ...patch,
  });
  return { remove, log, alerts };
};

test("only what goes is deleted, once confirmed", async () => {
  const songs = [
    file(1),
    file(2, { inAnotherPlaylist: true }),
    file(3, { starred: true }),
    file(4, { onYouTubeMusic: false }),
    file(5, { inAnotherPlaylist: null }),
    file(6),
  ];
  const { remove, log, alerts } = setUp([songs]);
  await remove(LIST, "playlist");
  assert.equal(alerts[0]?.title, "Remove 2 downloads?");
  assert.deepEqual(log, ["delete 1,6", "left the queue"]);

  const cancelled = setUp([songs], {}, false);
  await cancelled.remove(LIST, "playlist");
  assert.deepEqual(cancelled.log, []);
});

test("with nothing to remove it says so, and asks and deletes nothing", async () => {
  const { remove, log, alerts } = setUp([[file(1, { starred: true })]]);
  await remove(LIST, "playlist");
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0]!.title, "Nothing to remove");
  assert.equal(alerts[0]!.action, undefined);
  assert.deepEqual(log, []);
});

test("a song starred or added to another playlist while the question was open stays", async () => {
  const asked = [file(1), file(2), file(3)];
  const { remove, log } = setUp([
    asked,
    [file(1, { starred: true }), file(2, { inAnotherPlaylist: true }), file(3), file(4)],
  ]);
  await remove(LIST, "playlist");
  assert.deepEqual(log, ["delete 3", "left the queue"]);
});

test("a star still being saved when the question is confirmed keeps its song", async () => {
  let reads = 0;
  const { remove, log } = setUp([[file(1), file(2), file(3)]], {
    // Song 1 is starred by its row, song 2 by its video, after the question opened.
    stars: async () => (reads++ === 0 ? NO_STARS : { ids: new Set([1]), videos: new Set(["v2"]) }),
  });
  await remove(LIST, "playlist");
  assert.deepEqual(log, ["delete 3", "left the queue"]);
});

test("everything kept meanwhile: it says why, and deletes nothing", async () => {
  const { remove, log, alerts } = setUp([[file(1)], [file(1, { starred: true })]]);
  await remove(LIST, "playlist");
  assert.deepEqual(
    alerts.map(({ title }) => title),
    ["Remove 1 download?", "Nothing to remove"],
  );
  assert.deepEqual(log, []);
});

test("a read that fails, before the question or after it, deletes nothing and says so", async () => {
  const before = setUp([new Error("closed")]);
  await before.remove(LIST, "playlist");
  assert.deepEqual([before.log, before.alerts.length], [["failed: closed"], 0]);
  const after = setUp([[file(1)], new Error("closed")]);
  await after.remove(LIST, "playlist");
  assert.deepEqual([after.log, after.alerts.length], [["failed: closed"], 1]);
});

test("stars that can't be read keep every song", async () => {
  const { remove, log, alerts } = setUp([[file(1)]], {
    stars: () => Promise.reject(new Error("closed")),
  });
  await remove(LIST, "playlist");
  assert.equal(alerts[0]!.title, "Nothing to remove");
  assert.deepEqual(log, []);
});

test("the question says the songs won't play offline or with YT Music off", async () => {
  const offline = setUp([[file(1)]], { online: () => false }, false);
  await offline.remove(LIST, "playlist");
  assert.match(offline.alerts[0]!.message, /offline/);
  const off = setUp([[file(1)]], { ytMusicOn: () => false }, false);
  await off.remove(LIST, "playlist");
  assert.match(off.alerts[0]!.message, /YT Music is off/);
});

test("the playing song goes on streamed before the others leave the queue; a kept one plays on", async () => {
  const { remove, log } = setUp([[file(1), file(2)]], { playing: () => "1" });
  await remove(LIST, "playlist");
  assert.deepEqual(log, ["delete 1,2", "1 streams v1", "left the queue"]);

  const kept = setUp([[file(1, { starred: true }), file(2)]], { playing: () => "1" });
  await kept.remove(LIST, "playlist");
  assert.deepEqual(kept.log, ["delete 2", "left the queue"]);
});

// The songs' own Delete (`deleteSongs.ts`) with Android's answers for each file.
const boundary = `data:text/javascript,${encodeURIComponent(`
  import * as Effect from ${JSON.stringify(import.meta.resolve("effect/Effect"))};
  export const state = { outcomes: [], removed: [], queue: [], messages: [], paths: [], strings: null };
  export const currentLocalisation = () => ({ strings: state.strings });
  export const LibraryStore = Effect.succeed({
    removeSongs: (ids) => Effect.sync(() => { state.removed.push(...ids); }),
  });
  export const Queue = Effect.succeed({
    dispatch: (action) => Effect.sync(() => { state.queue.push(...action.trackIds); }),
  });
  export const appRuntime = { runPromise: Effect.runPromise };
  export const WaveAccount = {};
  export const confirmAction = null;
  export const showMessage = async (title, message) => { state.messages.push(title + " " + message); };
  export const currentFavoriteIds = null;
  export const starsLeftLibrary = async () => {};
  export const deleteFilesOrFailed = (paths) => Effect.sync(() => { state.paths.push(...paths); return state.outcomes; });
  export const libraryEdited = () => {};
`)}`;

test("a refused permission changes nothing; a delete that fails halfway loses only the files that went", async (t) => {
  const { state } = (await import(boundary)) as {
    state: {
      outcomes: string[];
      removed: number[];
      queue: string[];
      messages: string[];
      paths: string[];
      strings: unknown;
    };
  };
  state.strings = catalogueOf("en");
  const url = new URL("./deleteSongs.ts", import.meta.url).href;
  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (context.parentURL === url && (specifier.startsWith("./") || specifier.startsWith("@/")))
        return { url: boundary, shortCircuit: true };
      return nextResolve(specifier, context);
    },
  });
  t.after(() => hooks.deregister());
  const { deleteConfirmedSongs } = (await import(url)) as typeof import("./deleteSongs.ts");
  const songs = [file(1), file(2), file(3)];

  state.outcomes = ["denied", "denied", "denied"];
  const refused = setUp([songs], { deleteSongs: deleteConfirmedSongs, playing: () => "1" });
  await refused.remove(LIST, "playlist");
  assert.deepEqual(state.paths, ["/Music/1.m4a", "/Music/2.m4a", "/Music/3.m4a"]);
  assert.deepEqual([state.removed, state.queue, refused.log], [[], [], []]);
  assert.equal(state.messages.length, 1);

  state.outcomes = ["deleted", "failed", "denied"];
  const halfway = setUp([songs], { deleteSongs: deleteConfirmedSongs, playing: () => "2" });
  await halfway.remove(LIST, "playlist");
  // Song 2, playing, kept its file: it plays on from it.
  assert.deepEqual([state.removed, state.queue, halfway.log], [[1], ["1"], []]);
  assert.equal(state.messages.length, 2);
});
