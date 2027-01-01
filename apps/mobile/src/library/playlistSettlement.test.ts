import assert from "node:assert/strict";
import test from "node:test";
import {
  createElement,
  StrictMode,
  Suspense,
  useEffect,
  useLayoutEffect,
  useSyncExternalStore,
} from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { makeExternalStore } from "@wave/client/externalStore";
import { sightOf, type SightCondition } from "@wave/client/sight";
import type { PlaylistPageModel } from "../catalog/PlaylistPage.tsx";
import { loadWithStubs, stubImports } from "../perf/renderHarness.ts";

const focus = makeExternalStore(true);
const front = makeExternalStore(true);
const uncovered = makeExternalStore(true);
const condition = (value: typeof focus): SightCondition => ({
  holds: value.get,
  subscribe: (tell) => value.subscribe(() => tell(value.get())),
});
const sight = sightOf(condition(focus), condition(front), condition(uncovered));
// Separate the notification from the snapshot so a repeated pulse reaches React.
const pulse = makeExternalStore(0);
let timingReady = false;
const settled = {
  get: () => timingReady,
  subscribe: pulse.subscribe,
  listenerCount: pulse.listenerCount,
  set(value: boolean) {
    timingReady = value;
    pulse.update((n) => n + 1);
  },
};
const route = makeExternalStore("4");
const detail = makeExternalStore<unknown>(undefined);
const effects: string[] = [];
let screens = 0;
let pages = 0;
let reads = 0;
let shown: PlaylistPageModel | null | undefined;
const current = () => shown;

// Real route, parser, reader, page, content and settlement hooks. Observe the page at
// its flight boundary, before a held frame could conceal a render. Stand-ins for
// flight and collaboration mark their effect positions without starting native work.
const visit = {
  sight,
  settled,
  navigation: {
    isFocused: focus.get,
    addListener: (event: string, run: () => void) =>
      focus.subscribe(() => {
        if (focus.get() === (event === "focus")) run();
      }),
  },
  appState: {
    addEventListener: (_event: string, tell: (state: string) => void) => ({
      remove: front.subscribe(() => tell(front.get() ? "active" : "background")),
    }),
  },
  useParams() {
    return { id: useSyncExternalStore(route.subscribe, route.get) };
  },
  usePlaylist(id: number) {
    reads++;
    // usePlaylist keeps the query on mount and ID changes, before content and fill.
    useEffect(() => {
      effects.push("query " + id);
    }, [id]);
    return useSyncExternalStore(detail.subscribe, detail.get);
  },
  useRenderCount(name: string) {
    if (name === "PlaylistScreen") screens++;
  },
  useFlight() {
    pages++;
    const id = route.get();
    useLayoutEffect(() => {
      effects.push("flight " + id);
    }, [id]);
    useEffect(() => {
      effects.push("page " + id);
    }, [id]);
    return id;
  },
  useCollaboration(id: number) {
    useEffect(() => {
      effects.push("collaboration " + id);
    }, [id]);
  },
  opened(id: number, ready: boolean) {
    effects.push("open " + id + " " + ready);
  },
  frame({ detail }: { detail: PlaylistPageModel | null }) {
    shown = detail;
    return null;
  },
};
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, playlistVisit: visit });

const screen = import.meta.resolve("../app/library/playlist/[id].tsx");
const [{ default: PlaylistScreen }, { openPlaylist }] = await loadWithStubs<
  [typeof import("../app/library/playlist/[id].tsx"), typeof import("./routes.ts")]
>([screen, import.meta.resolve("./routes.ts")], {
  ...stubImports(
    [
      screen,
      import.meta.resolve("./libraryPlaylistPage.tsx"),
      import.meta.resolve("./routes.ts"),
      import.meta.resolve("../catalog/PlaylistPage.tsx"),
      import.meta.resolve("../lib/screenTiming.ts"),
    ],
    /^(react|@wave\/core|@wave\/client\/externalStore|@\/library\/(routes|libraryPlaylistPage)|@\/catalog\/PlaylistPage|@\/lib\/screenTiming|\.\/latched)$/,
    {
      "expo-router": {
        useLocalSearchParams: "globalThis.playlistVisit.useParams",
        useNavigation: "() => globalThis.playlistVisit.navigation",
      },
      "react-native": { AppState: "globalThis.playlistVisit.appState" },
      "./screenSight": { useScreenSight: "() => globalThis.playlistVisit.sight" },
      "./timing": {
        onScreenSettled: "globalThis.playlistVisit.settled.subscribe",
        isScreenSettled: "globalThis.playlistVisit.settled.get",
        timingCommitting: "() => {}",
        activeTiming: "() => ({ id: 1 })",
      },
      "@/localisation/localisation": { useLocalisation: "() => ({ strings: { playlists: {} } })" },
      "@/perf/perf": {
        PERF_ENABLED: "false",
        useRenderCount: "globalThis.playlistVisit.useRenderCount",
      },
      "@/library/hooks": { usePlaylist: "globalThis.playlistVisit.usePlaylist" },
      "@/library/playlistSongSetting": { usePlaylistSongSort: '() => ({ key: "custom" })' },
      "@/library/collaborativePlaylists": {
        useShownCollaborations: "() => new Map()",
        useCollaborativePage: "globalThis.playlistVisit.useCollaboration",
      },
      "@/library/backgroundFill": { playlistOpened: "globalThis.playlistVisit.opened" },
      "@/motion/pageFlight": {
        opensUnseen: "() => false",
        withFlight: '() => ""',
        usePageFlight: "globalThis.playlistVisit.useFlight",
      },
      "@/motion/FlightLayer": { useHeldInFlight: "(_, page) => page" },
      "@/library/DetailFrame": { DetailFrame: "globalThis.playlistVisit.frame" },
    },
  ),
});

const loaded = (id: number, items: object[]) => ({
  playlist: {
    id,
    name: "Road",
    sort: "road",
    createdAt: 0,
    lastEntryAddedAt: null,
    trackCount: items.length,
    durationMs: 0,
    unavailableCount: 0,
    unknownLengthCount: 0,
    thumbPaths: [],
    artworkPaths: [],
    hasImage: false,
  },
  items,
});

test("Library playlist visits notify fill in order without redrawing for settlement", async (t) => {
  // Observe the real content effect scheduling its first frame, without a wall clock.
  const previous = Object.getOwnPropertyDescriptor(globalThis, "requestAnimationFrame");
  const cancel = Object.getOwnPropertyDescriptor(globalThis, "cancelAnimationFrame");
  Object.assign(globalThis, {
    requestAnimationFrame: () => {
      effects.push("content");
      return 1;
    },
    cancelAnimationFrame: () => {},
  });
  t.after(() => {
    for (const [key, descriptor] of [
      ["requestAnimationFrame", previous],
      ["cancelAnimationFrame", cancel],
    ] as const) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
  });

  let tree!: ReactTestRenderer;
  const mount = () => {
    tree = create(createElement(PlaylistScreen));
  };
  // The flight and page commit before the query. Collaboration follows content and fill.
  const arrival = (id: number, ...events: string[]) => [
    "flight " + id,
    "page " + id,
    "query " + id,
    ...events,
    "collaboration " + id,
  ];
  const unexpected: string[] = [];
  const step = async (name: string, change: () => void, renders: number, ...expected: string[]) => {
    const before = [screens, reads, pages];
    await act(change);
    const delta = [screens, reads, pages].map((count, i) => count - before[i]!);
    const events = effects.splice(0);
    t.diagnostic(
      name + " [screen, reader, page] " + JSON.stringify(delta) + " " + events.join(", "),
    );
    assert.deepEqual(events, expected, name);
    if (delta.some((count) => count !== renders))
      unexpected.push(name + " " + JSON.stringify(delta));
  };

  await step("pending", mount, 1, ...arrival(4, "open 4 false"));
  assert.equal(current()?.entries, undefined);
  await step("settle", () => settled.set(true), 0, "open 4 true");
  await step("duplicate", () => settled.set(true), 0);
  await step("restart", () => settled.set(false), 0, "open 4 false");
  await step("settle again", () => settled.set(true), 0, "open 4 true");
  await step("background", () => front.set(false), 0, "open 4 false");
  await step("foreground", () => front.set(true), 0, "open 4 true");
  await step("cover", () => uncovered.set(false), 0, "open 4 false");
  await step("blur behind cover", () => focus.set(false), 0);
  await step("uncover while blurred", () => uncovered.set(true), 0);
  await step("refocus", () => focus.set(true), 0, "open 4 true");
  await step("blur", () => focus.set(false), 0, "open 4 false");
  await step("restart hidden", () => settled.set(false), 0);
  await step("settle hidden", () => settled.set(true), 0);
  await step("refocus again", () => focus.set(true), 0, "open 4 true");

  const songs = [{ itemId: 10 }];
  await step("late songs", () => detail.set(loaded(4, songs)), 1, "content");
  assert.equal(current()?.entries, songs);
  await step(
    "change while settled",
    () => {
      route.set("5");
      detail.set(undefined);
    },
    1,
    ...arrival(5, "open 5 true"),
  );
  await step(
    "change and restart",
    () => {
      settled.set(false);
      route.set("6");
    },
    1,
    ...arrival(6, "open 6 false"),
  );
  await step(
    "activate, change and read empty",
    () => {
      route.set("0");
      detail.set(loaded(0, []));
      settled.set(true);
    },
    1,
    ...arrival(0, "content", "open 0 true"),
  );
  assert.deepEqual(current()?.entries, []);
  await step("deleted", () => detail.set(null), 1);
  assert.equal(current(), null);
  await step(
    "invalid",
    () => route.set("bad"),
    1,
    "flight bad",
    "page bad",
    "query -1",
    "collaboration -1",
  );
  await step("invalid hidden", () => front.set(false), 0);
  await step("invalid visible", () => front.set(true), 0, "content");
  await step("leave", () => tree.unmount(), 0);
  assert.equal(settled.listenerCount(), 0);
  detail.set(loaded(4, songs));
  route.set("4");
  await step("already settled", mount, 1, ...arrival(4, "content", "open 4 true"));
  await step("unmount", () => tree.unmount(), 0);
  focus.set(false);
  await step("mounted out of sight", mount, 1, ...arrival(4, "open 4 false"));
  await step("activate", () => focus.set(true), 0, "content", "open 4 true");
  await step("cover ready songs", () => uncovered.set(false), 0, "open 4 false");
  await step("uncover", () => uncovered.set(true), 0, "open 4 true");
  await step("leave active", () => tree.unmount(), 0);
  detail.set(undefined);
  const empty = loaded(4, []);
  openPlaylist(4, empty.playlist);
  await step("known empty summary", mount, 1, ...arrival(4, "open 4 true"));
  assert.deepEqual(current()?.entries, []);
  assert.equal(current()?.provisional, true);
  await step("incomplete detail", () => detail.set({ ...empty, incomplete: true }), 1, "content");
  assert.equal(current()?.provisional, true);
  await step("restart before fresh data", () => settled.set(false), 0, "open 4 false");
  await step("complete detail", () => detail.set(empty), 1);
  assert.equal(current()?.provisional, false);
  await step("pending again", () => detail.set(undefined), 1);
  await step(
    "same ID settles with deletion",
    () => {
      settled.set(true);
      detail.set(null);
    },
    1,
    "content",
    "open 4 true",
  );
  assert.equal(current(), null);
  await step("leave deleted", () => tree.unmount(), 0);

  // As in a frozen stack screen, thaw the same element. Its layout effects reappear,
  // but React keeps its passive effects connected and the reader can bail out.
  detail.set(undefined);
  settled.set(false);
  const reader = createElement(PlaylistScreen);
  const waiting = new Promise<void>(() => {});
  function Freeze({ frozen }: { frozen: boolean }) {
    if (frozen) throw waiting;
    return reader;
  }
  const stack = (frozen: boolean) =>
    createElement(Suspense, { fallback: null }, createElement(Freeze, { frozen }));
  await step(
    "before freeze",
    () => {
      tree = create(stack(false));
    },
    1,
    ...arrival(4, "open 4 false"),
  );
  await step("freeze", () => tree.update(stack(true)), 0);
  await step("thaw", () => tree.update(stack(false)), 0, "flight 4");
  await step("settle after thaw", () => settled.set(true), 0, "open 4 true");
  await step("leave thawed", () => tree.unmount(), 0);

  const replay = arrival(4, "open 4 true");
  await step(
    "StrictMode replay",
    () => {
      tree = create(createElement(StrictMode, null, reader));
    },
    2,
    ...replay,
    ...replay,
  );
  await step("restart after replay", () => settled.set(false), 0, "open 4 false");
  await step("leave replay", () => tree.unmount(), 0);
  await step(
    "after unmount",
    () => {
      focus.set(false);
      settled.set(false);
      front.set(false);
    },
    0,
  );
  for (const store of [focus, front, uncovered, settled, route, detail]) {
    assert.equal(store.listenerCount(), 0);
  }
  assert.deepEqual(unexpected, [], "unexpected [screen, reader, page] renders");
});
