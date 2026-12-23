import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";
import type { AlertSpec, LeavingSong, QueueCommand, QueueState } from "@wave/core";
import { catalogueOf, EMPTY_QUEUE, reduceQueue, ytTrackId } from "@wave/core";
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
  videoId: null,
  title: "Song",
  artist: "Artist",
  artists: ["Artist"],
  album: "Album",
  durationMs: 200_000,
  explicit: false,
};

/** A queue the flow's deletes and swaps reach, as the app's reducer changes it. */
const queueOf = (trackIds: string, startIndex: number) => {
  let state = reduceQueue(EMPTY_QUEUE, {
    type: "play",
    trackIds: trackIds.split(" "),
    startIndex,
    context: { kind: "playlist", id: "1" },
    contextItems: trackIds.split(" ").map((trackId, i) => ({ trackId, itemId: 100 + i })),
  }).state;
  return {
    now: (): QueueState => state,
    run: (command: QueueCommand) => void (state = reduceQueue(state, command).state),
    /** The songs in order, the playing one in brackets. */
    show: () =>
      state.entries
        .map(({ trackId }, i) => (i === state.index ? `[${trackId}]` : trackId))
        .join(" "),
  };
};

/** The flow over [songs], answering the question with [answer]; [reads] replaces each read in turn. */
const setUp = (
  reads: readonly (readonly DownloadedFile[] | Error)[],
  patch: Partial<RemoveDownloadsPorts> = {},
  answer = true,
  queue = queueOf("90 91", 0),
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
    queued: () => new Set(queue.now().entries.map(({ trackId }) => trackId)),
    leaving: async (ids) => new Map(ids.map((id) => [id, leaving])),
    deleteSongs: async (songs, { filesGone }) => {
      log.push(`delete ${songs.map(({ id }) => id).join()}`);
      await filesGone(songs);
      queue.run({ type: "removeTracks", trackIds: songs.map(({ id }) => String(id)) });
    },
    streamQueued: async (songs) =>
      queue.run({
        type: "filesStreamed",
        becomes: new Map(songs.map(({ trackId, song }) => [trackId, ytTrackId(song.videoId)])),
      }),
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
  assert.deepEqual(log, ["delete 1,6"]);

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
  assert.deepEqual(log, ["delete 3"]);
});

test("a star still being saved when the question is confirmed keeps its song", async () => {
  let reads = 0;
  const { remove, log } = setUp([[file(1), file(2), file(3)]], {
    // Song 1 is starred by its row, song 2 by its video, after the question opened.
    stars: async () => (reads++ === 0 ? NO_STARS : { ids: new Set([1]), videos: new Set(["v2"]) }),
  });
  await remove(LIST, "playlist");
  assert.deepEqual(log, ["delete 3"]);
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

test("with YT Music on the queue goes on as it was, every song whose file went as its stream", async () => {
  for (const online of [true, false]) {
    const queue = queueOf("1 2 9 3 1", 2);
    queue.run({ type: "playNext", trackIds: ["2"] });
    const before = queue.now();
    const { remove } = setUp(
      [[file(1), file(2), file(3, { starred: true })]],
      { online: () => online },
      true,
      queue,
    );
    await remove(LIST, "playlist");
    assert.equal(queue.show(), "yt:v1 yt:v2 [9] yt:v2 3 yt:v1");
    const places = ({ entries }: QueueState) =>
      entries.map(({ key, contextIndex, itemId }) => ({ key, contextIndex, itemId }));
    assert.deepEqual(places(queue.now()), places(before));
  }
});

test("the playing song goes on streamed too, by the video its song is known by", async () => {
  // `leaving` has no video: its track names none, only its song does (the file's `videoId`).
  const queue = queueOf("1 2 3", 0);
  const { remove } = setUp([[file(1), file(2)]], {}, true, queue);
  await remove(LIST, "playlist");
  assert.equal(queue.show(), "[yt:v1] yt:v2 3");
});

test("a song that starts playing while the files go streams on as the others do", async () => {
  const queue = queueOf("1 2 3", 0);
  const songs = [file(1), file(2)];
  const { remove } = setUp(
    [songs],
    {
      deleteSongs: async (gone, { filesGone }) => {
        queue.run({ type: "next" });
        await filesGone(gone);
        queue.run({ type: "removeTracks", trackIds: ["1", "2"] });
      },
    },
    true,
    queue,
  );
  await remove(LIST, "playlist");
  assert.equal(queue.show(), "yt:v1 [yt:v2] 3");
});

test("with YT Music off the removed songs leave the queue, the playing one moving on", async () => {
  const queue = queueOf("1 2 3", 0);
  const { remove } = setUp([[file(1), file(2)]], { ytMusicOn: () => false }, true, queue);
  await remove(LIST, "playlist");
  assert.equal(queue.show(), "[3]");
});

test("songs that aren't in the queue are neither read nor swapped", async () => {
  const { remove, log } = setUp([[file(1)]], {
    leaving: async () => assert.fail("read"),
    streamQueued: async () => assert.fail("swapped"),
  });
  await remove(LIST, "playlist");
  assert.deepEqual(log, ["delete 1"]);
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
  const queue = queueOf("1 2 3", 0);
  const untouched = queue.now();
  const refused = setUp([songs], { deleteSongs: deleteConfirmedSongs }, true, queue);
  await refused.remove(LIST, "playlist");
  assert.deepEqual(state.paths, ["/Music/1.m4a", "/Music/2.m4a", "/Music/3.m4a"]);
  assert.deepEqual([state.removed, state.queue, refused.log], [[], [], []]);
  assert.equal(queue.now(), untouched);
  assert.equal(state.messages.length, 1);

  state.outcomes = ["deleted", "failed", "denied"];
  const halfway = setUp([songs], { deleteSongs: deleteConfirmedSongs }, true, queue);
  await halfway.remove(LIST, "playlist");
  // Songs 2 and 3 kept their files: only song 1 streams.
  assert.equal(queue.show(), "[yt:v1] 2 3");
  assert.deepEqual([state.removed, state.queue, halfway.log], [[1], ["1"], []]);
  assert.equal(state.messages.length, 2);
});
