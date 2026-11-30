/**
 * Home's mix inputs after a play (#1553, #1588): the kept read's time after one Library song's
 * play and after one streamed play, against a read from scratch. The Library is #579's
 * 12,000-song fixture with a tenth of it streamed (a play each) and one playlist of 26,714
 * YT Music entries, as `1553-incremental-mix-inputs.md` measured it.
 *
 * Desktop numbers: Node's SQLite, not the phone's. Run from the repo root:
 *
 *   node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON apps/mobile/bench/keptMixInputs.ts [--quick]
 */
import type { PlayEvent, YtAlbumSong } from "@wave/core";
import * as Effect from "effect/Effect";
import { fileURLToPath } from "node:url";
import { performance } from "node:perf_hooks";

import { recordPlay } from "@wave/client/db/playHistory";
import { createPlaylist } from "@wave/client/db/playlists";
import { createFastAgainFixture } from "@wave/client/testing/fastAgainFixture";

// `--before` times a copy of the reader as it was (a file of its own, for comparing runs).
const before = process.argv.includes("--before");
const { createKeptMixInputs, readMixInputs } = (await import(
  before ? "../src/home/mixInputsBefore.ts" : "../src/home/mixInputs.ts"
)) as typeof import("../src/home/mixInputs.ts");
import { runTestSync } from "../src/lib/steppedTesting.ts";
import { loadLibraryStore } from "./fastAgain/store.ts";
import { median, printMeta } from "./measure.ts";

const quick = process.argv.includes("--quick");
const RUNS = quick ? 5 : 15;
const SIZE = 12000;
const PLAYLIST = 26_714;
const root = fileURLToPath(new URL("../../../", import.meta.url));

const online = (i: number): YtAlbumSong => ({
  videoId: `yt-${String(i).padStart(8, "0")}`,
  title: `Streamed ${i}`,
  artists: [`Online Artist ${i % 30}`],
  album: `Online Album ${i % 50}`,
  albumId: null,
  durationMs: 200_000,
  artworkUrl: null,
  explicit: false,
});
const play = (trackId: string, startedAt: number): PlayEvent => ({
  trackId,
  context: null,
  startedAt,
  listenedMs: 180_000,
  durationMs: 200_000,
  endReason: "completed",
  counted: true,
  source: "phone",
});

const fixture = await createFastAgainFixture(SIZE);
try {
  const streamed = Array.from({ length: SIZE / 10 }, (_, i) => online(i));
  streamed.forEach((song, i) =>
    recordPlay(fixture.db, play(`yt:${song.videoId}`, fixture.now - 1000 * (i + 1)), false, song),
  );
  createPlaylist(
    fixture.db,
    "Streamed playlist",
    Array.from({ length: PLAYLIST }, (_, i) => ({
      source: "stream" as const,
      song: online(100_000 + i),
    })),
    fixture.now,
  );
  const store = await loadLibraryStore(root, fixture.db);
  const now = fixture.now;
  const timed = (run: () => unknown) => {
    const before = performance.now();
    run();
    return performance.now() - before;
  };
  const scratch = Array.from({ length: quick ? 2 : 5 }, () =>
    timed(() => runTestSync(readMixInputs(store, Effect.void, now))),
  );
  const kept = createKeptMixInputs();
  runTestSync(kept.read(store, Effect.void, now));
  const library: number[] = [];
  const stream: number[] = [];
  for (let i = 0; i < RUNS; i++) {
    const id = fixture.songIds[i * 7]!;
    recordPlay(fixture.db, play(String(id), now - 10 - i));
    kept.change({ kind: "plays", ids: [id], burst: true });
    library.push(timed(() => runTestSync(kept.read(store, Effect.void, now))));
    const song = online(i % 3 === 0 ? 50_000 + i : i);
    recordPlay(fixture.db, play(`yt:${song.videoId}`, now - 5 - i), false, song);
    // As the player says it: from #1588 on a streamed play says it is one, before it named none.
    kept.change(
      before ? { kind: "plays", burst: true } : { kind: "plays", streamedOnly: true, burst: true },
    );
    stream.push(timed(() => runTestSync(kept.read(store, Effect.void, now))));
  }
  printMeta({ runs: RUNS, songs: SIZE, streamed: streamed.length, playlistEntries: PLAYLIST });
  const line = (name: string, samples: number[]) =>
    console.log(
      JSON.stringify({
        kind: "result",
        name,
        medianMs: median(samples),
        minMs: Number(Math.min(...samples).toFixed(2)),
      }),
    );
  line("from scratch", scratch);
  line("kept, after a Library song's play", library);
  line("kept, after a streamed play", stream);
} finally {
  fixture.close();
}
