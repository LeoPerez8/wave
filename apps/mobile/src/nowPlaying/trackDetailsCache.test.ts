import assert from "node:assert/strict";
import { test } from "node:test";
import type { TrackDetails } from "@wave/client";
import type { LibraryChange } from "@wave/core";

import { createTrackDetailsCache } from "./trackDetailsCache.ts";

// Playing Library tracks' details (album/artist links and artwork palette) stay warm outside
// React while Now Playing is closed, so opening right after a song change gets details and
// palette in its first commit (#1547).

const makeDetails = (id: number): TrackDetails => ({
  id,
  artistId: id * 10,
  artistIds: [id * 10],
  artist: `Artist ${id}`,
  albumId: id * 100,
  album: `Album ${id}`,
  palette: { dominant: "#112233", vibrant: "#445566" },
  path: `/music/${id}.flac`,
});

const flush = async (): Promise<void> => {
  await Promise.resolve();
  await Promise.resolve();
};

const setup = (options: { active?: boolean; limit?: number } = {}) => {
  let trackId: string | null = null;
  let active = options.active ?? true;
  const queueListeners = new Set<() => void>();
  const activeListeners = new Set<() => void>();
  const libraryListeners = new Set<(change: LibraryChange) => void>();
  const reads: number[] = [];
  const pending = new Map<
    number,
    { resolve: (value: TrackDetails | null) => void; reject: (error: unknown) => void }
  >();
  let autoResolve = true;
  let failNext = false;

  const cache = createTrackDetailsCache({
    currentTrackId: () => trackId,
    subscribeQueue: (listener) => {
      queueListeners.add(listener);
      return () => void queueListeners.delete(listener);
    },
    read: (id) => {
      reads.push(id);
      if (failNext) {
        failNext = false;
        return Promise.reject(new Error("boom"));
      }
      if (autoResolve) return Promise.resolve(makeDetails(id));
      return new Promise<TrackDetails | null>((resolve, reject) => {
        pending.set(id, { resolve, reject });
      });
    },
    onLibraryChange: (listener) => {
      libraryListeners.add(listener);
      return () => void libraryListeners.delete(listener);
    },
    active: {
      get: () => active,
      subscribe: (listener) => {
        activeListeners.add(listener);
        return () => void activeListeners.delete(listener);
      },
    },
    limit: options.limit,
  });

  return {
    cache,
    reads,
    pending,
    setAutoResolve: (on: boolean) => {
      autoResolve = on;
    },
    failNextRead: () => {
      failNext = true;
    },
    setTrack: (next: string | null) => {
      trackId = next;
      for (const listener of queueListeners) listener();
    },
    setActive: (next: boolean) => {
      active = next;
      for (const listener of activeListeners) listener();
    },
    libraryChanged: (change: LibraryChange) => {
      for (const listener of libraryListeners) listener(change);
    },
  };
};

test("pre-warms details and palette on song change so open reads them synchronously", async () => {
  const env = setup();
  const stop = env.cache.start();
  let notifications = 0;
  const unsub = env.cache.subscribe(() => notifications++);
  try {
    env.setTrack("1");
    await flush();
    assert.deepEqual(env.reads, [1]);
    assert.equal(env.cache.get("1")?.palette?.dominant, "#112233");
    assert.equal(env.cache.get("1")?.album, "Album 1");
    assert.equal(notifications, 1);

    // Song changes to track 2: background read warms track 2 before any open.
    env.setTrack("2");
    await flush();
    assert.deepEqual(env.reads, [1, 2]);
    assert.equal(env.cache.get("2")?.palette?.dominant, "#112233");

    // Previous back to track 1 hits the cache with zero extra reads.
    env.setTrack("1");
    await flush();
    assert.deepEqual(env.reads, [1, 2]);
    assert.equal(env.cache.get("1")?.id, 1);
  } finally {
    unsub();
    stop();
  }
});

test("ignores non-library tracks and bounds cache size", async () => {
  const env = setup({ limit: 2 });
  const stop = env.cache.start();
  try {
    env.setTrack("yt:abc123");
    env.setTrack("unsearched:xyz");
    env.setTrack(null);
    await flush();
    assert.deepEqual(env.reads, []);
    assert.equal(env.cache.get("yt:abc123"), null);

    env.setTrack("1");
    await flush();
    env.setTrack("2");
    await flush();
    env.setTrack("3");
    await flush();
    assert.equal(env.cache.get("1"), null, "oldest entry evicted past limit");
    assert.equal(env.cache.get("2")?.id, 2);
    assert.equal(env.cache.get("3")?.id, 3);
  } finally {
    stop();
  }
});

test("skips background reads while inactive and catches up when returning active", async () => {
  const env = setup({ active: false });
  const stop = env.cache.start();
  try {
    env.setTrack("1");
    env.setTrack("2");
    await flush();
    assert.deepEqual(env.reads, [], "no background reads while app is backgrounded");
    assert.equal(env.cache.get("2"), null);

    env.setActive(true);
    await flush();
    assert.deepEqual(env.reads, [2]);
    assert.equal(env.cache.get("2")?.id, 2);
  } finally {
    stop();
  }
});

test("invalidates cached details on tracks/artwork changes and ignores unrelated library changes", async () => {
  const env = setup();
  const stop = env.cache.start();
  try {
    env.setTrack("1");
    await flush();
    assert.deepEqual(env.reads, [1]);

    env.libraryChanged({ kind: "favorites", ids: [1] });
    await flush();
    assert.deepEqual(env.reads, [1], "favorites change leaves TrackDetails cached");

    env.libraryChanged({ kind: "tracks", ids: [2] });
    await flush();
    assert.deepEqual(env.reads, [1], "change to another track leaves track 1 cached");

    env.libraryChanged({ kind: "tracks", ids: [1] });
    await flush();
    assert.deepEqual(env.reads, [1, 1], "tracks change for current track refreshes it");
  } finally {
    stop();
  }
});

test("failed read does not poison cache and in-flight read deduplicates ensure", async () => {
  const env = setup();
  const stop = env.cache.start();
  try {
    env.failNextRead();
    env.setTrack("5");
    await flush();
    assert.deepEqual(env.reads, [5]);
    assert.equal(env.cache.get("5"), null);

    env.setAutoResolve(false);
    env.cache.ensure("5");
    env.cache.ensure("5");
    assert.deepEqual(env.reads, [5, 5], "concurrent ensure deduplicates in-flight read");
    env.pending.get(5)!.resolve(makeDetails(5));
    await flush();
    assert.equal(env.cache.get("5")?.id, 5);
  } finally {
    stop();
  }
});
