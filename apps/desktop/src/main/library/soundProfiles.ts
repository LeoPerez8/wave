import { noteSoundRequest } from "@wave/client/db/soundRequests";
import type { LibraryDatabase } from "@wave/client/db/database";
import { addCandidates } from "@wave/client/db/candidateCatalog";
import {
  keepDjLibraryMoodFeatures,
  librarySoundPage,
  pendingDjLibraryMoodSongs,
} from "@wave/client/db/djLibraryMoodFeatures";
import type { YtAlbumSong } from "@wave/core";
import { setTimeout as wait } from "node:timers/promises";
import { preference, savePreference } from "../preferences.ts";
import { sql } from "drizzle-orm";

const RETRY = "sound.reccobeats.retryAt";

interface Demand {
  ids?: readonly number[];
  songs?: readonly YtAlbumSong[];
  paths?: readonly string[];
  videos?: readonly string[];
}

interface Ports {
  changed?: () => void;
  now?: () => number;
  db: LibraryDatabase;
  enabled: () => boolean;
  fetch: (url: string, init: RequestInit) => Promise<Response>;
}

export const createSoundWorker = ({ db, enabled, fetch, now = Date.now, changed }: Ports) => {
  let stopped = false;
  let controller = new AbortController();
  const active = () => !controller.signal.aborted && enabled();
  let running: Promise<void> | undefined;
  const songs = new Map<string, YtAlbumSong>();
  const paths = new Set<string>();
  const videos = new Set<string>();
  const ids = new Set<number>();
  let next = 0;
  const lookup = async (page: ReturnType<typeof pendingDjLibraryMoodSongs>): Promise<boolean> => {
    let rejected = false;
    let throttled = false;
    const writes = await librarySoundPage(page, {
      enabled: active,
      now,
      pace: async () => {
        await wait(Math.max(0, next - now()));
      },
      request: async (codes) => {
        next = now() + 400;
        noteSoundRequest();
        const response = await fetch(
          "https://api.reccobeats.com/v1/audio-features?ids=" + encodeURIComponent(codes.join(",")),
          { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(18000)]) },
        );
        if (response.status === 429 || response.status === 503) {
          throttled = true;
          if (active()) {
            const retry = response.headers.get("Retry-After") ?? "";
            const until = /^\d+$/.test(retry) ? now() + Number(retry) * 1000 : Date.parse(retry);
            savePreference(
              db,
              RETRY,
              String(Math.max(now() + 400, Number.isFinite(until) ? until : now() + 60000)),
            );
          }
        }
        rejected = response.status === 400;
        if (!response.ok) throw Error("Feature request failed");
        const body = (await response.json()) as { content?: unknown };
        if (!Array.isArray(body.content)) throw Error("Invalid feature response");
        return body.content;
      },
    });
    if (!writes || !active() || throttled) return false;
    if (rejected) {
      const codes = [...new Set(page.map((s) => s.isrc))];
      if (codes.length > 1) {
        const left = new Set(codes.slice(0, Math.floor(codes.length / 2)));
        return (
          (await lookup(page.filter((s) => left.has(s.isrc)))) &&
          (await lookup(page.filter((s) => !left.has(s.isrc))))
        );
      }
    }
    keepDjLibraryMoodFeatures(db, writes);
    changed?.();
    return rejected || !writes.some((write) => write.failed);
  };
  const drain = async () => {
    for (;;) {
      await wait(0);
      if (!active()) return;
      if (ids.size) {
        for (const row of db.all<{ path: string }>(
          sql`SELECT path FROM tracks WHERE path IS NOT NULL AND id IN (SELECT value FROM json_each(${JSON.stringify([...ids])}))`,
        ))
          paths.add(row.path);
        ids.clear();
      }
      if (songs.size) {
        addCandidates(db, { songs: [...songs.values()], seeds: [] }, now());
        songs.clear();
        changed?.();
      }
      if (Number(preference(db, RETRY)) > now()) return;
      const page = pendingDjLibraryMoodSongs(db, 0, now(), undefined, {
        videos: [...videos],
        paths: [...paths],
      });
      if (!page.length || !(await lookup(page))) return;
    }
  };
  const run = (demand: Demand = {}) => {
    for (const id of demand.ids ?? []) ids.add(id);
    for (const song of demand.songs ?? []) {
      songs.set(song.videoId, song);
      videos.add(song.videoId);
    }
    for (const path of demand.paths ?? []) paths.add(path);
    for (const video of demand.videos ?? []) videos.add(video);
    return (running ??= drain().finally(() => {
      running = undefined;
      paths.clear();
      videos.clear();
      songs.clear();
      ids.clear();
      if (!stopped && controller.signal.aborted) controller = new AbortController();
    }));
  };
  return {
    run,
    cancel: () => {
      if (running) controller.abort();
    },
    stop: () => {
      stopped = true;
      controller.abort();
    },
  };
};

// The Electron host owns one worker per open Library. Tests and offline readers never start one implicitly.
const workers = new WeakMap<LibraryDatabase, ReturnType<typeof createSoundWorker>>();
const readers = new WeakMap<LibraryDatabase, () => void>();
export const watchSound = (db: LibraryDatabase, refresh: () => void) => {
  readers.set(db, refresh);
  return () => {
    readers.delete(db);
  };
};
export const cancelSound = (db: LibraryDatabase) => workers.get(db)?.cancel();
export const requestSound = (db: LibraryDatabase, demand: Demand = {}, signal?: AbortSignal) => {
  const worker = workers.get(db);
  if (!worker || signal?.aborted) return;
  signal?.addEventListener("abort", worker.cancel, { once: true });
  void worker
    .run(demand)
    .catch(() => console.warn("[wave] Desktop sound lookup interrupted"))
    .finally(() => signal?.removeEventListener("abort", worker.cancel));
};
export const startDesktopSound = (db: LibraryDatabase, enabled: () => boolean) => {
  const worker = createSoundWorker({ db, enabled, fetch, changed: () => readers.get(db)?.() });
  workers.set(db, worker);
  const wake = () => requestSound(db);
  const timer = setInterval(wake, 600000);
  wake();
  return () => {
    clearInterval(timer);
    workers.delete(db);
    worker.stop();
  };
};
