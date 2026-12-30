import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { storedHomeSnapshot } from "@wave/core";

import { createFingerDown } from "../lib/fingerDown.ts";
import { reactCompilerBuilds, stubModule } from "../perf/reactCompilerBuilds.ts";
import type { HomeSnapshotSections } from "./homeSnapshot.ts";

// Home's cold-start snapshot as written and as the React Compiler builds it: a section
// drawing the snapshot holds it while a finger is down, and Stats are kept as totals (#1346).

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const seed = (videoId: string) => ({ source: "stream", song: { videoId } });
const kept = [seed("kept")];
const card = (id: string) => ({ id, count: 3, paths: ["a.jpg"] });
const forYou = [card("global-top"), card("just-arrived")];
// Home's song lists hold Library songs and streamed ones (#1995).
const librarySong = { id: 1, title: "Aerodynamic" };
const streamedSong = { videoId: "crush", title: "Instant Crush" };
const content = {
  mostPlayed: [
    { source: "library", track: librarySong, playCount: 4 },
    { source: "stream", song: streamedSong, playCount: 2 },
  ],
  favorites: [
    { source: "stream", song: streamedSong },
    { source: "library", track: librarySong },
  ],
};
const totals = {
  period: "week" as const,
  plays: 3,
  listenedMs: 75000,
  spans: Array.from({ length: 7 }, (_, start) => ({
    start,
    end: start + 1,
    listenedMs: start === 6 ? 75000 : 0,
    latestPlayId: null,
  })),
};

const harness = {
  finger: createFingerDown({ takeoverMs: 3000, schedule: () => () => {} }),
  stored: null as string | null,
  saved: [] as string[],
  appStateListeners: [] as ((state: string) => void)[],
};
Object.assign(globalThis, { __homeSnapshotTest: harness });

type Snapshot = typeof import("./homeSnapshot.ts");
const builds = await reactCompilerBuilds<Snapshot>(
  new URL("./homeSnapshot.ts", import.meta.url).href,
  {
    "expo-sqlite/kv-store": stubModule(
      `const test = globalThis.__homeSnapshotTest;
       export const Storage = {
         getItemSync: () => test.stored,
         setItem: async (_key, value) => { test.saved.push(value); },
         removeItem: async () => {},
       };`,
    ),
    "react-native": stubModule(
      `export const AppState = {
         addEventListener: (_type, listener) => {
           globalThis.__homeSnapshotTest.appStateListeners.push(listener);
         },
       };`,
    ),
    "@/perf/perf": stubModule(`export const registerPerfMeta = () => {};`),
    "@/lib/backgroundWork": stubModule(
      `export const fingerDown = globalThis.__homeSnapshotTest.finger;`,
    ),
  },
);

/** Draws [name] over a read whose answer `answer` sets; `shown` is what the section draws. */
const draw = <K extends keyof HomeSnapshotSections>(snapshot: Snapshot, name: K) => {
  let value: HomeSnapshotSections[K] | undefined;
  let shown: HomeSnapshotSections[K] | undefined;
  let renders = 0;
  function Section({ read }: { read: HomeSnapshotSections[K] | undefined }) {
    renders++;
    shown = snapshot.useSnapshotted(name, read);
    return null;
  }
  let renderer: ReactTestRenderer | undefined;
  act(() => {
    renderer = create(createElement(Section, { read: value }));
  });
  return {
    shown: () => shown,
    renders: () => renders,
    answer: (read: HomeSnapshotSections[K]) => {
      value = read;
      act(() => renderer!.update(createElement(Section, { read: value })));
    },
    close: () => act(() => renderer!.unmount()),
  };
};

/** Starts [snapshot]'s saving and returns what sends the app to the background, which saves. */
const backgrounding = (snapshot: Snapshot) => {
  snapshot.startSavingHomeSnapshot();
  const listener = harness.appStateListeners.at(-1)!;
  return () => listener("background");
};

for (const [build, snapshot] of Object.entries(builds)) {
  const goToBackground = backgrounding(snapshot);
  harness.stored = storedHomeSnapshot<HomeSnapshotSections>({
    savedAt: 5,
    page: null,
    sections: {
      orbit: kept as never,
      stats: totals,
      content: content as never,
      madeForYou: forYou as never,
    },
  });

  test(`${build}: a section drawing its snapshot keeps it while a finger is down`, () => {
    const orbit = draw(snapshot, "orbit");
    try {
      assert.deepEqual(orbit.shown(), kept);
      act(() => harness.finger.started());
      const read = [seed("read")] as never;
      orbit.answer(read);
      assert.deepEqual(orbit.shown(), kept, "the rows under the finger stay");
      act(() => harness.finger.ended());
      assert.deepEqual(orbit.shown(), read, "the read shows once the finger lifts");
      act(() => harness.finger.started());
      assert.deepEqual(
        orbit.shown(),
        read,
        "a later touch doesn't bring the snapshot back (#2733)",
      );
      act(() => harness.finger.ended());
      assert.deepEqual(orbit.shown(), read);
      goToBackground();
      assert.deepEqual(JSON.parse(harness.saved.at(-1)!).sections.orbit, read);
    } finally {
      orbit.close();
      act(() => harness.finger.ended());
    }
  });

  test(`${build}: a section with no snapshot to draw shows its read under a finger`, () => {
    const playlists = draw(snapshot, "fromYourLibrary");
    try {
      act(() => harness.finger.started());
      const read = [{ id: 1, name: "Mix", trackCount: 3, thumbPaths: [] }] as never;
      playlists.answer(read);
      assert.deepEqual(playlists.shown(), read);
    } finally {
      playlists.close();
      act(() => harness.finger.ended());
    }
  });

  test(`${build}: only the first pages of a very long playlist list are saved`, () => {
    const playlists = draw(snapshot, "fromYourLibrary");
    const many = Array.from({ length: 900 }, (_, id) => ({
      id,
      name: "Mix",
      trackCount: 3,
      thumbPaths: [],
    }));
    playlists.answer(many as never);
    assert.equal(playlists.shown()!.length, 900);
    goToBackground();
    assert.equal(JSON.parse(harness.saved.at(-1)!).sections.fromYourLibrary.length, 30);
    playlists.close();
  });

  test(`${build}: staging can count personal playlists from a live answer`, () => {
    const personal = draw(snapshot, "fromYourLibrary");
    personal.answer([{ id: 2, name: "Test", trackCount: 4, thumbPaths: [] }] as never);
    let counts: ReturnType<typeof snapshot.usePersonalPlaylistCount> | undefined;
    function Preview() {
      counts = snapshot.usePersonalPlaylistCount();
      return null;
    }
    let tree!: ReactTestRenderer;
    act(() => {
      tree = create(createElement(Preview));
    });
    assert.equal(counts, 1);
    act(() => tree.unmount());
    personal.close();
  });

  // A touch goes down and lifts on every tap and scroll: a section whose
  // finger hold changes nothing it draws isn't drawn again for it (#1439).
  test(`${build}: a finger going down or lifting redraws no section it can't change`, () => {
    const albums = draw(snapshot, "mostPlayed");
    try {
      const waiting = albums.renders();
      act(() => harness.finger.started());
      act(() => harness.finger.ended());
      assert.equal(albums.renders(), waiting, "a section waiting for its first read");
      albums.answer({ albums: [], artists: [] } as never);
      const answered = albums.renders();
      act(() => harness.finger.started());
      act(() => harness.finger.ended());
      assert.equal(albums.renders(), answered, "a section showing its read");
    } finally {
      albums.close();
      act(() => harness.finger.ended());
    }
  });

  test(`${build}: Most played and Favorites come back with their streamed songs`, () => {
    assert.deepEqual(snapshot.snapshotSection("content"), content);
  });

  test(`${build}: a first read that finds what the snapshot holds draws the same rows (#2705)`, () => {
    const lists = draw(snapshot, "content");
    try {
      const drawn = lists.shown();
      assert.deepEqual(drawn, content);
      lists.answer(structuredClone(drawn)!);
      assert.equal(snapshot.snapshotSection("content"), undefined, "the read took over");
      assert.equal(lists.shown(), drawn);
    } finally {
      lists.close();
    }
  });

  // #2745's read of the snapshot each render under #2705's kept objects.
  test(`${build}: a new list keeps the cards it shares with the snapshot, and no later touch brings the old list back`, () => {
    const cards = draw(snapshot, "madeForYou");
    try {
      const before = cards.shown() as unknown as readonly unknown[];
      assert.deepEqual(before, forYou);
      act(() => harness.finger.started());
      const read = [card("never-played"), ...structuredClone(forYou).slice(0, 1)];
      cards.answer(read as never);
      assert.equal(cards.shown(), before, "the cards under the finger stay");
      act(() => harness.finger.ended());
      const after = cards.shown() as unknown as readonly unknown[];
      assert.deepEqual(after, read);
      assert.equal(after[1], before[0], "a card that only moved keeps its object");
      act(() => harness.finger.started());
      assert.equal(cards.shown(), after);
      act(() => harness.finger.ended());
      assert.equal(cards.shown(), after);
    } finally {
      cards.close();
      act(() => harness.finger.ended());
    }
  });

  test(`${build}: Stats are kept as totals, for the language of the next start`, () => {
    assert.deepEqual(snapshot.snapshotSection("stats"), totals);
    const stats = draw(snapshot, "stats");
    try {
      const read = { ...totals, plays: 4 };
      stats.answer(read);
      goToBackground();
      assert.deepEqual(JSON.parse(harness.saved.at(-1)!).sections.stats, read);
    } finally {
      stats.close();
    }
  });
}
