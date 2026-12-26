import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { stripTypeScriptTypes } from "node:module";
import { followReleaseEligibility } from "./releaseEligibility.ts";
import { releaseAnswerStore } from "./releaseAnswerStore.ts";
import * as core from "../../../../packages/core/src/index.ts";

const harness = () => {
  const listeners: Record<string, (...args: unknown[]) => void> = {};
  const timers = new Map<number, () => void>();
  let reads = 0;
  let failRead = false;
  let failSave = false;
  let eligible = true;
  let status: unknown = null;
  let interrupt: (() => void) | undefined;
  let stopped = false;
  const answers: Record<string, core.ReleaseAnswer> = {};
  const playlists = [{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }];
  // Each playlist's sort, by sync id (here its id); Custom when absent.
  const sorts: Record<string, string> = { "1": "releaseDate" };
  const songs = [{ id: 1, title: "Song", artist: "Artist", year: null, original: null }];
  const streamedSongs = [{ title: "Streamed", artist: "Artist", year: null, original: null }];
  const playlistOpens: number[] = [];
  const writeTurns: number[] = [];
  const savedDates: { id: number; date: string }[] = [];
  const patches: number[][] = [];
  const published: core.LibraryChange[] = [];
  const revisions = new Map(playlists.map(({ id }) => [id, 1]));
  let duePage = 500;
  const unkeyed: { video: string; entry: number; song: core.ReleaseKeySong | null }[] = [];
  const keyed: unknown[] = [];
  const typedAsked: core.TypedReleaseHolds[] = [];
  const stored = new Map<string, unknown>();
  let fullReads = 0;
  const store = {
    songsWithIds: (ids: readonly number[]) => {
      patches.push([...ids]);
      if (failRead) throw Error("read");
      return songs.filter((song) => ids.includes(song.id));
    },
    saveReleaseDate: (id: number, date: string) => {
      if (failSave) throw Error("save release date");
      writeTurns.push(turns);
      savedDates.push({ id, date });
      return null;
    },
    get listPlaylists() {
      return playlists;
    },
    get listSongs() {
      fullReads++;
      reads++;
      if (failRead) throw Error("read");
      return songs;
    },
    // The client's tests hold SQL to these rules; here every song comes, `duePage` at a time.
    unkeyedReleaseVideos: (after: string) => (after === "" ? unkeyed : []),
    keepReleaseVideos: (rows: readonly unknown[]) => {
      keyed.push(...rows);
    },
    dueStreamedSongs: ({
      now,
      after,
      typed,
    }: {
      now: number;
      after: string;
      typed: core.TypedReleaseHolds;
    }) => {
      typedAsked.push(typed);
      reads++;
      if (failRead) throw Error("read");
      const answerOf = (song: core.ReleaseKeySong) => answers[core.releaseAnswerKey(song)] ?? null;
      const from = after === "" ? 0 : Number(after) + 1;
      const page = streamedSongs
        .map((song, at) => ({ song, at }))
        .filter(({ song, at }) => at >= from && core.releaseDue(song, null, answerOf(song), now))
        .slice(0, duePage);
      const waits = streamedSongs.flatMap((song) => {
        const at = answerOf(song)?.retryAt;
        return at == null || at <= now ? [] : [at];
      });
      return {
        songs: page.map(({ song }) => song),
        after: page.length < duePage ? null : String(page.at(-1)!.at),
        nextAt: waits.length === 0 ? null : Math.min(...waits),
      };
    },
    streamedReleaseKeys: () => ({ settled: 0, total: 0 }),
    get playlistRevisions() {
      return revisions;
    },
    playlistsWithTracks: (ids: readonly number[]) => (ids.includes(1) ? [4] : []),
    getPlaylist: (id: number) => {
      reads++;
      playlistOpens.push(id);
      return {
        items:
          id === 1
            ? []
            : id === 4
              ? songs.map((song) => ({ source: "library", track: song, song }))
              : [{ source: "stream", song: songs[0] }],
      };
    },
  };
  const subscribe = (name: string) => (fn: (...args: unknown[]) => void) => {
    listeners[name] = fn;
    return () => {};
  };
  let turns = 0;
  const deps = {
    startupTurn: async () => {
      turns++;
    },
    sliceOf:
      () =>
      <A>(steps: Iterator<void, A>) =>
        core.runStepSlice(steps, { now: () => 0, maxSteps: 4, sliceMs: 6 }),
    ...core,
    persistedSetting: ({ key }: { key: string }) => ({
      get: () => (key.endsWith("notice") ? true : (stored.get(key) ?? null)),
      set: (value: unknown) => {
        if (!/notice|rogress$/.test(key)) stored.set(key, value);
        if (key.endsWith("backgroundProgress")) status = value;
      },
    }),
    onMobileData: () => false,
    ytMusicEnabled: () => eligible,
    ytMobileData: { get: () => true, subscribe: subscribe("preference") },
    subscribeConnectivity: subscribe("connectivity"),
    subscribeYtMusicEnabled: subscribe("yt"),
    onPlaylistSongSortChanged: subscribe("sort"),
    onPlaylistsEdited: subscribe("edit"),
    onLibraryChange: subscribe("library"),
    publishLibraryChange: (change: core.LibraryChange) => {
      published.push(change);
    },
    onTypedReleaseDatesChanged: subscribe("typed"),
    followReleaseEligibility,
    playlistSongSetting: (id: string) => ({
      get: () => ({ key: sorts[id] ?? "custom" }),
    }),
    LibraryStore: { use: (fn: (value: typeof store) => unknown) => fn(store) },
    appRuntime: { runPromise: async (value: unknown) => value },
    releaseAnswers: {
      warm: async (_keys: readonly string[], _active: () => boolean) => true,
      get: () => answers,
      read: (key: string) => answers[key],
      put: (key: string, value: core.ReleaseAnswer) => {
        answers[key] = value;
      },
    },
    libraryReleaseSong: (song: unknown) => song,
    streamedReleaseSong: (song: unknown) => song,
    typedReleaseDates: { get: (): Record<string, string> => ({}) },
    entryReleaseSong: (entry: { song: unknown }) => entry.song,
    heldReleaseDate: (_song: unknown): string | null => null,
    releaseLookupClient: () => ({}),
    lookUpReleaseDates: async ({
      songs,
      going,
      progress,
    }: Parameters<typeof core.lookUpReleaseDates>[0]) => {
      progress({ done: 0, total: songs.length, offline: false });
      interrupt?.();
      stopped ||= !going();
      for (const song of songs)
        answers[song.key] = { date: null, source: "unknown", retryAt: null };
      return "done";
    },
    setTimeout: (fn: () => void, ms: number) => {
      timers.set(ms, fn);
      return ms;
    },
    clearTimeout: (id: number) => timers.delete(id),
  };
  const source = readFileSync(new URL("./releaseDates.ts", import.meta.url), "utf8")
    .replace(/import[\s\S]*?from "[^"]+";/g, "")
    .replace(/export /g, "");
  const code = stripTypeScriptTypes(source);
  const start = () =>
    new Function(...Object.keys(deps), `${code}\nreturn startReleaseDates;`)(
      ...Object.values(deps),
    )();
  const settle = async () => {
    for (let i = 0; i < 80; i++) await Promise.resolve();
  };
  return {
    revisions,
    unkeyed,
    keyed,
    typedAsked,
    stored,
    set duePage(size: number) {
      duePage = size;
    },
    patches,
    get fullReads() {
      return fullReads;
    },
    start,
    settle,
    get turns() {
      return turns;
    },
    sorts,
    answers,
    listeners,
    timers,
    deps,
    songs,
    streamedSongs,
    playlistOpens,
    savedDates,
    published,
    writeTurns,
    get stopped() {
      return stopped;
    },
    get reads() {
      return reads;
    },
    get status() {
      return status;
    },
    set failSave(value: boolean) {
      failSave = value;
    },
    set failRead(value: boolean) {
      failRead = value;
    },
    set interrupt(fn: () => void) {
      interrupt = fn;
    },
    set eligible(value: boolean) {
      eligible = value;
    },
  };
};

test("input conversion and answer checks yield throughout a large background lookup", async () => {
  const h = harness();
  const converted = new Set<number>();
  const checked = new Set<number>();
  for (let id = 2; id <= 65; id++) {
    h.songs.push({ ...h.songs[0]!, id, title: "Song " + id });
    h.streamedSongs.push({ ...h.streamedSongs[0]!, title: "Stream " + id });
  }
  h.deps.libraryReleaseSong = h.deps.streamedReleaseSong = (song) => {
    converted.add(h.turns);
    return song;
  };
  h.deps.heldReleaseDate = () => {
    checked.add(h.turns);
    return null;
  };
  h.start();
  for (let i = 0; i < 10; i++) await h.settle();
  assert.equal(Object.keys(h.answers).length, 130);
  assert.ok(converted.size >= 32);
  assert.ok(checked.size >= 32);
});

test("a cached date is saved once per matching Library file, on separate turns", async () => {
  const h = harness();
  const first = h.songs[0]!;
  h.songs.push({ ...first, id: 2 }, first);
  h.streamedSongs.push(first);
  h.answers[core.releaseAnswerKey(first)] = {
    date: "1998",
    source: "first-release",
    retryAt: null,
  };
  h.start();
  await h.settle();
  assert.deepEqual(h.savedDates, [
    { id: 1, date: "1998" },
    { id: 2, date: "1998" },
  ]);
  assert.equal(new Set(h.writeTurns).size, 2);
});

test("two copies of a song, the first with a date of its own, are looked up once and settle", async () => {
  const h = harness();
  h.songs.push({ ...h.songs[0]!, id: 2 });
  h.streamedSongs.length = 0;
  h.deps.heldReleaseDate = (song) => ((song as { id: number }).id === 1 ? "1984" : null);
  h.deps.lookUpReleaseDates = core.lookUpReleaseDates;
  let searches = 0;
  h.deps.releaseLookupClient = () => ({
    search: async () => {
      searches++;
      return { data: [] };
    },
    titled: async () => ({ recordings: [] }),
  });
  h.start();
  for (let i = 0; i < 5; i++) await h.settle();
  assert.equal(searches, 1);
  assert.equal(h.answers[core.releaseAnswerKey(h.songs[1]!)]?.source, "unknown");
  // Nothing is due before the answer's own retry, days from now.
  assert.ok([...h.timers.keys()].every((ms) => ms > 60_000));
});

test("idle eligibility reads nothing again, and a typed date only asks which songs are due", async () => {
  const h = harness();
  h.start();
  await h.settle();
  const reads = h.reads;
  h.listeners.connectivity!();
  await h.settle();
  h.listeners.connectivity!();
  await h.settle();
  assert.equal(h.reads, reads);
  h.listeners.typed!();
  h.timers.get(2000)?.();
  await h.settle();
  assert.equal(h.reads, reads + 1);
  assert.equal(h.fullReads, 1);
  assert.deepEqual(h.playlistOpens, [1]);
});

test("unsorted playlist edits do not interrupt general lookup", async () => {
  const h = harness();
  h.interrupt = () => h.listeners.library!({ kind: "playlists", ids: [2] });
  h.start();
  await h.settle();
  assert.equal(h.status, null);
  assert.equal(h.stopped, false);
});

test("read exceptions clear progress and schedule retry", async () => {
  const h = harness();
  h.failRead = true;
  h.start();
  await h.settle();
  assert.equal(h.status, null);
  assert.ok([...h.timers.keys()].some((ms) => ms > 2000 && ms <= 60000));
});

test("failed jobs preserve an earlier group's retry deadline", async () => {
  const h = harness();
  h.deps.lookUpReleaseDates = async () => "failed";
  // First sorted group waits ten seconds; the general group's failure retries in a minute.
  let calls = 0;
  h.deps.releaseNextDueSteps = function* () {
    yield;
    return ++calls === 1 ? Date.now() + 10000 : Date.now();
  };
  h.start();
  await h.settle();
  assert.ok([...h.timers.keys()].some((ms) => ms > 0 && ms <= 10000));
});

test("exceptions while keeping an answer clear progress and retry", async () => {
  const h = harness();
  h.failSave = true;
  h.deps.lookUpReleaseDates = async ({
    songs,
    answered,
    progress,
  }: Parameters<typeof core.lookUpReleaseDates>[0]) => {
    progress({ done: 0, total: songs.length, offline: false });
    await answered(songs[0]!, { source: "first-release", date: "2000", retryAt: null });
    return "done";
  };
  h.start();
  await h.settle();
  assert.equal(h.status, null);
  assert.ok([...h.timers.keys()].some((ms) => ms > 2000 && ms <= 60000));
});

test("scan batches reopen only date-sorted playlists containing changed tracks", async () => {
  const h = harness();
  h.sorts["4"] = "releaseDate";
  h.start();
  await h.settle();
  assert.deepEqual(h.playlistOpens, [1, 4]);
  for (const id of [20, 1]) {
    h.listeners.library!({ kind: "tracks", ids: [id], scanned: true, burst: true });
    h.timers.get(5000)?.();
    await h.settle();
  }
  assert.deepEqual(h.playlistOpens, [1, 4, 4]);
  h.listeners.library!({ kind: "tracks", ids: [20] });
  h.timers.get(2000)?.();
  await h.settle();
  // No sorted playlist holds song 20 (`playlistsWithTracks`); a change that names none may touch any.
  assert.deepEqual(h.playlistOpens, [1, 4, 4]);
  h.listeners.library!({ kind: "tracks" });
  h.timers.get(2000)?.();
  await h.settle();
  assert.deepEqual(h.playlistOpens, [1, 4, 4, 1, 4]);
});

test("a scan invalidates cached songs and picks up a newly due track", async () => {
  const h = harness();
  h.start();
  await h.settle();
  h.songs.push({ id: 2, title: "New", artist: "Artist", year: null, original: null });
  const reads = h.reads;
  h.listeners.library!({ kind: "tracks", ids: [2] });
  h.timers.get(2000)?.();
  await h.settle();
  assert.ok(h.reads > reads);
  assert.ok(h.deps.releaseAnswers.get()[core.releaseAnswerKey(h.songs[1]!)]);
});

test("a read exception retries without another external trigger", async () => {
  const h = harness();
  h.failRead = true;
  h.start();
  await h.settle();
  h.failRead = false;
  const retry = [...h.timers.entries()].find(([ms]) => ms > 2000)!;
  retry[1]();
  await h.settle();
  assert.ok(Object.keys(h.deps.releaseAnswers.get()).length > 0);
  assert.equal(h.status, null);
});

test("choosing Release date asks again about songs the general lookup didn't date", async () => {
  const h = harness();
  const asked: string[][] = [];
  h.deps.lookUpReleaseDates = async ({
    songs,
    answered,
  }: Parameters<typeof core.lookUpReleaseDates>[0]) => {
    const now = Date.now();
    const due = songs.filter((song) => core.releaseDue(song, song.held, song.answer, now));
    asked.push(due.map((song) => song.title));
    for (const song of due)
      await answered(song, {
        date: null,
        source: "unknown",
        retryAt: now + 30 * 86_400_000,
        version: core.RELEASE_LOOKUP_VERSION,
      });
    return "done";
  };
  h.start();
  await h.settle();
  // The general lookup found nothing for the Library song and the streamed playlist song.
  assert.deepEqual(asked, [["Song", "Streamed"]]);
  h.sorts["2"] = "releaseDate";
  h.listeners.sort!();
  h.timers.get(2000)?.();
  await h.settle();
  assert.deepEqual(asked, [["Song", "Streamed"], ["Song"]]);
  // Only the choice asks: the next run waits for the retry again.
  h.listeners.typed!();
  h.timers.get(2000)?.();
  await h.settle();
  assert.equal(asked.length, 2);
});

test("a playlist already on Release date at launch waits for its songs' retries", async () => {
  const h = harness();
  h.sorts["2"] = "releaseDate";
  for (const song of [...h.songs, ...h.streamedSongs]) {
    h.answers[core.releaseAnswerKey(song)] = {
      date: null,
      source: "unknown",
      retryAt: Date.now() + 86_400_000,
      version: core.RELEASE_LOOKUP_VERSION,
    };
  }
  let calls = 0;
  h.deps.lookUpReleaseDates = async () => {
    calls++;
    return "done";
  };
  h.start();
  await h.settle();
  assert.equal(calls, 0);
});

test("general background lookup reads streamed playlist songs directly without opening unsorted playlists", async () => {
  const h = harness();
  h.deps.lookUpReleaseDates = async ({
    songs,
    answered,
  }: Parameters<typeof core.lookUpReleaseDates>[0]) => {
    for (const song of songs)
      await answered(song, { source: "first-release", date: "2001-03-14", retryAt: null });
    return "done";
  };
  h.start();
  await h.settle();
  assert.deepEqual(h.playlistOpens, [1]);
  assert.deepEqual(h.savedDates, [{ id: 1, date: "2001-03-14" }]);
  assert.equal(h.answers[core.releaseAnswerKey(h.songs[0]!)]?.date, "2001-03-14");
  assert.equal(h.answers[core.releaseAnswerKey(h.streamedSongs[0]!)]?.date, "2001-03-14");

  h.playlistOpens.length = 0;
  h.listeners.library!({ kind: "tracks", ids: [1] });
  h.listeners.library!({ kind: "playlists", ids: [2] });
  h.timers.get(2000)?.();
  await h.settle();
  assert.equal(h.playlistOpens.includes(2), false);
  assert.equal(h.playlistOpens.includes(3), false);
});

test("download bursts debounce without reading playlists mid-burst or interrupting general lookup", async () => {
  const h = harness();
  h.interrupt = () => {
    h.listeners.library!({ kind: "tracks", ids: [2], burst: true });
    h.listeners.library!({ kind: "playlists", burst: true });
  };
  h.start();
  await h.settle();
  assert.equal(h.stopped, false, "download bursts must not interrupt general lookup");

  const readsBefore = h.reads;
  h.playlistOpens.length = 0;
  for (let i = 0; i < 10; i++) {
    h.listeners.library!({ kind: "tracks", ids: [i + 10], burst: true });
    h.listeners.library!({ kind: "playlists", burst: true });
  }
  await h.settle();
  assert.equal(h.reads, readsBefore, "no DB reads happen synchronously during a download burst");
  assert.equal(h.playlistOpens.length, 0);
  const burstTimer = [...h.timers.entries()].find(([ms]) => ms >= 5000);
  assert.ok(burstTimer, "download burst schedules a debounced follow-up");
  burstTimer[1]();
  await h.settle();
  assert.ok(h.reads > readsBefore, "debounced follow-up reads once after burst settles");
  assert.equal(h.playlistOpens.includes(2), false);
  assert.equal(h.playlistOpens.includes(3), false);
});

test("editing a Release-date sorted playlist interrupts general lookup without reading eagerly on the event", async () => {
  const h = harness();
  let readsAtEvent = 0;
  let readsRightAfter = 0;
  h.interrupt = () => {
    readsAtEvent = h.reads;
    h.listeners.library!({ kind: "playlists", ids: [1] });
    readsRightAfter = h.reads;
  };
  h.start();
  await h.settle();
  assert.equal(readsRightAfter, readsAtEvent);
  assert.equal(h.stopped, true);
});

test("a scan coalesces changed ids and drops deleted files without rereading the Library", async () => {
  const h = harness();
  h.songs.push({ ...h.songs[0]!, id: 2, title: "Gone" });
  const titles: string[] = [];
  h.deps.lookUpReleaseDates = async ({ songs }) => {
    for (const song of songs) titles.push(song.title);
    return "done";
  };
  h.start();
  await h.settle();
  const reads = h.reads;
  titles.length = 0;
  h.songs.pop();
  h.songs[0]!.title = "Changed";
  h.listeners.library!({ kind: "tracks", scanned: true, ids: [1] });
  h.listeners.library!({ kind: "tracks", scanned: true, ids: [1, 2] });
  h.timers.get(2000)?.();
  await h.settle();
  assert.deepEqual(h.patches, [[1, 2]]);
  assert.equal(h.fullReads, 1);
  // This lookup answers nothing, so its streamed song is still due and read again.
  assert.equal(h.reads, reads + 1);
  assert.deepEqual(titles, ["Changed", "Streamed"]);
});

test("losing eligibility during warm-up stops before synchronous reads or file saves", async () => {
  const h = harness();
  h.sorts["1"] = "custom";
  let warmed = 0;
  let reads = 0;
  h.deps.releaseAnswers.warm = async (keys, active) => {
    // The due songs are read once the stored answers are there.
    if (keys.length === 0) return true;
    warmed += keys.length;
    h.eligible = false;
    assert.equal(active(), false);
    return false;
  };
  h.deps.releaseAnswers.read = () => {
    reads++;
    return { source: "first-release", date: "1999", retryAt: null };
  };
  h.start();
  await h.settle();
  assert.equal(warmed, 2);
  assert.equal(reads, 0);
  assert.deepEqual(h.savedDates, []);
});

test("a streamed answer never replaces a file's held date", async () => {
  const h = harness();
  const file = h.songs[0]!;
  h.streamedSongs.push({ ...file });
  h.deps.heldReleaseDate = (song) => (song === file ? "2001" : null);
  h.answers[core.releaseAnswerKey(file)] = { source: "first-release", date: "1998", retryAt: null };
  h.start();
  await h.settle();
  assert.deepEqual(h.savedDates, []);
});

test("a late answer only dates copies unchanged since the lookup began", async () => {
  const h = harness();
  h.songs.push({ ...h.songs[0]!, id: 2 });
  h.deps.lookUpReleaseDates = async ({ songs, answered }) => {
    h.songs[0] = { ...h.songs[0]!, title: "Replacement" };
    h.listeners.library!({ kind: "tracks", scanned: true, ids: [1] });
    await answered(songs[0]!, { source: "first-release", date: "1998", retryAt: null });
    return "done";
  };
  h.start();
  await h.settle();
  assert.deepEqual(h.savedDates, [{ id: 2, date: "1998" }]);
});

test("an unknown change during a patch discards it and rebuilds on retry", async () => {
  const h = harness();
  h.deps.libraryReleaseSong = (song) => {
    if (song === h.songs[0] && h.songs[0]!.title === "Transient") {
      h.songs[0] = { ...h.songs[0]!, title: "Current" };
      h.listeners.library!({ kind: "tracks" });
    }
    return song;
  };
  h.start();
  await h.settle();
  h.songs[0] = { ...h.songs[0]!, title: "Transient" };
  h.listeners.library!({ kind: "tracks", scanned: true, ids: [1] });
  h.timers.get(2000)?.();
  await h.settle();
  assert.deepEqual(h.patches, [[1]]);
  assert.equal(
    h.answers[core.releaseAnswerKey({ title: "Transient", artist: "Artist" })],
    undefined,
  );
  h.timers.get(2000)?.();
  await h.settle();
  assert.equal(h.fullReads, 2);
  assert.ok(h.answers[core.releaseAnswerKey(h.songs[0]!)]);
});

test("a run over 5,000 answered songs asks no service and sleeps until the earliest retry", async () => {
  const h = harness();
  const count = 5_000;
  const day = 86_400_000;
  const start = Date.now();
  h.songs.length = 0;
  h.streamedSongs.length = 0;
  const stored = new Map<string, core.ReleaseAnswer>();
  for (let id = 1; id <= count; id++) {
    const song = { id, title: `Song ${id}`, artist: "Artist", year: null, original: null };
    h.songs.push(song);
    stored.set(core.releaseAnswerKey(song), {
      date: null,
      source: "unknown",
      retryAt: start + (id === 1 ? 2 : 20) * day,
      version: core.RELEASE_LOOKUP_VERSION,
    });
  }
  let saves = 0;
  const store = releaseAnswerStore({
    readLegacyAsync: async () => [],
    removeLegacyAsync: async () => {},
  });
  await store.attach({
    read: async (keys) => keys.map((key) => ({ key, answer: stored.get(key)! })),
    readNow: () => undefined,
    migrationComplete: () => true,
    markMigrationComplete: () => {},
    save: () => saves++,
    remove: () => {},
    import: () => {},
  });
  h.deps.releaseAnswers = store;
  h.deps.sliceOf =
    () =>
    <A>(steps: Iterator<void, A>) =>
      core.runStepSlice(steps, { now: () => 0, maxSteps: 1_000, sliceMs: 6 });
  let asked = 0;
  h.deps.lookUpReleaseDates = async ({ songs }) => {
    asked += songs.filter((song) =>
      core.releaseDue(song, song.held, song.answer, Date.now()),
    ).length;
    return "done";
  };
  h.start();
  for (let i = 0; i < 5; i++) await h.settle();
  assert.equal(asked, 0);
  assert.equal(saves, 0);
  const waits = [...h.timers.keys()];
  assert.equal(waits.length, 1);
  assert.ok(waits[0]! > day && waits[0]! <= 2 * day);
});

test("songs aren't asked about while their stored answers can't be read", async () => {
  const h = harness();
  h.deps.releaseAnswers.warm = async () => false;
  let runs = 0;
  h.deps.lookUpReleaseDates = async () => {
    runs++;
    return "done";
  };
  h.start();
  await h.settle();
  assert.equal(runs, 0);
  assert.ok([...h.timers.keys()].some((ms) => ms > 2000 && ms <= 60_000));
});

const DAY = 86_400_000;
/** Answers every song asked about as unknown, due again in 30 days. */
const answersUnknown =
  (asked: string[]) =>
  async ({ songs, answered }: Parameters<typeof core.lookUpReleaseDates>[0]) => {
    const now = Date.now();
    for (const song of songs) {
      if (!core.releaseDue(song, song.held, song.answer, now)) continue;
      asked.push(song.title);
      await answered(song, {
        date: null,
        source: "unknown",
        retryAt: now + 30 * DAY,
        version: core.RELEASE_LOOKUP_VERSION,
      });
    }
    return "done" as const;
  };

test("streamed songs due come a page at a time until each was asked about once", async () => {
  const h = harness();
  h.duePage = 2;
  for (let id = 2; id <= 5; id++)
    h.streamedSongs.push({ ...h.streamedSongs[0]!, title: `Streamed ${id}` });
  const asked: string[] = [];
  h.deps.lookUpReleaseDates = answersUnknown(asked);
  h.start();
  for (let i = 0; i < 5; i++) await h.settle();
  assert.deepEqual(asked.toSorted(), [
    "Song",
    "Streamed",
    "Streamed 2",
    "Streamed 3",
    "Streamed 4",
    "Streamed 5",
  ]);
});

test("a sorted playlist with nothing due isn't opened again at the next launch until it changes", async () => {
  const first = harness();
  first.sorts["2"] = "releaseDate";
  first.deps.lookUpReleaseDates = answersUnknown([]);
  first.start();
  await first.settle();
  assert.deepEqual(first.playlistOpens, [1, 2]);

  /** A launch after [first], with what it kept. */
  const launch = async (change: (h: ReturnType<typeof harness>) => void) => {
    const h = harness();
    h.sorts["2"] = "releaseDate";
    Object.assign(h.answers, first.answers);
    for (const [key, value] of first.stored) h.stored.set(key, value);
    h.deps.lookUpReleaseDates = answersUnknown([]);
    change(h);
    h.start();
    await h.settle();
    return h;
  };
  const same = await launch(() => {});
  assert.deepEqual(same.playlistOpens, []);
  // It still wakes for the playlists' own retries.
  assert.ok([...same.timers.keys()].some((ms) => ms > 1_000_000));
  assert.deepEqual((await launch((h) => h.revisions.set(2, 2))).playlistOpens, [2]);

  // Within a session: an edit reopens the playlist edited, a file's change those that hold it.
  same.revisions.set(1, 2);
  same.listeners.library!({ kind: "playlists", ids: [1] });
  same.timers.get(2000)?.();
  await same.settle();
  assert.deepEqual(same.playlistOpens, [1]);
  // Choosing the sort asks again, whatever was settled.
  same.sorts["2"] = "custom";
  same.listeners.sort!();
  same.sorts["2"] = "releaseDate";
  same.listeners.sort!();
  same.timers.get(2000)?.();
  await same.settle();
  assert.deepEqual(same.playlistOpens, [1, 2]);
});

test("a typed date cleared while its playlist is looked up leaves the song due", async () => {
  const h = harness();
  h.eligible = false;
  h.sorts["4"] = "releaseDate";
  h.songs.push({ ...h.songs[0]!, id: 2, title: "Typed" });
  let typed = true;
  h.deps.heldReleaseDate = (song) =>
    typed && (song as { title: string }).title === "Typed" ? "1984" : null;
  h.deps.lookUpReleaseDates = core.lookUpReleaseDates;
  const searched: string[] = [];
  h.deps.releaseLookupClient = () => ({
    search: async (title: string) => {
      searched.push(title);
      if (typed) {
        typed = false;
        h.listeners.typed!();
      }
      return { data: [] };
    },
    titled: async () => ({ recordings: [] }),
  });
  h.start();
  for (let i = 0; i < 5; i++) await h.settle();
  assert.deepEqual(searched, ["Song"]);
  // Killed or not, the next run asks about it.
  h.timers.get(2000)?.();
  for (let i = 0; i < 5; i++) await h.settle();
  assert.deepEqual(searched, ["Song", "Typed"]);
});

test("a song changed just before Wave is killed has its settled playlists read at the next launch", async () => {
  const h = harness();
  h.sorts["4"] = "releaseDate";
  const launch = async () => {
    h.start();
    for (let i = 0; i < 3; i++) await h.settle();
  };
  await launch();
  assert.deepEqual(h.playlistOpens, [1, 4]);
  await launch();
  assert.deepEqual(h.playlistOpens, [1, 4], "nothing changed");
  h.songs[0]!.title = "Retagged";
  h.listeners.library!({ kind: "tracks", ids: [1] });
  await launch();
  assert.deepEqual(h.playlistOpens, [1, 4, 1, 4]);
  assert.ok(h.answers[core.releaseAnswerKey(h.songs[0]!)]);
  await launch();
  assert.deepEqual(h.playlistOpens, [1, 4, 1, 4], "the change was seen");
});

test("streamed songs no lookup asks about are left to SQLite: the unnamed have no key, the typed are told", async () => {
  const h = harness();
  const song = { title: "Song", artist: "Artist", album: "Album" };
  h.unkeyed.push(
    { video: "a", entry: 1, song },
    { video: "b", entry: 2, song: { ...song, title: " " } },
    { video: "c", entry: 3, song: { ...song, artist: "" } },
    { video: "d", entry: 4, song: null },
  );
  const typed = { [core.typedReleaseKey(song)]: "1984" };
  h.deps.typedReleaseDates = { get: () => typed };
  h.start();
  await h.settle();
  const none = { key: null, typedKey: null };
  assert.deepEqual(h.keyed, [
    {
      video: "a",
      entry: 1,
      key: core.releaseAnswerKey(song),
      typedKey: core.typedReleaseKey(song),
    },
    { video: "b", entry: 2, ...none },
    { video: "c", entry: 3, ...none },
    { video: "d", entry: 4, ...none },
  ]);
  assert.deepEqual(h.typedAsked[0], core.typedReleaseHolds(typed));
});

test("a found first release and a typed date are told to what reads release dates", async () => {
  const h = harness();
  const found: core.ReleaseAnswer[] = [
    { date: null, source: "unknown", retryAt: null },
    { date: "2011", source: "album", retryAt: null },
    { date: "1991-09-24", source: "first-release", retryAt: null },
  ];
  let asked = false;
  h.deps.lookUpReleaseDates = async ({ songs, answered }) => {
    if (!asked && songs.length > 0) {
      asked = true;
      for (const answer of found) await answered(songs[0]!, answer);
    }
    return "done";
  };
  h.start();
  await h.settle();
  assert.ok(asked);
  assert.deepEqual(h.published, [{ kind: "releaseDates", burst: true }]);

  h.listeners.typed!(new Set(["song"]));
  assert.deepEqual(h.published.slice(1), [{ kind: "releaseDates" }]);
});
