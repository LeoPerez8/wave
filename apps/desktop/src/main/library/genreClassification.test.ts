import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { Database } from "@wave/client";
import { genreClassification } from "@wave/client/db/genreClassifications";
import { playEvents } from "@wave/client/db/schema";
import { songGenres } from "@wave/client/db/stats";
import type { TestDatabase } from "@wave/client/testing";
import { genreRecordingKey, type YtAlbumSong } from "@wave/core";
import * as Layer from "effect/Layer";
import * as ManagedRuntime from "effect/ManagedRuntime";
import { libraryLayer } from "../database.ts";
import { startDesktopGenres, wakeGenrePass } from "./genreClassification.ts";

const song: YtAlbumSong = {
  videoId: "v1",
  title: "Night Drive",
  artists: ["Aurora Lane"],
  album: "Neon Roads",
  durationMs: 200_000,
  artworkUrl: null,
  explicit: false,
  albumId: null,
};

/** Deezer, faked: the song's track on an album with two genres. */
const deezer = (asked: string[]) =>
  (async (input: string | URL | Request) => {
    const url = String(input);
    asked.push(url);
    const body = url.includes("/search")
      ? {
          data: [
            {
              id: 11,
              title: "Night Drive",
              duration: 201,
              artist: { name: "Aurora Lane" },
              album: { id: 3, title: "Neon Roads" },
            },
          ],
        }
      : { id: 3, genres: { data: [{ name: "Pop" }, { name: "Eletrônica" }] } };
    return new Response(JSON.stringify(body), { status: 200 });
  }) as typeof globalThis.fetch;

/** A fake service that tells its listeners when asked. */
const emitter = <A>() => {
  const listeners = new Set<(value: A) => void>();
  return {
    subscribe: (listener: (value: A) => void) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    tell: (value: A) => {
      for (const listener of listeners) listener(value);
    },
  };
};

test("a counted stream with no genre gets a classification with its evidence, not shown in Stats", async () => {
  const folder = mkdtempSync(join(tmpdir(), "wave-genres-"));
  const runtime = ManagedRuntime.make(Layer.fresh(libraryLayer(join(folder, "wave.db"))));
  try {
    const db = (await runtime.runPromise(Database)) as unknown as TestDatabase;
    const asked: string[] = [];
    const pass = startDesktopGenres({
      db,
      enabled: () => true,
      // Someone is using Wave: only the counted stream goes.
      idle: () => false,
      fetch: deezer(asked),
    });
    const playback = emitter<"played" | "starred">();
    const library = emitter<void>();
    const stop = wakeGenrePass(pass, { playback, library });
    db.insert(playEvents)
      .values({
        videoId: "v1",
        streamedSong: song,
        counted: true,
        startedAt: 1,
        listenedMs: 120_000,
        durationMs: 200_000,
        endReason: "completed",
      })
      .run();
    playback.tell("played");
    const key = genreRecordingKey({
      title: song.title,
      credit: "Aurora Lane",
      album: song.album,
      durationMs: 200_000,
    })!;
    for (let turn = 0; turn < 200 && genreClassification(db, key) === null; turn++)
      await new Promise((resolve) => setTimeout(resolve, 5));
    stop();
    await pass.stop();
    const stored = genreClassification(db, key);
    assert.equal(stored?.outcome, "provisional");
    assert.deepEqual(stored?.genres, ["Pop", "Eletrônica"]);
    assert.deepEqual(
      stored?.evidence.map((used) => [used.source, used.scope]),
      [["deezer", "albumEdition"]],
    );
    // Deezer for the album, and Apple for the artist's genre, a hint the album outranks.
    assert.ok(
      asked.every(
        (url) =>
          url.startsWith("https://api.deezer.com/") || url.startsWith("https://itunes.apple.com/"),
      ),
    );
    assert.ok(asked.some((url) => url.startsWith("https://itunes.apple.com/")));
    assert.deepEqual(songGenres(db, ["v1"]), [], "a provisional genre stays out of Stats");
  } finally {
    await runtime.dispose();
    rmSync(folder, { recursive: true, force: true });
  }
});

test("a scan, a download or Fix Song wakes the pass; only a finished play skips idle", () => {
  const wakes: (boolean | undefined)[] = [];
  const playback = emitter<"played" | "starred">();
  const library = emitter<void>();
  const stop = wakeGenrePass({ wake: (played) => wakes.push(played) }, { playback, library });
  playback.tell("starred");
  playback.tell("played");
  library.tell();
  stop();
  library.tell();
  assert.deepEqual(wakes, [undefined, true, undefined]);
});
