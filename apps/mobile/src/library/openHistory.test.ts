/**
 * Listening History while it's open (#2673): plays removed here, or on another phone and pulled
 * from the Wave account, leave its loaded rows, and Undo puts them back in their places. The
 * hook, the removal, the sync's listener and the store over a real database run as written; the
 * phone around them is stubbed.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import * as Effect from "effect/Effect";
import { createElement, useEffect } from "react";
import { act, create } from "react-test-renderer";
import { catalogueOf, type PlayEvent } from "@wave/core";
import { sql } from "drizzle-orm";
import { creditSplits } from "@wave/client/db/credits";
import { endPlay, recordPlay } from "@wave/client/db/playHistory";
import { removePlays, restorePlays } from "@wave/client/db/playRemovals";
import { addTrack, openTestDatabase, type TestDatabase } from "@wave/client/testing";
import { syncCycle, type SyncedChanges } from "@wave/client/sync/syncCycle";
import {
  testSyncService,
  type TestSyncService,
} from "../../../../packages/client/src/sync/testSyncService.ts";

import { loadLibraryStore } from "../../bench/fastAgain/store.ts";
import { loadWithStubs, stubImports } from "../perf/renderHarness.ts";
import { publishLibraryChange } from "./libraryChanges.ts";
import type { LibraryStore } from "./LibraryStore.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const ROOT = fileURLToPath(new URL("../../../../", import.meta.url));

interface Phone {
  store?: LibraryStore["Service"];
  pulled?: (changes: SyncedChanges) => void;
  readonly toasts: { readonly text: string; readonly undo: () => void }[];
  readonly lines: string[];
}
const around: Phone = { toasts: [], lines: [] };
const activity = new Set<(state: string) => void>();
const appState = {
  currentState: "active",
  addEventListener: (_event: string, listener: (state: string) => void) => {
    activity.add(listener);
    return { remove: () => activity.delete(listener) };
  },
  change(state: string) {
    this.currentState = state;
    for (const listener of activity) listener(state);
  },
};
const navigation = { isFocused: () => true, addListener: () => () => {} };
Object.assign(globalThis, {
  openHistoryTest: { around, appState, navigation, strings: catalogueOf("en") },
});

const store = { LibraryStore: "{ use: (run) => run(globalThis.openHistoryTest.around.store) }" };
const runtime = { appRuntime: "{ runPromise: Effect.runPromise }" };
const modules = [
  import.meta.resolve("./useListeningHistory.ts"),
  import.meta.resolve("./removedPlays.ts"),
  import.meta.resolve("../sync/startSync.ts"),
] as const;
const [historyModule, { removePlaysWithUndo }, { startSync }] = await loadWithStubs<
  [
    typeof import("./useListeningHistory.ts"),
    typeof import("./removedPlays.ts"),
    typeof import("../sync/startSync.ts"),
  ]
>(
  modules,
  stubImports(
    [
      ...modules,
      import.meta.resolve("../playback/PlayHistory.ts"),
      import.meta.resolve("../lib/screenSight.ts"),
    ],
    /^(react$|effect\/|@wave\/|\.\/libraryChanges$|@\/library\/libraryChanges$|@\/playback\/(PlayHistory|rereadPlays)$|@\/lib\/screenSight$|\.\/(screenKey|sight|storeSelector)$)/,
    {
      "expo-router": { useNavigation: "() => globalThis.openHistoryTest.navigation" },
      "react-native": { AppState: "globalThis.openHistoryTest.appState" },
      "./LibraryStore": store,
      "@/library/LibraryStore": store,
      "./runtime": runtime,
      "@/library/runtime": runtime,
      "@/localisation/localisation": {
        currentLocalisation: "() => ({ strings: globalThis.openHistoryTest.strings })",
      },
      "@/log/appLog": {
        appLog: "(...line) => void globalThis.openHistoryTest.around.lines.push(line.join(' '))",
      },
      "@/overlay/undoToast": {
        offerUndo:
          "async (text, undo) => void globalThis.openHistoryTest.around.toasts.push({ text, undo })",
      },
      "@/native/waveAccount": {
        WaveAccount: "{ addListener() {}, session: async () => ({ status: 'signedIn' }) }",
      },
      "./WaveSync": {
        WaveSync: `{ use: (run) => run({
          start: ({ pulled }) => Effect.sync(() => { globalThis.openHistoryTest.around.pulled = pulled; }),
          changed: () => Effect.void,
        }) }`,
      },
    },
  ),
);

const { useListeningHistory, readListeningHistoryHead } = historyModule;
const NOW = 1_792_929_700_000;
const play = (trackId: number, startedAt: number): PlayEvent => ({
  trackId: String(trackId),
  context: null,
  startedAt,
  listenedMs: 180_000,
  durationMs: 180_000,
  endReason: "completed",
  counted: true,
  source: "phone",
});

const syncs = (db: TestDatabase, to: TestSyncService) => () =>
  syncCycle({
    db,
    splits: creditSplits(),
    transport: to,
    account: "ana@example.com",
    preferences: { value: () => null, apply: () => {} },
    now: () => NOW,
    songsChanged: true,
    wait: async () => {},
  });

/** Time for the reads under way to answer, short of the head read a write schedules. */
const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 50)));

type Shown = ReturnType<typeof useListeningHistory>;
/** Opens Listening History over [db]; [scrolled] once its first row is out of sight. */
const openHistory = async (db: TestDatabase, query = "", at?: number) => {
  const store = await loadLibraryStore(ROOT, db);
  const asked: string[] = [];
  let failNextPage = false;
  around.store = new Proxy(store, {
    get: (target, name) => {
      asked.push(String(name));
      if (name === "listeningHistory" && failNextPage) {
        failNextPage = false;
        return () => Effect.fail(new Error("Failed history page"));
      }
      return Reflect.get(target, name);
    },
  });
  around.toasts.length = 0;
  around.lines.length = 0;
  const view: { shown?: Shown; scrolled: boolean } = { scrolled: false };
  const frames: Shown[] = [];
  const History = ({ find }: { find: string }) => {
    const shown = useListeningHistory(find, at, () => view.scrolled);
    useEffect(() => {
      frames.push(shown);
      view.shown = shown;
    });
    return null;
  };
  let screen!: ReturnType<typeof create>;
  await act(async () => {
    screen = create(createElement(History, { find: query }));
  });
  await settle();
  return {
    view,
    failNextPage: () => {
      failNextPage = true;
    },
    frames,
    /** What was asked of the store since the last call. */
    asked: () => asked.splice(0),
    ids: () => view.shown!.rows.map(({ id }) => id),
    months: () => view.shown!.months,
    find: async (find: string) => {
      frames.length = 0;
      await act(async () => screen.update(createElement(History, { find })));
      return frames[0]!;
    },
    close: () => act(async () => screen.unmount()),
  };
};

test("History cancels pending reads while away and catches up once when active again", async (t) => {
  const db = await openTestDatabase();
  const track = addTrack(db, { title: "Airbag" });
  const january = recordPlay(db, play(track, new Date(2025, 0, 31).getTime()));
  const started = { ...play(track, new Date(2025, 1, 1).getTime()), counted: false, listenedMs: 0 };
  const february = recordPlay(db, started);
  const history = await openHistory(db);
  t.after(() => appState.change("active"));
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const progress = (listenedMs: number) =>
    Effect.runSync(
      around.store!.updatePlay(february, { ...started, listenedMs, counted: listenedMs > 15_000 }),
    );
  const advance = () =>
    act(async () => {
      t.mock.timers.tick(2000);
    });
  history.view.scrolled = true;
  history.asked();
  progress(10_000);
  appState.change("inactive");
  await advance();
  assert.deepEqual(history.asked(), ["updatePlay"]);
  appState.change("background");
  progress(16_000);
  publishLibraryChange({ kind: "plays" });
  await readListeningHistoryHead();
  history.view.shown!.refresh();
  await advance();
  assert.deepEqual(history.asked(), ["updatePlay"]);
  assert.deepEqual(history.ids(), [january]);
  assert.deepEqual(
    history.months().map(({ latestPlayId }) => latestPlayId),
    [january],
  );

  await act(async () => {
    appState.change("active");
    appState.change("active");
  });
  await advance();
  assert.deepEqual(history.ids(), [february, january]);
  assert.equal(history.view.shown!.keepsPlace, true);
  assert.deepEqual(
    history.months().map(({ latestPlayId }) => latestPlayId),
    [february, january],
  );
  assert.deepEqual(history.asked().sort(), [
    "listeningHistory",
    "listeningHistoryMonths",
    "listeningHistoryVersion",
  ]);

  progress(30_000);
  await history.close();
  assert.equal(activity.size, 0);
  appState.change("background");
  appState.change("active");
  await advance();
  assert.deepEqual(history.asked(), ["updatePlay"]);
});

test("the first counted play in a new month joins the index before playback ends", async (t) => {
  const db = await openTestDatabase();
  const track = addTrack(db, { title: "Airbag" });
  const january = recordPlay(db, play(track, new Date(2025, 0, 31, 23).getTime()));
  const started = { ...play(track, new Date(2025, 1, 1).getTime()), counted: false, listenedMs: 0 };
  const february = recordPlay(db, started);
  const history = await openHistory(db);
  t.after(history.close);
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const progress = async (listenedMs: number, counted: boolean) => {
    await act(async () => {
      Effect.runSync(around.store!.updatePlay(february, { ...started, listenedMs, counted }));
      t.mock.timers.tick(2000);
    });
  };
  const latest = () => history.months().map((month) => month.latestPlayId);
  history.asked();
  await progress(10_000, false);
  assert.deepEqual(latest(), [january]);
  assert.ok(!history.asked().includes("listeningHistoryMonths"));

  await progress(16_000, true);
  assert.deepEqual(history.ids(), [february, january]);
  assert.deepEqual(latest(), [february, january]);
  assert.equal(history.asked().filter((name) => name === "listeningHistoryMonths").length, 1);
  await progress(30_000, true);
  await history.find("airbag");
  assert.deepEqual(latest(), [february, january]);
  assert.ok(!history.asked().includes("listeningHistoryMonths"));
});

for (const searching of [true, false]) {
  const context = searching ? "Find excludes the song" : "an older page has newer plays above it";
  test(`the first counted play updates the month index when ${context}`, async (t) => {
    const db = await openTestDatabase();
    const airbag = addTrack(db, { title: "Airbag" });
    const lucky = addTrack(db, { title: "Lucky" });
    const first = recordPlay(db, play(airbag, new Date(2025, 0, 1).getTime()));
    for (let day = 2; day <= 31; day++) {
      recordPlay(db, play(lucky, new Date(2025, 0, day).getTime()));
    }
    const started = {
      ...play(lucky, new Date(2025, 1, 1).getTime()),
      counted: false,
      listenedMs: 0,
    };
    const february = recordPlay(db, started);
    const history = searching ? await openHistory(db, "airbag") : await openHistory(db, "", first);
    t.after(history.close);
    const rows = history.ids();
    assert.equal(history.view.shown!.newer, !searching);
    if (searching) assert.deepEqual(rows, [first]);
    else assert.ok(rows.includes(first));
    const january = history.months()[0]!;
    history.asked();
    t.mock.timers.enable({ apis: ["setTimeout"] });
    for (const listenedMs of [16_000, 30_000]) {
      await act(async () => {
        Effect.runSync(
          around.store!.updatePlay(february, { ...started, listenedMs, counted: true }),
        );
        t.mock.timers.tick(2000);
      });
      assert.deepEqual(history.ids(), rows);
      assert.deepEqual(history.months(), [
        { start: started.startedAt, latestPlayId: february },
        january,
      ]);
    }
    assert.equal(history.asked().filter((name) => name === "listeningHistoryMonths").length, 1);
    await act(async () => {
      appState.change("background");
      appState.change("active");
    });
    assert.deepEqual(history.ids(), rows);
    assert.equal(history.view.shown!.newer, !searching);
  });
}

test("Undo on a replacement History route restores the missing month and its latest play", async () => {
  const db = await openTestDatabase();
  const track = addTrack(db, { title: "Airbag" });
  const january = recordPlay(db, play(track, new Date(2025, 0, 24).getTime()));
  const march = recordPlay(db, play(track, new Date(2025, 2, 4).getTime()));
  const history = await openHistory(db);
  await act(async () => void (await removePlaysWithUndo([march])));
  await settle();
  const { undo } = around.toasts[0]!;
  await history.close();

  const replacement = await openHistory(db, "", january);
  const latest = () => replacement.months().map((month) => month.latestPlayId);
  assert.deepEqual(latest(), [january]);
  await act(async () => undo());
  await settle();
  assert.deepEqual(latest(), [march, january]);
  assert.deepEqual(replacement.ids(), [march, january]);
  await replacement.close();
});

test("local removal and Undo refresh the month index only when the latest play changes", async () => {
  const db = await openTestDatabase();
  const track = addTrack(db, { title: "Airbag" });
  const earlier = recordPlay(db, play(track, new Date(2025, 0, 10).getTime()));
  const middle = recordPlay(db, play(track, new Date(2025, 0, 10, 12).getTime()));
  const later = recordPlay(db, play(track, new Date(2025, 0, 11).getTime()));
  const history = await openHistory(db);
  assert.deepEqual(
    history.months().map(({ latestPlayId }) => latestPlayId),
    [later],
  );

  history.asked();
  await act(async () => void (await removePlaysWithUndo([later])));
  await settle();
  assert.deepEqual(history.asked(), ["removePlays", "listeningHistoryMonths"]);
  assert.deepEqual(
    history.months().map(({ latestPlayId }) => latestPlayId),
    [middle],
  );

  history.asked();
  await act(async () => around.toasts[0]!.undo());
  await settle();
  assert.deepEqual(history.asked(), [
    "restorePlays",
    "listeningHistoryPlays",
    "listeningHistoryMonths",
  ]);
  assert.deepEqual(
    history.months().map(({ latestPlayId }) => latestPlayId),
    [later],
  );

  history.asked();
  await act(async () => void (await removePlaysWithUndo([earlier, middle, later])));
  await settle();
  assert.deepEqual(history.asked(), ["removePlays", "listeningHistoryMonths"]);
  assert.deepEqual(history.months(), []);
  await act(async () => around.toasts[1]!.undo());
  await settle();
  assert.deepEqual(
    history.months().map(({ latestPlayId }) => latestPlayId),
    [later],
  );
  await history.close();
});

test("month index follows the last visible month play through removal and Undo", async () => {
  const db = await openTestDatabase();
  const track = addTrack(db, { title: "Airbag" });
  const january = recordPlay(db, play(track, new Date(2025, 0, 31, 23).getTime()));
  const february = recordPlay(db, play(track, new Date(2025, 1, 1).getTime()));
  const history = await openHistory(db);

  assert.deepEqual(
    history.months().map(({ latestPlayId }) => latestPlayId),
    [february, january],
  );
  await act(async () => void (await removePlaysWithUndo([february])));
  await settle();
  assert.deepEqual(
    history.months().map(({ latestPlayId }) => latestPlayId),
    [january],
  );
  await act(async () => around.toasts[0]!.undo());
  await settle();
  assert.deepEqual(
    history.months().map(({ latestPlayId }) => latestPlayId),
    [february, january],
  );
  await history.close();
});

test("bulk removal and Undo of plays below each month's latest do not reread the month index", async () => {
  const db = await openTestDatabase();
  const track = addTrack(db, { title: "Airbag" });
  const older = recordPlay(db, play(track, new Date(2025, 0, 10).getTime()));
  const middle = recordPlay(db, play(track, new Date(2025, 0, 10, 12).getTime()));
  recordPlay(db, play(track, new Date(2025, 0, 11).getTime()));
  const history = await openHistory(db);

  history.asked();
  await act(async () => void (await removePlaysWithUndo([older, middle])));
  await settle();
  assert.deepEqual(history.asked(), ["removePlays"]);
  assert.deepEqual(
    history.months().map(({ latestPlayId }) => latestPlayId),
    [3],
  );

  history.asked();
  await act(async () => around.toasts[0]!.undo());
  await settle();
  assert.deepEqual(history.asked(), ["restorePlays", "listeningHistoryPlays"]);
  assert.deepEqual(
    history.months().map(({ latestPlayId }) => latestPlayId),
    [3],
  );
  await history.close();
});

const longHistory = async (plays: number) => {
  const db = await openTestDatabase();
  const airbag = addTrack(db, { title: "Airbag" });
  const lucky = addTrack(db, { title: "Lucky" });
  for (let i = 1; i <= plays; i++) recordPlay(db, play(i % 3 === 0 ? lucky : airbag, i * 60_000));
  return db;
};
const down = (from: number, to: number) =>
  Array.from({ length: from - to + 1 }, (_, i) => from - i);

test("a removal pulled from the Wave account leaves the open History, and its Undo returns", async () => {
  const service = testSyncService();
  const other = await openTestDatabase();
  const here = await openTestDatabase();
  const track = addTrack(other, { title: "Airbag" });
  addTrack(here, { title: "Airbag" });
  const [first] = [5_000, 6_000].map((at) => {
    const id = recordPlay(other, play(track, at));
    endPlay(other, id, play(track, at));
    return id;
  });
  await syncs(other, service)();
  await syncs(here, service)();
  const history = await openHistory(here);
  const times = () => history.view.shown!.rows.map(({ startedAt }) => startedAt);
  assert.deepEqual(times(), [6_000, 5_000]);
  startSync();
  await settle();
  const pull = async () => {
    const { pulled } = await syncs(here, service)();
    assert.equal(pulled.playRemovals, true);
    await act(async () => around.pulled!(pulled));
    await settle();
  };

  removePlays(other, [first!], NOW);
  await syncs(other, service)();
  await pull();
  assert.deepEqual(times(), [6_000]);

  restorePlays(other, [first!], NOW + 1);
  await syncs(other, service)();
  await pull();
  assert.deepEqual(times(), [6_000, 5_000]);
  await history.close();
});

test("a hundred plays removed from a long history leave at once with one Undo, and no page is read again", async () => {
  const db = await longHistory(600);
  const history = await openHistory(db);
  for (let page = 2; page <= 8; page++) {
    await act(async () => history.view.shown!.loadMore());
    await settle();
  }
  assert.deepEqual(history.ids(), down(600, 201));
  history.view.scrolled = true;
  const chosen = down(560, 461);
  const writes = () =>
    db.get<{ n: number }>(sql`SELECT count(*) AS n FROM play_removals WHERE NOT deleted`)!.n;

  history.asked();
  await act(async () => void (await removePlaysWithUndo(chosen)));
  assert.deepEqual(history.asked(), ["removePlays"]);
  assert.equal(writes(), 100);
  assert.deepEqual(history.ids(), [...down(600, 561), ...down(460, 201)]);
  assert.equal(history.view.shown!.keepsPlace, true);
  assert.deepEqual(
    around.toasts.map(({ text }) => text),
    ["100 plays removed"],
  );

  await act(async () => around.toasts[0]!.undo());
  await act(async () => {});
  assert.deepEqual(history.asked(), ["restorePlays", "listeningHistoryPlays"]);
  assert.equal(writes(), 0);
  assert.deepEqual(around.lines, [
    "info ListeningHistory Removed 100 plays",
    "info ListeningHistory Brought back 100 plays",
  ]);
  assert.deepEqual(history.ids(), down(600, 201));
  assert.equal(history.view.shown!.keepsPlace, true);
  await history.close();
});

test("in search, plays leave and return among the matches, and the full history follows", async () => {
  const history = await openHistory(await longHistory(30));
  history.asked();
  await history.find("l");
  await settle();
  await history.find("lucky");
  await settle();
  assert.ok(!history.asked().includes("listeningHistoryMonths"));
  const matches = down(10, 1).map((i) => i * 3);
  assert.deepEqual(history.ids(), matches);
  await act(async () => void (await removePlaysWithUndo([27, 26])));
  assert.deepEqual(
    around.toasts.map(({ text }) => text),
    ["2 plays removed"],
  );
  assert.deepEqual(
    history.ids(),
    matches.filter((id) => id !== 27),
  );
  // Clearing the search shows the history without them from its first frame.
  await history.find("");
  assert.ok(!history.ids().includes(27) && !history.ids().includes(26));
  await history.find("lucky");
  await settle();
  await act(async () => around.toasts[0]!.undo());
  await settle();
  assert.deepEqual(history.ids(), matches);
  await history.find("");
  assert.deepEqual(history.ids(), down(30, 1));
  // At the top nothing moves the scroll, so a play back in the first row shows.
  assert.equal(history.view.shown!.keepsPlace, false);
  await history.close();
});

test("Find keeps matching plays on screen while reading and reports an empty search only once", async () => {
  const db = await openTestDatabase();
  const first = recordPlay(db, play(addTrack(db, { title: "Airbag" }), NOW));
  recordPlay(db, play(addTrack(db, { title: "Lucky" }), NOW - 1000));
  const history = await openHistory(db);
  try {
    const pending = await history.find("air");
    assert.equal(pending.loading, true);
    assert.deepEqual(
      pending.rows.map((row) => row.id),
      [first],
    );
    assert.equal((await history.find("mars")).noMatches, false);
    await settle();
    assert.equal(history.view.shown!.noMatches, true);
    assert.equal((await history.find("marsx")).noMatches, true);
    const cleared = await history.find("");
    assert.equal(cleared.noMatches, false);
    assert.equal(cleared.rows.length, 2);
  } finally {
    await history.close();
  }
});

test("a failed new Find ends loading, then retry reads that query once", async () => {
  const db = await openTestDatabase();
  const id = recordPlay(db, play(addTrack(db, { title: "Airbag" }), NOW));
  const history = await openHistory(db);
  try {
    history.failNextPage();
    await history.find("air");
    await settle();
    const failed = history.view.shown!;
    assert.equal(failed.error, true);
    assert.equal(failed.loading, false);
    assert.equal(failed.noMatches, false);
    history.asked();
    history.frames.length = 0;
    await act(async () => failed.refresh());
    await settle();
    assert.equal(history.asked().filter((name) => name === "listeningHistory").length, 1);
    assert.ok(history.frames.every((frame) => !(frame.loading && frame.error)));
    assert.equal(history.view.shown!.error, false);
    assert.equal(history.view.shown!.loading, false);
    assert.deepEqual(history.ids(), [id]);
    history.failNextPage();
    await history.find("mars");
    await settle();
    assert.equal(history.view.shown!.error, true);
    assert.equal((await history.find("lucky")).error, false);
  } finally {
    await history.close();
  }
});
