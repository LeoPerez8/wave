import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement, useEffect } from "react";
import { act, create, type ReactTestInstance, type ReactTestRenderer } from "react-test-renderer";

import type { EntryAdder, QueueState, UpNextMove } from "@wave/core";

import {
  countingReanimated,
  iconStubs,
  loadWithStubs,
  nativeStubs,
  stubModule,
} from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const react = JSON.stringify(import.meta.resolve("react"));
const core = JSON.stringify(import.meta.resolve("@wave/core"));
const reanimated = JSON.stringify(countingReanimated);

/**
 * What the stubs count and hold: each song row's renders by row key, the queue shown, and the
 * props Up Next last gave Legend List.
 */
interface Scope {
  reduced?: boolean;
  /** What the shuffle button shows. */
  shuffle?: boolean;
  /** How many times Up Next took another order. */
  reshuffles?: number;
  /** Cells go from song to song by their place, as Legend List's do on a scroll. */
  recycles?: boolean;
  continuation?: { id: string; continuation: true; batches: number; seed: { title: string } };
  loading?: boolean;
  opening?: {
    generation?: object;
    family?: string;
    sessionId: string;
    phase: "search" | "refining";
  } | null;
  rows: string[];
  listRenders?: number;
  /** How many times the list drew one of its cells. */
  cells?: number;
  /** The ground colours its bars drew, in order. */
  grounds?: unknown[];
  /** Each song row's last props, by row key. */
  props?: Record<string, Record<string, unknown>>;
  /** The options the last song menu opened with. */
  menu?: { onSelect?: () => void; playlistItem?: unknown };
  /** The song it opened for. */
  menuOf?: string;
  played?: string[];
  /** The rows removed. */
  removed?: string[];
  /** How many times Up Next's Clear ran. */
  cleared?: number;
  /** How many times Added by you's Clear ran. */
  clearedAdded?: number;
  /** The list's scroll. */
  scroll?: { get: () => number; set: (offset: number) => void };
  /** The drag's auto-scroll, as the last render set it. */
  frame?: (frame: { timeSincePreviousFrame: number }) => void;
  /** Where the drag last scrolled the list to. */
  scrolledTo?: number;
  /** What was sent to the UI thread and waits there; left out, it runs at once. */
  ui?: (() => void)[] | undefined;
  /** The rows that went, each with whether it was to leave by itself as of its last commit. */
  left?: [song: string, fades: boolean][];
  /** The rows drawn to come in by an entrance of their own. */
  enters?: string[];
  /** The moves drops asked for. */
  moves?: UpNextMove[];
  list?: Record<string, unknown>;
  /** What was asked of the list's picture, in order, and what answers it. */
  picture?: { did: string[]; taken?: (covered: boolean) => void; faded?: () => void };
  /** Up Next's adder cells (`useQueueAdders`); none by default. */
  adders?: { reserved: boolean; byKey: ReadonlyMap<string, EntryAdder> };
  /** Up Next's listeners for adders read after it drew. */
  adderListeners?: Set<() => void>;
  /** Reads Library rows by id, as `songsWithIds` does; none by default. */
  songs?: (ids: readonly number[]) => Promise<{ id: number }[]>;
  queue: { state: QueueState | null; listeners: Set<() => void> };
}
const SCOPE_KEY = "__waveQueueMoveRenders";
const scope = (): Scope => {
  const global = globalThis as unknown as Record<string, Scope | undefined>;
  return (global[SCOPE_KEY] ??= { rows: [], queue: { state: null, listeners: new Set() } });
};
const shared = `(globalThis.${SCOPE_KEY} ??= { rows: [], queue: { state: null, listeners: new Set() } })`;

const nothing = (names: string) =>
  names
    .split(" ")
    .map((name) => `export const ${name} = () => null;`)
    .join("\n");

const queueModules = [
  import.meta.resolve("./QueueView.tsx"),
  import.meta.resolve("../selection/selection.ts"),
  import.meta.resolve("../lib/interactionCounts.ts"),
  import.meta.resolve("../playback/askedShuffle.ts"),
] as const;
const [
  { UpNextList, QueueHeader },
  { useSelectedTarget, currentSelection, startSelection, endSelectionOf },
  { interactionCounter },
  { askedShuffle },
] = await loadWithStubs<
  [
    typeof import("./QueueView.tsx"),
    typeof import("../selection/selection.ts"),
    typeof import("../lib/interactionCounts.ts"),
    typeof import("../playback/askedShuffle.ts"),
  ]
>(queueModules, {
  ...nativeStubs(),
  "react-native": stubModule(`
      export const AppState = { currentState: "active", addEventListener: () => ({ remove() {} }) };
      export const Text = "text", View = "view", Pressable = "pressable";
      export const StyleSheet = { hairlineWidth: 1, absoluteFill: {}, create: styles => styles };
      const window = { width: 400, height: 800 }, large = { ...window, fontScale: 2 };
      export const useWindowDimensions = () => (globalThis.waveFontScale === 2 ? large : window);
    `),
  "./useRequestLanding": stubModule(
    `const none = new Set(); export const useRequestLanding = () => ({ landing: none, end() {} });`,
  ),
  "@/motion/MotionSwap": stubModule(`export const MotionSwap = ({ children }) => children;`),
  "react-native-reanimated": stubModule(`
      export * from ${reanimated};
      import Animated from ${reanimated};
      export default Animated;
      export const useReducedMotion = () => scope.reduced ?? false;
      export const LayoutAnimationConfig = ({ children }) => children;
      export const cancelAnimation = () => {}, withRepeat = value => value;
      export const useAnimatedReaction = () => {};
      export const useFrameCallback = (frame) => { scope.frame = frame; return { setActive() {} }; };
      // An animation ends at once, so a drop lands.
      export const withTiming = (value, _config, done) => { done?.(true); return value; };
      export const scrollTo = (_ref, _x, y) => { scope.scrolledTo = y; };
      import { useRef } from ${react};
      export const useAnimatedRef = () => useRef(null);
      import { useSharedValue } from ${reanimated};
      const scope = ${shared};
      export const useScrollOffset = () => (scope.scroll = useSharedValue(0));
    `),
  "react-native-worklets": stubModule(`
      const scope = ${shared};
      export const scheduleOnUI = (work, ...args) => {
        if (scope.ui) scope.ui.push(() => work(...args));
        else work(...args);
      };
      export const scheduleOnRN = (work, ...args) => work(...args);
    `),
  // Android takes a row's leaving animation from the commit before the one that removes the row.
  "@/motion/OrderRow": stubModule(`
      import { createElement, useLayoutEffect, useRef } from ${react};
      import { OrderRow as Row } from ${JSON.stringify(import.meta.resolve("../motion/OrderRow.tsx"))};
      const scope = ${shared};
      export const OrderRow = (props) => {
        const last = useRef(props);
        if (props.entering) scope.enters?.push(props.song);
        useLayoutEffect(() => { last.current = props; });
        useLayoutEffect(() => () => {
          scope.left?.push([last.current.song, last.current.exiting !== undefined]);
        }, []);
        return createElement(Row, props);
      };
    `),
  "react-native-gesture-handler": stubModule(`
      export const GestureDetector = ({ children }) => children;
      export const usePanGesture = () => ({});
    `),
  ...iconStubs({
    IconArrowDown: "i",
    IconArrowUp: "i",
    IconMenu2: "i",
    IconRepeat: "i",
    IconRepeatOnce: "i",
    IconX: "i",
  }),
  "@/motion/FlightLayer": stubModule("export const FlightEnd = ({ children }) => children;"),
  "@legendapp/list/reanimated": stubModule(`
      import { createElement, memo, useImperativeHandle } from ${react};
      // Every row drawn, as Legend List draws the ones on screen: each item through renderItem.
      // Like Legend List, a drawn row renders again only when its item or extraData changes.
      const scope = ${shared};
      const Cell = memo(
        ({ item, renderItem }) => {
          scope.cells = (scope.cells ?? 0) + 1;
          return renderItem({ item });
        },
        (before, after) => before.item === after.item && before.extraData === after.extraData,
      );
      export const AnimatedLegendList = (props) => {
        scope.list = props;
        useImperativeHandle(props.ref, () => ({
          getState: () => ({ scroll: scope.scroll.get() }),
          scrollToOffset: ({ offset }) => { scope.scroll.set(offset); },
        }), []);
        const { data, keyExtractor, renderItem, extraData, ListFooterComponent } = props;
        return createElement("view", null, props.renderScrollComponent({ scrollEnabled: props.scrollEnabled }),
          data.map(item => createElement(Cell, { key: scope.recycles ? data.indexOf(item) : keyExtractor(item), item, renderItem, extraData })),
          ListFooterComponent);
      };
    `),
  "@/songs/SongRow": stubModule(`
      import { createElement } from ${react};
      const scope = ${shared};
      export const SongRow = (props) => {
        const { rowKey, accessory } = props;
        scope.rows.push(rowKey);
        (scope.props ??= {})[rowKey] = props;
        return createElement("view", null, accessory);
      };
    `),
  "@/playback/hooks": stubModule(`
      import { useSyncExternalStore } from ${react};
      const { queue } = ${shared};
      const subscribe = listener => { queue.listeners.add(listener); return () => queue.listeners.delete(listener); };
      export const useQueue = () => useSyncExternalStore(subscribe, () => queue.state);
      export const useQueueContext = () => null;
      export const useQueueRepeat = () => "off";
      export const useQueueShuffle = () => ${shared}.shuffle ?? false;
      export const useUpNextReshuffles = () => ${shared}.reshuffles ?? 0;
    `),
  "@/playback/Queue": stubModule(`
      const { queue } = ${shared};
      export const queueState = {
        get: () => queue.state,
        subscribe: listener => { queue.listeners.add(listener); return () => queue.listeners.delete(listener); },
      };
    `),
  "@/localisation/localisation": stubModule(`
      import { catalogueOf } from ${core};
      const localisation = { language: "en", strings: catalogueOf("en") };
      export const useLocalisation = () => localisation;
    `),
  "@/playback/magicOpeningStatus": stubModule(
    `export const magicOpeningStatus = { subscribe: () => () => {}, get: () => ${shared}.opening ?? null };`,
  ),
  "@/playback/magicSessionStore": stubModule(
    `const session = { id: "session", seed: { title: "Caramel" }, radioSeed: { artists: ["Sleep Token"] } }; export const magicSession = { subscribe: () => () => {}, get: () => ${shared}.continuation ?? session };`,
  ),
  "@/playback/MagicQueue": stubModule(`
      export const retryMagicBatch = () => {};
      export const useMagicBatchEmptySeed = () => null;
      export const useMagicBatchFailed = () => false;
      export const useMagicBatchLoading = () => ${shared}.loading ?? false;
      export const useMagicQueueFootnote = () => false;
      export const useMagicQueueLibraryOnly = () => false;
      export const useMagicQueueLabel = () => null;
    `),
  "@/playback/actions": stubModule(`
      const scope = ${shared};
      export const cycleRepeat = () => {}, toggleShuffle = () => {};
      export const playQueueEntry = (key) => void (scope.played ??= []).push(key);
      export const removeQueueEntries = (keys) => void (scope.removed ??= []).push(...keys);
      export const moveQueueEntry = async (move) => { (scope.moves ??= []).push(move); };
      export const clearAddedByYou = async () => { scope.clearedAdded = (scope.clearedAdded ?? 0) + 1; };
      export const clearUpNext = async () => { scope.cleared = (scope.cleared ?? 0) + 1; };
    `),
  "@/playback/ActionsMenu": stubModule(`
      const scope = ${shared};
      export const openQueuedSongActions = (trackId, options) => { scope.menu = options; scope.menuOf = trackId; };
    `),
  "@/overlay/back": stubModule(`export const addScreenBackHandler = () => () => {};`),
  "@/chrome/chrome": stubModule(`export const chrome = { selectionBar: 64, gap: 8 };`),
  "@/library/sectionSongs": stubModule(`
      const scope = ${shared};
      export const songsWithIds = async (ids) => (scope.songs ? scope.songs(ids) : []);
    `),
  "@/playback/actionTargets": stubModule(
    `export const tracksTarget = (items) => ({ kind: "track", items });`,
  ),
  // A queued song with a numeric id is a Library song, whose row is read before it's a target;
  // every other opens as an unsearched one.
  "@/playback/songMenuTarget": stubModule(`
      export const songMenuTarget = (trackId) =>
        /^\\d+$/.test(trackId)
          ? { kind: "library", id: Number(trackId) }
          : { kind: "unsearched", song: { trackId } };
    `),
  "@/library/hooks": stubModule(`const none = []; export const useMissingSongs = () => none;`),
  "@/collaboration/queueAdders": stubModule(`
      import { useSyncExternalStore } from ${react};
      const scope = ${shared};
      const none = { reserved: false, byKey: new Map() };
      const subscribe = (listener) => {
        (scope.adderListeners ??= new Set()).add(listener);
        return () => scope.adderListeners.delete(listener);
      };
      // Read after the first render, as the real hook reads them from the Library.
      export const useQueueAdders = () => useSyncExternalStore(subscribe, () => scope.adders ?? none);
    `),
  "./hooks": stubModule(`const none = new Map(); export const useQueueTracks = () => none;`),
  "@/lib/renderCost": stubModule(`export const useRenderCost = () => {};`),
  "@/log/appLog": stubModule(`export const appLog = () => {};`),
  "@/motion/listPicture": stubModule(`
    const picture = (${shared}.picture ??= { did: [] });
    export const listPicture = () => ({
      cover: () => { picture.did.push("cover"); return new Promise(done => { picture.taken = done; }); },
      fade: () => { picture.did.push("fade"); return new Promise(done => { picture.faded = done; }); },
      drop: () => void picture.did.push("drop"),
    });
  `),
  "@/motion/HeldScrollLock": stubModule(`import { createElement } from ${react};
     export const heldAnimatedListScroll = (props) => createElement("scroll", props);`),
  "@/perf/perf": stubModule(`
      export const useRenderCount = name => {
        if (name === "UpNextList") ${shared}.listRenders++;
      };
      export const usePerfVisible = () => {}, perfCount = () => {};
    `),
  "@/theme/useThemeColor": stubModule(`export const useThemeColor = () => "#888888";`),
  "@/catalog/CatalogLine": stubModule(`
      import { createElement } from ${react};
      export const CatalogLine = (props) => createElement("catalogLine", props);
      // As the real one draws it: a header catalog line (pinned in catalog/sectionHead.test.ts).
      export const SectionHead = ({ label }) =>
        createElement("catalogLine", { header: true, children: label });
      export const SECTION_HEAD = 64;
    `),
  "@/catalog/Hairline": stubModule(nothing("Hairline")),
  "@/catalog/Skeletons": stubModule('export const TrackSkeletons = "skeletons";'),
  "@/components/RecommendationsFailed": stubModule(nothing("RecommendationsFailed")),
  "@/components/IconButton": stubModule(`
      import { createElement } from ${react};
      export const IconButton = (props) => createElement("iconButton", props);
    `),
  "@/components/TextButton": stubModule(`
      import { createElement } from ${react};
      export const TextButton = (props) => createElement("textButton", props);
    `),
  "@/components/FloatingPill": stubModule(
    `${nothing("FloatingPillLook")} export const FLOATING_PILL_ROOM = 64;`,
  ),
  "./Background": stubModule(
    `export const Background = ({ colors }) => { (${shared}.grounds ??= []).push(colors); return null; };`,
  ),
  "./ShuffleMenu": stubModule("export const useShuffleControl = () => ({});"),
  "@/catalog/Artwork": stubModule('export const Artwork = "artwork";'),
  "@/catalog/MemberCircle": stubModule(nothing("MemberCircle")),
  "@/motion/Press": stubModule('export const Press = "press";'),
  "./playerMorph": stubModule(
    `import { createContext } from ${react};
     export const TurnedPart = ({ children }) => children;
     export const PagesTurned = createContext({ get: () => 1 });`,
  ),
  "./playingAdder": stubModule("export const usePlayingAdder = () => undefined;"),
});

/** A queue of ten songs, "k0" to "k9", playing the one at [index]. */
const queueAt = (index: number, keys = [...Array(10).keys()].map((n) => `k${n}`)): QueueState => ({
  context: { kind: "album", id: "1" },
  entries: keys.map((key, contextIndex) => ({ key, trackId: `t${key.slice(1)}`, contextIndex })),
  index,
  shuffle: false,
  repeat: "off",
  nextKey: 10,
});

const show = (state: QueueState) => {
  scope().queue.state = state;
  for (const listener of scope().queue.listeners) listener();
};

test("a new song takes the Queue's header without replacing the player button", async () => {
  const header = (id: string) =>
    createElement(QueueHeader, {
      item: { id, title: id } as never,
      onShowPlayer: () => {},
      visible: true,
    });
  let renderer!: ReactTestRenderer;
  await act(() => {
    renderer = create(header("a"));
  });
  try {
    const press = renderer.root.findByType("press" as never);
    await act(() => renderer.update(header("b")));
    assert.equal(press, renderer.root.findByType("press" as never));
    assert.match(JSON.stringify(renderer.toJSON()), /"b"/);
  } finally {
    await act(() => renderer.unmount());
  }
});

test("the shuffle button's ink turns with no fade of its own to wait for (#3358)", async () => {
  const keys: unknown[] = [];
  const header = (id: string) =>
    createElement(QueueHeader, { item: { id } as never, onShowPlayer: () => {}, visible: true });
  let renderer!: ReactTestRenderer;
  await act(() => {
    renderer = create(header("a"));
  });
  try {
    for (const on of [false, true]) {
      scope().shuffle = on;
      await act(() => renderer.update(header("a")));
      const [{ tone, renderIcon }] = renderer.root
        .findAll((node) => node.props.onPress && node.props.tone)
        .map((node) => node.props) as [
        { tone: string; renderIcon: (color: string) => { props: { swapKey?: string } } },
      ];
      keys.push([tone, renderIcon(on ? "#fff" : "#888").props.swapKey]);
    }
    assert.deepEqual(keys, [
      ["secondary", "shuffle"],
      ["accent", "shuffle"],
    ]);
  } finally {
    scope().shuffle = undefined!;
    await act(() => renderer.unmount());
  }
});

/**
 * Frames on demand: Up Next mounts its rows a few a frame, so a test runs the frames itself.
 */
let waiting: FrameRequestCallback[] = [];
globalThis.requestAnimationFrame = (callback) => waiting.push(callback);
globalThis.cancelAnimationFrame = (id: number | null | undefined) => {
  if (id != null) waiting[id - 1] = () => {};
};
const nextFrame = async () => {
  const due = waiting;
  waiting = [];
  await act(() => due.forEach((callback) => callback(0)));
};
/** Runs frames until Up Next has nothing left to mount. */
const drawAll = async () => {
  while (waiting.length > 0) await nextFrame();
};
const listRows = () => (scope().list?.data as unknown[] | undefined)?.length ?? 0;

test("Queue opening leaves distant drag keys alone and a repeat change or same pane skips the list", async () => {
  const queue = queueAt(
    2,
    Array.from({ length: 100 }, (_, index) => `k${index}`),
  );
  let reads = 0;
  Object.defineProperty(queue.entries.at(-1)!, "key", {
    get: () => {
      reads++;
      return "k99";
    },
  });
  show(queue);
  scope().listRenders = 0;
  const props = { bottomInset: 0, ground: {} as never, paneTop: 0 };
  let renderer: ReactTestRenderer | undefined;
  try {
    await act(() => {
      renderer = create(createElement(UpNextList, props));
    });
    assert.equal(listRows(), 8, "History and the bar precede four upcoming songs");
    assert.equal(reads, 0, "no drag keys outside the opening window");
    const before = scope().listRenders;
    const data = scope().list?.data;
    await act(() => renderer?.update(createElement(UpNextList, props)));
    await act(() => show({ ...queue, repeat: "one" }));
    assert.equal(scope().listRenders, before);
    assert.equal(scope().list?.data, data);
    await drawAll();
    assert.ok(reads > 0, "the last row can be dragged once mounted");
    assert.equal(listRows(), 101);
  } finally {
    await act(() => renderer?.unmount());
    scope().rows = [];
  }
});

const rowsFor = async (change: () => void): Promise<string[]> => {
  scope().rows = [];
  await act(change);
  await turned();
  return scope().rows.toSorted();
};

test("a position change re-renders only the Queue rows whose state changed (#1441)", async () => {
  show(queueAt(0));
  let renderer: ReactTestRenderer | undefined;
  await act(() => {
    renderer = create(
      createElement(UpNextList, { bottomInset: 0, ground: {} as never, paneTop: 0 }),
    );
  });
  try {
    await drawAll();
    assert.equal(scope().rows.length, 9, "Up Next's nine rows drew");

    // The next song plays: every Up Next row moves up a place.
    const next = await rowsFor(() => show(queueAt(1)));
    console.log(`[1441] next song, 9 Up Next rows: rows ${JSON.stringify(next)}`);
    assert.deepEqual(
      next,
      ["k0", "k2"],
      "the song that played goes to History, the new first row loses Move Up, the rest keep their render",
    );

    // A song in the middle of Up Next is removed: the rows after it move up a place.
    const removed = await rowsFor(() =>
      show(queueAt(1, ["k0", "k1", "k2", "k3", "k5", "k6", "k7", "k8", "k9"])),
    );
    console.log(`[1441] k4 removed: rows ${JSON.stringify(removed)}`);
    assert.deepEqual(removed, [], "no row shows anything new");

    // The last song moves to the top of Up Next: it gains Move Up and loses Move Down,
    // the old first row gains Move Up, and the new last row loses Move Down.
    const moved = await rowsFor(() =>
      show(queueAt(1, ["k0", "k1", "k9", "k2", "k3", "k5", "k6", "k7", "k8"])),
    );
    console.log(`[1441] k9 moved to the top: rows ${JSON.stringify(moved)}`);
    assert.deepEqual(moved, ["k2", "k8", "k9"]);

    // k5 last rendered fourth in Up Next and is fourth again (index 3) after two moves it
    // didn't render for: the drag knows it there. Lifted from index 3, its row sits under the
    // finger (no shift) only if the drag placed it at 3.
    const row = renderer!.root.find(
      (node) => (node.props as { shown?: { rowKey?: string } }).shown?.rowKey === "k5",
    );
    const { drag } = row.props as {
      drag: { begin: (key: string, index: number, base: number) => void };
    };
    await act(() => drag.begin("k5", 3, 0));
    const rowView = row.findByType("view" as never);
    const [[, style]] = rowView.props.style as [
      [unknown, { transform: { translateY: number }[] }],
      unknown,
    ];
    assert.equal(style.transform[0]!.translateY, 0, "the row's place followed the queue");
  } finally {
    await act(() => renderer?.unmount());
  }
});

/** Runs what waits for the UI thread, and what that sends there in turn. */
const runUI = () =>
  act(async () => {
    while (scope().ui!.length > 0) scope().ui!.shift()!();
  });

const KEYS = [...Array(10).keys()].map(String);
const without = (...gone: string[]) => KEYS.filter((key) => !gone.includes(key));
const pane = (visible: boolean) =>
  createElement(UpNextList, { bottomInset: 0, ground: {} as never, paneTop: 0, visible });

test("whatever takes a row's place changes the list under a picture, and nothing else moves in it (#3358)", async () => {
  const playing = (index: number, keys = KEYS) => queueAt(index, keys);
  const cases = [
    { name: "Next, or a song that ends", from: playing(1), to: playing(2) },
    { name: "the first Next of a queue", from: playing(0), to: playing(1) },
    { name: "a tap four songs down", from: playing(1), to: playing(5) },
    { name: "the same with no History yet", from: playing(0), to: playing(4) },
    { name: "Previous", from: playing(5), to: playing(4) },
    { name: "a tap in History", from: playing(5), to: playing(1) },
    { name: "a removal", from: playing(1), to: playing(1, without("4")) },
    { name: "several removed", from: playing(1), to: playing(1, without("3", "6", "7")) },
    { name: "Undo", from: playing(1, without("4")), to: playing(1) },
    { name: "Clear", from: playing(1), to: playing(1, ["0", "1"]) },
  ];
  const songs = ({ entries, index }: QueueState) => entries.slice(index + 1).map(({ key }) => key);
  for (const { name, from, to } of cases) {
    const renderer = await drawQueue(from);
    const { did } = scope().picture!;
    did.length = 0;
    try {
      const start = scope().list!.initialScrollOffset as number;
      // Android can leave it a hair off.
      scope().scroll!.set(start - 1.2);
      scope().left = [];
      scope().enters = [];
      scope().ui = [];
      await act(() => show(to));
      assert.deepEqual(did, ["cover"], name);
      assert.deepEqual(drawnSongs(), songs(from), `${name}: as it was until the picture stands`);
      await pictured(true);
      assert.deepEqual(drawnSongs(), songs(from), `${name}: and the rows are told to hold still`);
      await runUI();
      assert.equal(drawnSongs()[0], songs(to)[0], name);
      const shift = scope().list!.itemLayoutAnimation as (frame: object) => { animations: object };
      assert.deepEqual(shift(MOVED).animations, {}, `${name}: no row moves`);
      assert.deepEqual(
        scope().left!.filter(([, fades]) => fades),
        [],
        `${name}: no old row stands over a new one`,
      );
      assert.deepEqual(scope().enters, [], `${name}: none comes in by itself`);
      if (from.index !== to.index)
        assert.equal(scope().scroll!.get(), scope().list!.initialScrollOffset, `${name}: in place`);
      assert.deepEqual(did, ["cover"], `${name}: whole until they are drawn`);
      await drawAll();
      assert.deepEqual(did, ["cover", "fade"], name);
      assert.deepEqual(drawnSongs(), songs(to), name);
      await faded();
      await runUI();
      assert.deepEqual(free(renderer), [true, true], `${name}: the next tap has the new rows`);
    } finally {
      scope().ui = scope().left = scope().enters = undefined!;
      await act(() => renderer.unmount());
    }
  }
});

/** A row that goes from one place in sight to another. */
const MOVED = {
  currentOriginY: 176,
  targetOriginY: 120,
  currentGlobalOriginY: 320,
  targetGlobalOriginY: 264,
  windowHeight: 800,
  currentHeight: 56,
  targetHeight: 56,
};

test("a second Next has the list go straight to its song, whatever the first had come to (#3358)", async () => {
  for (const at of ["taken", "faded"]) {
    const renderer = await drawQueue(queueAt(1));
    const { did } = scope().picture!;
    did.length = 0;
    try {
      await act(() => show(queueAt(2)));
      const first = scope().picture!.taken!;
      if (at === "faded") {
        await pictured(true);
        await drawAll();
      }
      await act(() => show(queueAt(3)));
      await act(async () => first(true));
      assert.equal(drawnSongs()[0], at === "taken" ? "k2" : "k3", "whole as it was, till covered");
      await pictured(true);
      assert.equal(drawnSongs()[0], "k4");
      await drawAll();
      assert.equal(did.at(-1), "fade");
      await faded();
      assert.deepEqual(free(renderer), [true, true]);
    } finally {
      await act(() => renderer.unmount());
    }
  }
});

test("a second Next before the first's rows are drawn keeps the picture whole for its own (#3358)", async () => {
  const renderer = await drawQueue(queueAt(1));
  const { did } = scope().picture!;
  did.length = 0;
  try {
    await act(() => show(queueAt(2)));
    await pictured(true);
    await act(() => show(queueAt(3)));
    await drawAll();
    assert.deepEqual(did, ["cover", "cover"], "no fade: the next rows and jump come under it");
    await pictured(true);
    assert.equal(drawnSongs()[0], "k4");
    await drawAll();
    assert.deepEqual(did, ["cover", "cover", "fade"]);
    await faded();
    assert.deepEqual(free(renderer), [true, true]);
  } finally {
    await act(() => renderer.unmount());
  }
});

test("Nexts that land mid-fade share one turn, straight to the last song (#3358)", async () => {
  const renderer = await drawQueue(queueAt(1));
  const { did } = scope().picture!;
  did.length = 0;
  try {
    await act(() => show(queueAt(2)));
    await pictured(true);
    await drawAll();
    assert.deepEqual(did, ["cover", "fade"]);
    const shown = scope().list!.data;
    const waits: ((covered: boolean) => void)[] = [];
    for (const at of [3, 4, 5]) {
      await act(() => show(queueAt(at)));
      waits.push(scope().picture!.taken!);
      assert.equal(scope().list!.data, shown, "nothing changes under the fade");
    }
    await faded();
    assert.equal(scope().list!.data, shown, "nor before the next picture stands");
    await act(async () => waits.forEach((taken) => taken(true)));
    assert.equal(drawnSongs()[0], "k6");
    await drawAll();
    assert.equal(did.filter((each) => each === "fade").length, 2, "one fade for the three");
    await faded();
    assert.deepEqual(free(renderer), [true, true]);
  } finally {
    await act(() => renderer.unmount());
  }
});

test("out of sight or with Remove animations, a change takes no picture (#3358)", async () => {
  for (const reduced of [false, true]) {
    const renderer = await drawQueue(queueAt(1));
    const { did } = scope().picture!;
    try {
      scope().reduced = reduced;
      await act(() => renderer.update(pane(reduced)));
      did.length = 0;
      await act(() => show(queueAt(2)));
      assert.equal(drawnSongs()[0], "k3");
      await act(() => show(queueAt(2, ["k0", "k1", "k2", "k4"])));
      assert.deepEqual(drawnSongs(), ["k4"]);
      assert.deepEqual(did, []);
    } finally {
      scope().reduced = false;
      await act(() => renderer.unmount());
    }
  }
});

test("a song that ends lets go of neither a dragged row nor a scroll down the list (#3358)", async () => {
  type Drag = { begin: (key: string, at: number, base: number) => void };
  const renderer = await drawQueue(queueAt(1));
  const { did } = scope().picture!;
  const next = async (index: number) => {
    did.length = 0;
    await act(() => show(queueAt(index)));
    await drawAll();
    assert.equal(drawnSongs()[0], `k${index + 1}`);
    assert.deepEqual([did, free(renderer)[0]], [[], true]);
  };
  try {
    const start = scope().list!.initialScrollOffset as number;
    scope().scroll!.set(start + 56);
    await next(2);
    assert.equal(scope().scroll!.get(), start + 56, "the rows in sight stay where they are");
    scope().scroll!.set(start + 56);
    const row = renderer.root.find(
      (node) => (node.props as { shown?: { rowKey?: string } }).shown?.rowKey === "k5",
    );
    await act(() => (row.props as { drag: Drag }).drag.begin("k5", 2, 0));
    did.length = 0;
    await act(() => show(queueAt(3)));
    await drawAll();
    assert.deepEqual([did, drawnSongs()[0]], [[], "k4"]);
  } finally {
    await act(() => renderer.unmount());
  }
});

test("Up Next shows from its start: the list keeps no visible-content anchor (#1488)", async () => {
  // Legend List's default anchor (Android's maintainVisibleContentPosition) kept the end of a
  // long Up Next in place when the Queue first showed, so the list jumped to its last rows and
  // drew every row twice.
  show(queueAt(0));
  let renderer: ReactTestRenderer | undefined;
  await act(() => {
    renderer = create(
      createElement(UpNextList, { bottomInset: 0, ground: {} as never, paneTop: 0 }),
    );
  });
  try {
    assert.equal(scope().list?.maintainVisibleContentPosition, false);
  } finally {
    await act(() => renderer?.unmount());
  }
});

test("a long Up Next shows its first rows at once, then a few more a frame until it's whole (#1488)", async () => {
  // Mounting a screenful of song rows in one task blocked JS for 115 ms as the Queue showed.
  const keys = [...Array(60).keys()].map((n) => `k${n}`);
  show(queueAt(0, keys));
  let renderer: ReactTestRenderer | undefined;
  await act(() => {
    renderer = create(
      createElement(UpNextList, { bottomInset: 0, ground: {} as never, paneTop: 0 }),
    );
  });
  try {
    const seen = [listRows()];
    while (waiting.length > 0) {
      await nextFrame();
      seen.push(listRows());
    }
    console.log(`[1488] list rows per frame: ${JSON.stringify(seen)}`);
    assert.equal(seen[0], 5, "the first showing draws the bar and four songs");
    // Past a screenful, the rest join at once: the list mounts none of them below the screen.
    for (let at = 1; at < seen.length && seen[at]! < 60; at++)
      assert.ok(seen[at]! - seen[at - 1]! <= 4, "each frame adds at most four songs");
    assert.equal(seen.at(-1), 60, "every row of Up Next ends up in the list");
  } finally {
    await act(() => renderer?.unmount());
  }
});

/** Whether the row offers its X and grip. A boolean: a failing assert on the element prints a tree. */
const offersButtons = (key: string): boolean => {
  const accessory = scope().props![key]!.accessory as
    { props: { at: { shown: boolean } } } | null | undefined;
  return accessory?.props.at.shown ?? false;
};

test("Select on an Up Next row's menu checks it; then taps check rows, and no row offers X or a grip", async () => {
  show(queueAt(0));
  let renderer: ReactTestRenderer | undefined;
  await act(() => {
    renderer = create(
      createElement(UpNextList, { bottomInset: 0, ground: {} as never, paneTop: 0 }),
    );
  });
  try {
    await drawAll();
    const row = (key: string) => scope().props![key]!;
    assert.equal(offersButtons("k2"), true, "outside selection, a row has its X and grip");

    scope().played = [];
    interactionCounter.take();
    (row("k3").onPress as (key: string) => void)("k3");
    assert.deepEqual(scope().played, ["k3"], "a tap plays the song");
    assert.deepEqual(
      interactionCounter.take().map(({ kind, count }) => [kind, count]),
      [["songTap", 1]],
    );

    scope().menu = undefined;
    (row("k2").onLongPress as (key: string) => void)("k2");
    const onSelect = scope().menu?.onSelect;
    assert.ok(onSelect !== undefined, "an Up Next row's menu offers Select");
    await act(() => onSelect());
    assert.equal(row("k2").selecting, true);
    assert.equal(row("k2").checked, true);
    assert.equal(row("k3").checked, false);
    assert.equal(offersButtons("k2"), false, "its X and grip leave");
    assert.equal(offersButtons("k3"), false);
    assert.equal(row("k3").accessoryWidth, 0, "and the title takes their place");

    scope().played = [];
    await act(() => (row("k3").onPress as (key: string) => void)("k3"));
    assert.equal(row("k3").checked, true, "a tap checks the row");
    assert.deepEqual(scope().played, [], "and plays nothing");
    assert.deepEqual(interactionCounter.take(), [], "nor is it a song tap");
    const content = scope().list?.contentContainerStyle as { paddingBottom: number } | undefined;
    assert.ok((content?.paddingBottom ?? 0) >= 64, "the last rows clear the selection bar");
  } finally {
    await act(() => renderer?.unmount());
  }
});

test("Select on a History row's menu checks it; then taps check History rows, and the two lists don't mix", async () => {
  // Playing k3: History holds k0 to k2, Up Next k4 to k9.
  show(queueAt(3));
  let renderer: ReactTestRenderer | undefined;
  await act(() => {
    renderer = create(
      createElement(UpNextList, { bottomInset: 0, ground: {} as never, paneTop: 0 }),
    );
  });
  try {
    await drawAll();
    const row = (key: string) => scope().props![key]!;
    const press = (key: string) => act(() => (row(key).onPress as (key: string) => void)(key));

    scope().menu = undefined;
    (row("k1").onLongPress as (key: string) => void)("k1");
    const onSelect = scope().menu?.onSelect;
    assert.ok(onSelect !== undefined, "a History row's menu offers Select");
    await act(() => onSelect());
    assert.equal(row("k1").selecting, true);
    assert.equal(row("k1").checked, true);
    assert.equal(row("k0").checked, false);
    assert.equal(
      row("k1").extraActions,
      undefined,
      "a checking row offers no screen-reader actions",
    );
    assert.notEqual(row("k4").selecting, true, "Up Next isn't selecting");

    scope().played = [];
    await press("k0");
    assert.equal(row("k0").checked, true, "a tap checks a History row");
    await press("k4");
    assert.notEqual(row("k4").checked, true, "an Up Next row doesn't join History's selection");
    assert.deepEqual(scope().played, [], "and no tap plays");
    const content = scope().list?.contentContainerStyle as { paddingBottom: number } | undefined;
    assert.ok((content?.paddingBottom ?? 0) >= 64, "the last rows clear the selection bar");

    // Select on an Up Next row starts Up Next's selection, which ends History's.
    (row("k5").onLongPress as (key: string) => void)("k5");
    await act(() => scope().menu!.onSelect!());
    assert.equal(row("k5").checked, true);
    assert.notEqual(row("k0").selecting, true, "History left selection");
    await press("k1");
    assert.notEqual(row("k1").checked, true, "a History row doesn't join Up Next's selection");
    assert.deepEqual(scope().played, []);

    // Done: a History tap replays again.
    await press("k5");
    await press("k1");
    assert.deepEqual(scope().played, ["k1"], "outside selection, a History tap replays it");
  } finally {
    await act(() => renderer?.unmount());
  }
});

/** The bar's target as Now Playing's selection chrome reads it. */
const bar: { target: { items: { playlistItem?: unknown }[] } | null } = { target: null };
const BarProbe = () => {
  const target = useSelectedTarget() as typeof bar.target;
  useEffect(() => {
    bar.target = target;
  });
  return null;
};

test("Up Next and History rows from the playlist playing carry their own entry, for Remove from Playlist", async () => {
  // Playlist 7 plays k0 to k9; k6 was added with Play Next, so it has no entry of the playlist.
  const playing = queueAt(3);
  show({
    ...playing,
    context: { kind: "playlist", id: "7" },
    entries: playing.entries.map((entry, n) => (n === 6 ? entry : { ...entry, itemId: 100 + n })),
  });
  let renderer: ReactTestRenderer | undefined;
  await act(() => {
    renderer = create(
      createElement(
        "view",
        null,
        createElement(UpNextList, { bottomInset: 0, ground: {} as never, paneTop: 0 }),
        createElement(BarProbe),
      ),
    );
  });
  try {
    await drawAll();
    const row = (key: string) => scope().props![key]!;
    const menuOf = (key: string) => {
      scope().menu = undefined;
      (row(key).onLongPress as (key: string) => void)(key);
      return scope().menu!;
    };
    assert.deepEqual(menuOf("k5").playlistItem, { playlistId: 7, itemId: 105 }, "an Up Next row");
    assert.deepEqual(menuOf("k1").playlistItem, { playlistId: 7, itemId: 101 }, "a History row");
    assert.equal(menuOf("k6").playlistItem, undefined, "a row that came another way");

    // Up Next's checked rows each carry their own entry; one that came another way has none.
    await act(() => menuOf("k4").onSelect!());
    await act(() => (row("k5").onPress as (key: string) => void)("k5"));
    assert.deepEqual(
      bar.target?.items.map((item) => item.playlistItem),
      [
        { playlistId: 7, itemId: 104 },
        { playlistId: 7, itemId: 105 },
      ],
    );
    await act(() => (row("k6").onPress as (key: string) => void)("k6"));
    assert.equal(bar.target?.items[2]?.playlistItem, undefined);

    // History's checked rows too.
    await act(() => menuOf("k0").onSelect!());
    await act(() => (row("k2").onPress as (key: string) => void)("k2"));
    assert.deepEqual(
      bar.target?.items.map((item) => item.playlistItem),
      [
        { playlistId: 7, itemId: 100 },
        { playlistId: 7, itemId: 102 },
      ],
    );
  } finally {
    await act(() => renderer?.unmount());
  }
});

test("Up Next playing a collaborative playlist keeps an adder cell on every row, and says who added each song", async () => {
  // Playlist 7 plays k3; Ana added k5, and k6 came with Play Next, so it shows no one.
  const playing = queueAt(3);
  show({ ...playing, context: { kind: "playlist", id: "7" } });
  scope().adders = {
    reserved: true,
    byKey: new Map([["k5", { initial: "A", name: "Ana Souza", photoUrl: "https://a/ana.jpg" }]]),
  };
  let renderer: ReactTestRenderer | undefined;
  await act(() => {
    renderer = create(
      createElement(UpNextList, { bottomInset: 0, ground: {} as never, paneTop: 0 }),
    );
  });
  try {
    await drawAll();
    const row = (key: string) => scope().props![key]!;
    assert.equal(row("k5").addedByInitial, "A");
    assert.equal(row("k5").addedByPhotoUrl, "https://a/ana.jpg");
    assert.equal(row("k5").accessibilityLabel, "Song, , Added by Ana Souza");
    assert.equal(row("k5").reservesAddedBy, true);
    assert.equal(row("k6").addedByInitial, undefined, "a song lined up by hand shows no one");
    assert.equal(row("k6").accessibilityLabel, "Song, ");
    assert.equal(row("k6").reservesAddedBy, true, "its cell stays, so the rows line up");
    assert.equal(row("k1").reservesAddedBy, undefined, "History has no X and no adder cell");

    // Another queue: no row keeps the cell.
    scope().adders = undefined;
    await act(() => show(queueAt(3)));
    assert.equal(row("k5").addedByInitial, undefined);
    assert.equal(row("k5").reservesAddedBy, false);
    assert.equal(row("k5").accessibilityLabel, "Song, ");
  } finally {
    scope().adders = undefined;
    await act(() => renderer?.unmount());
  }
});

test("adders read after Up Next drew show on the rows already drawn (#2120)", async () => {
  // Playlist 7 plays k3; the Queue opens before its adders are read.
  const playing = queueAt(3);
  show({ ...playing, context: { kind: "playlist", id: "7" } });
  let renderer: ReactTestRenderer | undefined;
  await act(() => {
    renderer = create(
      createElement(UpNextList, { bottomInset: 0, ground: {} as never, paneTop: 0 }),
    );
  });
  try {
    await drawAll();
    const row = (key: string) => scope().props![key]!;
    assert.equal(row("k5").addedByInitial, undefined, "no adder read yet");

    // The read lands: Ana added k5, and k6 came with Play Next.
    await act(() => {
      scope().adders = {
        reserved: true,
        byKey: new Map([
          ["k5", { initial: "A", name: "Ana Souza", photoUrl: "https://a/ana.jpg" }],
        ]),
      };
      for (const listener of scope().adderListeners ?? []) listener();
    });
    assert.equal(row("k5").addedByInitial, "A", "the row already drawn shows who added it");
    assert.equal(row("k5").addedByPhotoUrl, "https://a/ana.jpg");
    assert.equal(row("k5").reservesAddedBy, true);
    assert.equal(row("k6").addedByInitial, undefined, "a song lined up by hand shows no one");
    assert.equal(row("k6").reservesAddedBy, true, "and keeps its cell");
  } finally {
    scope().adders = undefined;
    await act(() => renderer?.unmount());
  }
});

test("while either list selects, no row of either list offers X, a grip or screen-reader moves", async () => {
  // Playing k3: History holds k0 to k2, Up Next k4 to k9.
  show(queueAt(3));
  let renderer: ReactTestRenderer | undefined;
  await act(() => {
    renderer = create(
      createElement(UpNextList, { bottomInset: 0, ground: {} as never, paneTop: 0 }),
    );
  });
  try {
    await drawAll();
    const row = (key: string) => scope().props![key]!;
    const select = async (key: string) => {
      scope().menu = undefined;
      (row(key).onLongPress as (key: string) => void)(key);
      await act(() => scope().menu!.onSelect!());
    };
    assert.notEqual(row("k1").extraActions, undefined, "outside selection, History has its moves");

    await select("k1");
    assert.equal(offersButtons("k5"), false, "History selecting: Up Next has no X or grip");
    assert.equal(row("k5").extraActions, undefined, "nor screen-reader moves");

    await select("k5");
    assert.equal(offersButtons("k5"), false);
    assert.equal(row("k1").extraActions, undefined, "Up Next selecting: History has no moves");
  } finally {
    await act(() => renderer?.unmount());
  }
});

test("a checked Library song whose row isn't found, or whose read fails, leaves the rest a target", async () => {
  // Up Next holds Library songs 11 to 13, then an unsearched k4; song 12's row is gone.
  show({
    ...queueAt(0),
    entries: ["k0", "k1", "k2", "k3", "k4"].map((key, contextIndex) => ({
      key,
      trackId:
        contextIndex === 0 || contextIndex === 4 ? `t${contextIndex}` : String(10 + contextIndex),
      contextIndex,
    })),
  });
  let fail = false;
  scope().songs = async (ids) => {
    if (fail) throw new Error("read failed");
    return ids.filter((id) => id !== 12).map((id) => ({ id }));
  };
  let renderer: ReactTestRenderer | undefined;
  await act(() => {
    renderer = create(
      createElement(
        "view",
        null,
        createElement(UpNextList, { bottomInset: 0, ground: {} as never, paneTop: 0 }),
        createElement(BarProbe),
      ),
    );
  });
  try {
    await drawAll();
    const row = (key: string) => scope().props![key]!;
    const songs = () =>
      bar.target?.items.map((item) => (item as { song?: { id: number } }).song?.id) ?? null;
    scope().menu = undefined;
    (row("k1").onLongPress as (key: string) => void)("k1");
    await act(() => scope().menu!.onSelect!());
    await act(() => (row("k2").onPress as (key: string) => void)("k2"));
    await act(() => (row("k3").onPress as (key: string) => void)("k3"));
    assert.deepEqual(songs(), [11, 13], "the missing song is left out once the read settled");

    // Done; then a read that fails leaves its songs out, and the bar acts on what's left.
    for (const key of ["k1", "k2", "k3"]) {
      await act(() => (row(key).onPress as (key: string) => void)(key));
    }
    assert.notEqual(row("k1").selecting, true, "selection ended");
    fail = true;
    scope().menu = undefined;
    (row("k1").onLongPress as (key: string) => void)("k1");
    await act(() => scope().menu!.onSelect!());
    await act(() => (row("k4").onPress as (key: string) => void)("k4"));
    assert.deepEqual(songs(), [undefined], "the unsearched k4 alone; song 11's read failed");
  } finally {
    scope().songs = undefined;
    await act(() => renderer?.unmount());
  }
});

test("Up Next's header offers Clear while Up Next holds songs, but not while selecting", async () => {
  show(queueAt(3));
  let renderer: ReactTestRenderer | undefined;
  await act(() => {
    renderer = create(
      createElement(UpNextList, { bottomInset: 0, ground: {} as never, paneTop: 0 }),
    );
  });
  try {
    await drawAll();
    const clears = () =>
      renderer!.root.findAll(
        (node) => (node.type as unknown) === "textButton" && node.props.label === "Clear",
      );
    assert.equal(clears().length, 1, "Clear shows over Up Next's songs");
    assert.equal(clears()[0]!.props.accessibilityLabel, "Clear Up Next");
    scope().cleared = 0;
    await act(() => (clears()[0]!.props.onPress as () => void)());
    assert.equal(scope().cleared, 1, "a tap clears Up Next");

    const row = (key: string) => scope().props![key]!;
    scope().menu = undefined;
    (row("k5").onLongPress as (key: string) => void)("k5");
    await act(() => scope().menu!.onSelect!());
    assert.equal(clears().length, 0, "selecting, Clear hides");
    await act(() => (row("k5").onPress as (key: string) => void)("k5"));

    await act(() => show(queueAt(9)));
    await pictured(true);
    assert.equal(clears().length, 0, "an empty Up Next offers no Clear");
  } finally {
    await act(() => renderer?.unmount());
  }
});

test("the Queue's heads are labels: History and Up next are headings 8dp over their rows, Clear in the secondary tone", async () => {
  show(queueAt(3));
  let renderer: ReactTestRenderer | undefined;
  await act(() => {
    renderer = create(
      createElement(UpNextList, { bottomInset: 0, ground: {} as never, paneTop: 0 }),
    );
  });
  try {
    await drawAll();
    const head = (label: string) =>
      renderer!.root.find(
        (node) => (node.type as unknown) === "catalogLine" && node.props.children === label,
      );
    assert.equal(head("History").props.header, true, "History is a TalkBack heading");
    assert.equal(head("Up next").props.header, true, "Up next is a TalkBack heading");

    // 40dp between sections, the 16dp catalog line, 8dp over its group.
    const size = scope().list!.getFixedItemSize as (row: { kind: string }) => number;
    assert.equal(size({ kind: "historyHead" }), 64);
    assert.equal(size({ kind: "bar" }), 64);

    const clear = renderer!.root.find(
      (node) => (node.type as unknown) === "textButton" && node.props.label === "Clear",
    );
    assert.equal(clear.props.tone, "secondary", "the head leads, not Clear");
  } finally {
    await act(() => renderer?.unmount());
  }
});

test("a prepared Queue has a viewport of usable rows before activation and defers the tail", async () => {
  show(
    queueAt(
      0,
      Array.from({ length: 100 }, (_, n) => "k" + n),
    ),
  );
  const ground = {} as never;
  const pane = (active: boolean) =>
    createElement(UpNextList, { bottomInset: 0, ground, paneTop: 0, active });
  let renderer: ReactTestRenderer | undefined;
  await act(() => {
    renderer = create(pane(false));
  });
  try {
    await drawAll();
    assert.ok(listRows() > 5 && listRows() < 100);
    await act(() => renderer?.update(pane(true)));
    await drawAll();
    assert.equal(listRows(), 100);
  } finally {
    await act(() => renderer?.unmount());
  }
});

test("leaving a warm Queue ends Up Next and History selection even while the pages turn", async () => {
  show(queueAt(3));
  const ground = {} as never;
  const related = {};
  const pane = (visible: boolean) =>
    createElement(UpNextList, {
      bottomInset: 0,
      ground,
      paneTop: 0,
      active: true,
      visible,
    });
  let renderer: ReactTestRenderer | undefined;
  await act(() => {
    renderer = create(pane(true));
  });
  try {
    await drawAll();
    for (const key of ["k4", "k1"]) {
      await act(() => renderer?.update(pane(true)));
      scope().menu = undefined;
      (scope().props![key]!.onLongPress as (key: string) => void)(key);
      const select = scope().menu?.onSelect;
      assert.ok(select);
      await act(() => select());
      assert.ok(currentSelection().keys.has(key));
      await act(() => renderer?.update(pane(false)));
      assert.equal(currentSelection().keys.size, 0);
    }
    await act(() => renderer?.update(pane(true)));
    await act(() => {
      startSelection(
        related,
        { items: () => ["song"], keyOf: (key) => key, target: () => null },
        "song",
        "nowPlaying",
      );
      renderer?.update(pane(false));
    });
    assert.ok(currentSelection().keys.has("song"), "Related keeps its own selection");
  } finally {
    await act(() => endSelectionOf(related));
    await act(() => renderer?.unmount());
  }
});

test("Queue rows, their list slots and where it opens share one height at font scale 2 (#2637)", async () => {
  const phone = globalThis as { waveFontScale?: number };
  phone.waveFontScale = 2;
  show(queueAt(3));
  let renderer: ReactTestRenderer | undefined;
  try {
    await act(() => {
      renderer = create(
        createElement(UpNextList, { bottomInset: 0, ground: {} as never, paneTop: 0 }),
      );
    });
    await drawAll();
    const list = scope().list!;
    const size = list.getFixedItemSize as (row: { kind: string }) => number;
    assert.equal(size({ kind: "upNext" }), 100);
    assert.equal(size({ kind: "history" }), 100);
    assert.equal(list.initialScrollOffset, 64 + 3 * 100, "it opens past History as drawn");
    const drawn = renderer!.root.findAll(
      (node) =>
        typeof node.type === "string" &&
        Array.isArray(node.props.style) &&
        node.props.style[0]?.[0]?.opacity === 1,
    );
    assert.equal(drawn.length, 6, "one box for each Up Next row");
    for (const row of drawn) assert.equal(row.props.style[0][0].height, 100);
  } finally {
    delete phone.waveFontScale;
    await act(() => renderer?.unmount());
  }
});

test("the Queue's first showing can scroll to where it opens, before its height is known (#2755)", async () => {
  // Android stops a scroll at the content's end. Only four songs of Up Next are drawn in the first
  // frame: without the room under them the list opened up in History, and stayed there.
  show(
    queueAt(
      30,
      Array.from({ length: 60 }, (_, index) => `k${index}`),
    ),
  );
  let renderer: ReactTestRenderer | undefined;
  try {
    await act(() => {
      renderer = create(
        createElement(UpNextList, { bottomInset: 0, ground: {} as never, paneTop: 0 }),
      );
    });
    const list = scope().list!;
    const size = list.getFixedItemSize as (row: unknown) => number;
    const rows = (list.data as unknown[]).reduce<number>((sum, row) => sum + size(row), 0);
    const { minHeight } = (list.ListFooterComponent as { props: { style: { minHeight: number } } })
      .props.style;
    const { paddingBottom, minHeight: floor = 0 } = list.contentContainerStyle as {
      paddingBottom: number;
      minHeight?: number;
    };
    const window = 800;
    // The room under the rows shrinks as more are drawn, and can do so a frame before they take
    // its place, so the content's own height must reach without them.
    assert.ok(
      floor - window >= (list.initialScrollOffset as number),
      `content of at least ${floor} dp opens at ${String(list.initialScrollOffset)}`,
    );
    assert.ok(
      rows + minHeight + paddingBottom - window >= (list.initialScrollOffset as number),
      `${rows} dp of rows and ${minHeight + paddingBottom} dp under them open at ${String(list.initialScrollOffset)}`,
    );
  } finally {
    await act(() => renderer?.unmount());
  }
});

/** `queueAt(1, …)`'s k0 and k1, then [added] lined-up songs "k1000"…, then [rest] of the context's. */
const withAdded = (added: number, rest: number): QueueState => {
  const count = 2 + added + rest;
  const lined = (at: number) => at >= 2 && at < 2 + added;
  const queue = queueAt(
    1,
    Array.from({ length: count }, (_, at) => (lined(at) ? `k${998 + at}` : `k${at}`)),
  );
  return {
    ...queue,
    entries: queue.entries.map((entry, at) =>
      lined(at) ? { ...entry, contextIndex: null } : entry,
    ),
  };
};

type Head = { kind: string; count?: number };
const drawQueue = async (state: QueueState) => {
  show(state);
  let renderer: ReactTestRenderer | undefined;
  await act(() => {
    renderer = create(
      createElement(UpNextList, { bottomInset: 0, ground: {} as never, paneTop: 0 }),
    );
  });
  await drawAll();
  return renderer!;
};
const heads = () =>
  (scope().list!.data as Head[]).flatMap((row, at) =>
    row.kind === "added" || row.kind === "bar" ? [[row.kind, row.count, at]] : [],
  );

test("Added by you heads the lined-up songs at the start of Up Next, and Up next the rest (#2804)", async () => {
  const cases = [
    // History's head and its one song come before; the headings stick in turn.
    { state: withAdded(0, 5), heads: [["bar", 5, 2]] },
    {
      state: withAdded(1, 5),
      heads: [
        ["added", 1, 2],
        ["bar", 5, 4],
      ],
    },
    {
      state: withAdded(40, 60),
      heads: [
        ["added", 40, 2],
        ["bar", 60, 43],
      ],
    },
    { state: withAdded(3, 0), heads: [["added", 3, 2]] },
    { state: withAdded(0, 0), heads: [["bar", 0, 2]] },
  ];
  for (const { state, heads: expected } of cases) {
    const renderer = await drawQueue(state);
    try {
      assert.deepEqual(heads(), expected);
      assert.deepEqual(
        scope().list!.stickyHeaderIndices,
        expected.map(([, , at]) => at),
      );
      const list = scope().list!;
      assert.equal(list.initialScrollOffset, 64 + 56, "it opens at the start of Up Next");
      const songs = (list.data as { kind: string; entry?: { key: string }; index?: number }[])
        .filter((row) => row.kind === "upNext")
        .map((row) => [row.entry!.key, row.index]);
      assert.deepEqual(
        songs,
        state.entries.slice(2).map((entry, index) => [entry.key, index]),
      );
      // The end of Up Next's room counts both headings, so it opens with History out of sight.
      const size = list.getFixedItemSize as (row: unknown) => number;
      const below = (list.data as unknown[])
        .slice(2)
        .reduce<number>((sum, row) => sum + size(row), 0);
      const room = (list.ListFooterComponent as { props: { style: { minHeight: number } } }).props
        .style.minHeight;
      assert.equal(room, Math.max(0, 800 - below - 64));
    } finally {
      await act(() => renderer.unmount());
    }
  }
});

test("each heading has its own count and Clear, neither while selecting (#2804)", async () => {
  const renderer = await drawQueue(withAdded(2, 5));
  try {
    const clears = () => renderer.root.findAll((node) => (node.type as unknown) === "textButton");
    const labels = () => clears().map((clear) => clear.props.accessibilityLabel);
    assert.deepEqual(labels(), ["Clear the songs you added", "Clear Up Next"]);
    const names = renderer.root
      .findAll((node) => (node.type as unknown) === "catalogLine")
      .map((node) => [node.props.children, node.props.header]);
    assert.deepEqual(names, [
      ["History", true],
      ["Added by you", true],
      ["Up next", true],
    ]);
    scope().cleared = scope().clearedAdded = 0;
    await act(() => (clears()[0]!.props.onPress as () => void)());
    assert.deepEqual([scope().clearedAdded, scope().cleared], [1, 0]);
    await act(() => (clears()[1]!.props.onPress as () => void)());
    assert.deepEqual([scope().clearedAdded, scope().cleared], [1, 1]);

    // One selection takes songs from both sides.
    (scope().props!["k1000"]!.onLongPress as (key: string) => void)("k1000");
    await act(() => scope().menu!.onSelect!());
    await act(() => (scope().props!["k4"]!.onPress as (key: string) => void)("k4"));
    assert.equal(scope().props!["k1000"]!.checked, true);
    assert.equal(scope().props!["k4"]!.checked, true);
    assert.deepEqual(labels(), []);
  } finally {
    await act(() => renderer.unmount());
  }
});

test("a drag across Up next's heading lands where the row was dropped (#2804)", async () => {
  type Drag = {
    begin: (key: string, index: number, base: number) => void;
    move: (distance: number) => void;
    drop: (canceled: boolean) => void;
    liftedY: { get: () => number };
  };
  /** Drags [key] by [distance] dp: the move it asks for, and the top it settled at. */
  const dragged = async (state: QueueState, key: string, distance: number, scrolled = 0) => {
    const renderer = await drawQueue(state);
    const scroll = scope().scroll!;
    const from = 64 + 56 + scrolled * 4;
    scroll.set(from);
    try {
      const row = renderer.root.find(
        (node) => (node.props as { shown?: { rowKey?: string } }).shown?.rowKey === key,
      );
      const { drag, index } = row.props as { drag: Drag; index: number };
      scope().moves = [];
      await act(() => drag.begin(key, index, 0));
      // The list scrolls under a finger near its edge, then the finger moves the rest.
      scroll.set(from + scrolled);
      await act(() => drag.move(distance - scrolled));
      await act(() => drag.drop(false));
      const [move, ...more] = scope().moves!;
      assert.deepEqual(more, []);
      return { move, top: drag.liftedY.get() };
    } finally {
      await act(() => renderer.unmount());
    }
  };
  // No section: rows 56 dp apart. k2 goes under k3.
  assert.deepEqual(await dragged(withAdded(0, 5), "k2", 56), {
    move: { key: "k2", after: "k3", before: "k4" },
    top: 56,
  });
  // One song: past the 64 dp heading alone, it is right under it.
  assert.deepEqual(await dragged(withAdded(1, 5), "k1000", 40), {
    move: { key: "k1000", after: null, before: "k3", inside: false },
    top: 64,
  });
  // The context's first joins above it.
  assert.deepEqual(await dragged(withAdded(1, 5), "k3", -120), {
    move: { key: "k3", after: null, before: "k1000", inside: true },
    top: 0,
  });
  // A long section, dragged from deep in the rest into its middle and the other way.
  const long = withAdded(40, 60);
  assert.deepEqual(await dragged(long, "k52", -(30 * 56 + 64)), {
    move: { key: "k52", after: "k1019", before: "k1020", inside: true },
    top: 20 * 56,
  });
  assert.deepEqual(await dragged(long, "k1020", 30 * 56 + 64), {
    move: { key: "k1020", after: "k52", before: "k53", inside: false },
    top: 50 * 56 + 64,
  });
  // The same from a list scrolled down, which scrolls on under the finger.
  assert.deepEqual(await dragged(long, "k1020", 30 * 56 + 64, 900), {
    move: { key: "k1020", after: "k52", before: "k53", inside: false },
    top: 50 * 56 + 64,
  });
  // Shuffled, right under the heading changes nothing, so the row goes back.
  assert.deepEqual(await dragged({ ...withAdded(1, 5), shuffle: true }, "k1000", 40), {
    move: undefined,
    top: 0,
  });
});

test("the sticky heading moves in the frame a drag scrolls the list", async () => {
  // Legend List moves the heading by its own scroll value, which a scroll event reached a frame
  // late: the heading rode up with the rows and jumped back at every step.
  const renderer = await drawQueue(withAdded(0, 60));
  try {
    const { scrollOffset } = scope().list!.sharedValues as { scrollOffset: { get: () => number } };
    const row = renderer.root.find(
      (node) => (node.props as { shown?: { rowKey?: string } }).shown?.rowKey === "k2",
    );
    const { drag } = row.props as {
      drag: {
        begin: (key: string, index: number, base: number) => void;
        move: (y: number) => void;
      };
    };
    scope().scroll!.set(64 + 56);
    await act(() => drag.begin("k2", 0, 0));
    await act(() => drag.move(700));
    for (let step = 0; step < 3; step++) {
      const before = scope().scroll!.get();
      scope().frame!({ timeSincePreviousFrame: 16 });
      assert.ok(scope().scrolledTo! > before, "the drag scrolls the list");
      assert.equal(scrollOffset.get(), scope().scrolledTo);
    }
    await act(() => drag.move(0));
  } finally {
    await act(() => renderer.unmount());
  }
});

test("automatic loading stays hidden until the last song, including before smart status arrives", async () => {
  const state = (index: number): QueueState => ({
    ...queueAt(index),
    context: { kind: "magic", id: "session" },
  });
  scope().continuation = { id: "session", continuation: true, batches: 0, seed: { title: "Mix" } };
  scope().loading = true;
  const renderer = await drawQueue(state(7));
  try {
    const skeletons = () => renderer.root.findAllByType("skeletons" as never);
    const status = () => (scope().list!.data as Head[]).some((row) => row.kind === "opening");
    assert.equal(skeletons().length, 0);
    scope().opening = { sessionId: "session", phase: "search" };
    await act(() => show(state(8)));
    await turned();
    assert.equal(status(), false);
    assert.equal(skeletons().length, 0);
    await act(() => show(state(9)));
    await turned();
    assert.equal(status(), true);
    assert.equal(skeletons()[0]?.props.count, 5);
    scope().loading = false;
    scope().continuation = {
      id: "session",
      continuation: true,
      batches: 1,
      seed: { title: "Mix" },
    };
    await act(() => show(state(8)));
    await turned();
    assert.equal(status(), false, "the batch has landed before its status is cleared");
    assert.equal(skeletons().length, 0);
    scope().opening = null;
    scope().loading = true;
    await act(() => show(state(7)));
    await turned();
    assert.equal(skeletons().length, 1, "later batches show ordinary loading");
  } finally {
    delete scope().continuation;
    delete scope().loading;
    scope().opening = null;
    await act(() => renderer.unmount());
  }
});

test("Magic Queue checks five, refines above the songs, then drops the status without another loader", async (t) => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  const state = (count: number): QueueState => ({
    ...queueAt(
      0,
      Array.from({ length: count + 1 }, (_, i) => "k" + i),
    ),
    context: { kind: "magic", id: "session" },
  });
  scope().opening = { sessionId: "session", phase: "search" };
  const renderer = await drawQueue(state(0));
  try {
    const skeletons = () => renderer.root.findAllByType("skeletons" as never);
    const status = () =>
      renderer.root.findAll(
        (node) => node.props.accessibilityState?.busy === true && node.props.accessible === true,
      );
    assert.equal(skeletons()[0]?.props.count, 5);
    assert.equal(status()[0]?.props.accessibilityLabel, "Choosing the first five songs");
    const before = JSON.stringify(renderer.toJSON());
    await act(() => t.mock.timers.tick(3600));
    assert.notEqual(JSON.stringify(renderer.toJSON()), before);
    scope().opening = { sessionId: "session", phase: "refining" };
    await act(() => show(state(5)));
    await drawAll();
    assert.equal(skeletons().length, 0);
    assert.equal(status()[0]?.props.accessibilityLabel, "Refining your Magic Queue");
    assert.equal(listRows(), 7);
    await act(() => show(queueAt(0)));
    await drawAll();
    assert.equal(status().length, 0, "a different context cannot show the previous pass");
    scope().opening = null;
    await act(() => show(state(9)));
    await drawAll();
    assert.equal(listRows(), 10);
    assert.equal(status().length, 0);
    assert.equal(skeletons().length, 0);
  } finally {
    scope().opening = null;
    await act(() => renderer.unmount());
  }
});

test("the opening line stays by the Magic Queue heading after manual additions and stops rotating off screen", async (t) => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  scope().opening = { sessionId: "session", phase: "search" };
  const renderer = await drawQueue({
    ...withAdded(2, 0),
    context: { kind: "magic", id: "session" },
  });
  try {
    assert.deepEqual(heads(), [
      ["added", 2, 2],
      ["bar", 0, 5],
    ]);
    assert.equal((scope().list!.data as Head[])[6]?.kind, "opening");
    const props = { bottomInset: 0, ground: {} as never, paneTop: 0 };
    await act(() => renderer.update(createElement(UpNextList, { ...props, visible: false })));
    const still = JSON.stringify(renderer.toJSON());
    await act(() => t.mock.timers.tick(3600));
    assert.equal(JSON.stringify(renderer.toJSON()), still);
    scope().reduced = true;
    await act(() => renderer.update(createElement(UpNextList, { ...props, visible: true })));
    const reduced = JSON.stringify(renderer.toJSON());
    await act(() => t.mock.timers.tick(3600));
    assert.equal(JSON.stringify(renderer.toJSON()), reduced);
  } finally {
    scope().opening = null;
    scope().reduced = false;
    await act(() => renderer.unmount());
  }
});

test("the opening line reserves three drawn footnote lines on Android at 2x", async () => {
  const phone = globalThis as { waveFontScale?: number; waveDrawnTextSizes?: number[] };
  phone.waveFontScale = 2;
  phone.waveDrawnTextSizes = Array.from({ length: 19 }, (_, sp) => (sp <= 12 ? 2 * sp : sp + 12));
  scope().opening = { sessionId: "session", phase: "search" };
  const renderer = await drawQueue({
    ...queueAt(0, ["k0"]),
    context: { kind: "magic", id: "session" },
  });
  try {
    const list = scope().list!;
    const size = list.getFixedItemSize as (row: Head) => number;
    const opening = (list.data as Head[]).find((row) => row.kind === "opening")!;
    assert.equal(size(opening), 106, "three 30 dp lines plus 16 dp padding");
  } finally {
    scope().opening = null;
    delete phone.waveFontScale;
    delete phone.waveDrawnTextSizes;
    await act(() => renderer.unmount());
  }
});

test("ending refinement preserves the mounted row and its gestures", async () => {
  scope().opening = { sessionId: "session", phase: "refining" };
  const state = { ...queueAt(0), context: { kind: "magic", id: "session" } as const };
  const renderer = await drawQueue(state);
  try {
    const song = () => renderer.root.find((node) => node.props.rowKey === "k1");
    const first = song();
    scope().opening = null;
    await act(() => show({ ...state, entries: state.entries.slice() }));
    assert.ok(first === song(), "the first pick stays mounted when the indicator disappears");
  } finally {
    scope().opening = null;
    await act(() => renderer.unmount());
  }
});

test("a backstage joke spans search and refinement at the original cadence and never delays completion", async (t) => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  t.mock.method(Math, "random", () => 0);
  const state = { ...queueAt(0), context: { kind: "magic", id: "session" } as const };
  const generation = {};
  scope().opening = { sessionId: "session", generation, phase: "search" };
  const renderer = await drawQueue(state);
  const rendered = () => JSON.stringify(renderer.toJSON());
  try {
    await act(() => t.mock.timers.tick(3000));
    scope().opening = { sessionId: "session", generation, phase: "refining", family: "metal" };
    await act(() => show({ ...state, entries: [...state.entries] }));
    await drawAll();
    assert.doesNotMatch(rendered(), /Trying to read the band name/);
    await act(() => t.mock.timers.tick(400));
    assert.match(rendered(), /Trying to read the band name/);
    await act(() => t.mock.timers.tick(3400));
    assert.match(rendered(), /Zooming in on the logo/);
    scope().opening = null;
    await act(() => show({ ...state, entries: [...state.entries] }));
    await drawAll();
    assert.doesNotMatch(rendered(), /Zooming in on the logo|I give up/);
    await act(() => t.mock.timers.tick(3400));
    assert.doesNotMatch(rendered(), /I give up/);
  } finally {
    scope().opening = null;
    await act(() => renderer.unmount());
  }
});

test("visible queue rows move to a dragged entry's place without animating recycled or hidden rows", async () => {
  const renderer = await drawQueue(queueAt(0));
  try {
    const shift = () =>
      scope().list?.itemLayoutAnimation as (bounds: Record<string, number>) => {
        initialValues: { originY?: number };
        animations: { originY?: number };
      };
    const bounds = {
      currentOriginY: 120,
      targetOriginY: 64,
      currentGlobalOriginY: 320,
      targetGlobalOriginY: 264,
      windowHeight: 800,
      currentHeight: 56,
      targetHeight: 56,
    };
    await act(() => show(queueAt(0, ["k0", "k2", "k1", ...KEYS.slice(3).map((key) => `k${key}`)])));
    assert.equal(shift()(bounds).initialValues.originY, 120);
    assert.equal(shift()(bounds).animations.originY, 64);
    assert.notEqual(shift()({ ...bounds, currentOriginY: -1e7 }).initialValues.originY, -1e7);
    await act(() =>
      renderer.update(
        createElement(UpNextList, {
          bottomInset: 0,
          ground: {} as never,
          paneTop: 0,
          visible: false,
        }),
      ),
    );
    assert.notEqual(shift()(bounds).initialValues.originY, 120);
    scope().reduced = true;
    await act(() =>
      renderer.update(
        createElement(UpNextList, { bottomInset: 0, ground: {} as never, paneTop: 0 }),
      ),
    );
    assert.notEqual(shift()(bounds).initialValues.originY, 120);
  } finally {
    scope().reduced = false;
    await act(() => renderer.unmount());
  }
});

test("shuffle animates only reordered upcoming rows while the current entry stays anchored", async () => {
  const before = queueAt(1, ["k0", "k1", "k2", "k3"]);
  const renderer = await drawQueue(before);
  const upcoming = () =>
    ((scope().list?.data ?? []) as { kind: string; entry?: { key: string } }[])
      .filter((row) => row.kind === "upNext")
      .map((row) => row.entry!.key);
  try {
    const shuffled = {
      ...before,
      entries: [before.entries[0]!, before.entries[1]!, before.entries[3]!, before.entries[2]!],
      shuffle: true,
    };
    await act(() => show(shuffled));
    assert.equal(shuffled.entries[shuffled.index]?.key, "k1");
    assert.deepEqual(upcoming(), ["k3", "k2"]);
    const animate = scope().list!.itemLayoutAnimation as (frame: Record<string, number>) => {
      initialValues: { originY?: number };
      animations: { originY?: number };
    };
    const frame = {
      currentOriginY: 176,
      targetOriginY: 120,
      currentGlobalOriginY: 320,
      targetGlobalOriginY: 264,
      windowHeight: 800,
      currentHeight: 56,
      targetHeight: 56,
    };
    assert.equal(animate(frame).initialValues.originY, frame.currentOriginY);
    assert.equal(animate(frame).animations.originY, frame.targetOriginY);
  } finally {
    await act(() => renderer.unmount());
  }
});

test("finishing a Magic Queue above the sticky heading keeps the song under the finger", async () => {
  scope().opening = { sessionId: "session", phase: "refining" };
  const state = {
    ...queueAt(
      0,
      Array.from({ length: 40 }, (_, i) => "k" + i),
    ),
    context: { kind: "magic", id: "session" } as const,
  };
  const renderer = await drawQueue(state);
  try {
    scope().scroll!.set(320);
    scope().scrolledTo = undefined;
    scope().opening = null;
    await act(() => show({ ...state, entries: state.entries.slice() }));
    assert.equal(scope().scrolledTo, 268);
  } finally {
    scope().opening = null;
    await act(() => renderer.unmount());
  }
});

test("a fresh lined-up song opens space and fades in without a side flash", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const list = withAdded(1, 3);
  const renderer = await drawQueue(list);
  const visible = { targetGlobalOriginY: 220, targetHeight: 56, windowHeight: 800 };
  // A row also has the reorder's entrance (`useOrderFade`), which does nothing outside one.
  const entering = () =>
    renderer.root
      .findAll((node) => String(node.type) === "view" && typeof node.props.entering === "function")
      .map((node) => node.props.entering)
      .filter((effect) => effect(visible).animations.opacity !== undefined);
  try {
    assert.equal(entering().length, 0);
    const next = {
      ...list,
      nextKey: 11,
      entries: [
        ...list.entries.slice(0, 2),
        { key: "10", trackId: "t10", contextIndex: null },
        ...list.entries.slice(2),
      ],
    };
    await act(() => show(next));
    const effects = entering();
    assert.equal(effects.length, 1);
    const [fade] = effects.map((effect) => effect(visible));
    assert.equal(fade.initialValues.opacity, 0);
    assert.equal(fade.animations.opacity, 1);
    assert.equal(fade.initialValues.transform, undefined);
    assert.equal(fade.animations.transform, undefined);
    for (const effect of effects)
      assert.deepEqual(effect({ ...visible, targetGlobalOriginY: 910 }).animations, {});
    await act(() => t.mock.timers.tick(1500));
    assert.equal(entering().length, 0);
    const view = (visible: boolean) =>
      createElement(UpNextList, { bottomInset: 0, ground: {} as never, paneTop: 0, visible });
    await act(() => renderer.update(view(false)));
    const another = {
      ...next,
      nextKey: 12,
      entries: [...next.entries, { key: "11", trackId: "t10", contextIndex: null }],
    };
    await act(() => show(another));
    await act(() => renderer.update(view(true)));
    assert.equal(entering().length, 0, "reopening skips additions made out of sight");
    scope().reduced = true;
    await act(() =>
      show({
        ...another,
        nextKey: 13,
        entries: [...another.entries, { key: "12", trackId: "t10", contextIndex: null }],
      }),
    );
    assert.equal(entering().length, 0, "reduced motion skips both the slide and the tint");
  } finally {
    scope().reduced = false;
    await act(() => renderer.unmount());
  }
});

/** The views that hold Up Next's songs in the list, by row key. */
const queueCells = (renderer: ReactTestRenderer) =>
  renderer.root
    .findAll((node) => String(node.type) === "view" && node.props.pointerEvents !== undefined)
    .flatMap((view) => {
      const [row] = view.findAll((node) => typeof node.props.shown === "object");
      return row && view.props.className !== "flex-1"
        ? [{ touched: view.props.pointerEvents === "auto", row }]
        : [];
    });

/** Whether the list can be touched and scrolled. */
const free = (renderer: ReactTestRenderer) => {
  const [scroll] = renderer.root.findAll((node) => String(node.type) === "scroll");
  let view = scroll!.parent!;
  while (view.props["pointerEvents"] === undefined) view = view.parent!;
  return [view.props["pointerEvents"] === "auto", scroll!.props["scrollEnabled"]];
};
/** Up Next's songs as drawn, by row key. */
const drawnSongs = () =>
  (scope().list!.data as { kind: string; entry?: { key: string } }[]).flatMap((row) =>
    row.kind === "upNext" ? [row.entry!.key] : [],
  );
const REVERSED = ["k0", "k1", "k9", "k8", "k7", "k6", "k5", "k4", "k3", "k2"];
const pictured = (covered: boolean) => act(async () => scope().picture!.taken!(covered));
const faded = () => act(async () => scope().picture!.faded!());
/** Has the picture taken and faded, when a change asked for one. */
const turned = async () => {
  if (scope().picture?.did.at(-1) !== "cover") return;
  await pictured(true);
  await drawAll();
  await faded();
};

test("a shuffle changes the list under a picture of it, taken at the tap (#3358)", async () => {
  const renderer = await drawQueue(queueAt(1));
  const press = (key: string) => (scope().props![key]!["onPress"] as (key: string) => void)(key);
  const { did } = scope().picture!;
  did.length = 0;
  try {
    assert.deepEqual(free(renderer), [true, true]);
    scope().scroll!.set(320);
    scope().scrolledTo = undefined;
    scope().listRenders = 0;
    scope().played = [];
    await act(() => {
      askedShuffle.set(true);
      assert.deepEqual(did, [], "the button's own commit first");
    });
    assert.deepEqual(did, ["cover"]);
    assert.deepEqual(free(renderer), [false, false]);
    assert.equal(scope().scrolledTo, 320, "a fling ends where it is");
    assert.equal(scope().listRenders, 0, "with nothing of the list drawn again");
    press("k3");
    assert.deepEqual(scope().played, ["k3"], "a tap that Android sent before it knew");
    scope().played = [];

    scope().reshuffles = 1;
    await act(() => show(queueAt(1, REVERSED)));
    await act(() => askedShuffle.set(null));
    assert.equal(drawnSongs()[0], "k2", "the old order until the picture stands");
    await pictured(true);
    assert.equal(drawnSongs()[0], "k9");
    assert.equal(did.includes("fade"), false, "whole until the new rows are on their way");
    await drawAll();
    assert.equal(did.at(-1), "fade");
    assert.deepEqual(free(renderer), [false, false]);
    await faded();
    assert.deepEqual(free(renderer), [true, true]);
    press("k3");
    assert.deepEqual(scope().played, ["k3"]);
  } finally {
    scope().reshuffles = 0;
    askedShuffle.set(null);
    await act(() => renderer.unmount());
  }
});

test("a shuffle whose picture couldn't be taken still shows its order (#3358)", async () => {
  const renderer = await drawQueue(queueAt(1));
  try {
    scope().reshuffles = 1;
    await act(() => show(queueAt(1, REVERSED)));
    assert.equal(drawnSongs()[0], "k2");
    await pictured(false);
    assert.equal(drawnSongs()[0], "k9");
    await drawAll();
    await faded();
    assert.deepEqual(free(renderer), [true, true]);
  } finally {
    scope().reshuffles = 0;
    await act(() => renderer.unmount());
  }
});

test("a Queue put away as it is shuffled drops the picture and is free (#3358)", async () => {
  const renderer = await drawQueue(queueAt(1));
  const { did } = scope().picture!;
  const hidden = createElement(UpNextList, {
    bottomInset: 0,
    ground: {} as never,
    paneTop: 0,
    visible: false,
  });
  try {
    await act(() => askedShuffle.set(true));
    await pictured(true);
    await act(() => renderer.update(hidden));
    assert.equal(did.at(-1), "drop");
    assert.deepEqual(free(renderer), [true, true]);
    scope().reshuffles = 1;
    await act(() => show(queueAt(1, REVERSED)));
    assert.equal(drawnSongs()[0], "k9", "at once, out of sight");
  } finally {
    scope().reshuffles = 0;
    askedShuffle.set(null);
    await act(() => renderer.unmount());
  }
});

/** The row that shows [key] now, and its X: each stays the same view as its cell changes song. */
const cellOf = (renderer: ReactTestRenderer, key: string) => {
  const [row] = renderer.root.findAll(
    (node) => typeof node.type === "function" && node.props["rowKey"] === key,
  );
  const [x] = row!.findAll((node) => String(node.type) === "iconButton");
  return { row: row!, x: x! };
};
/** A finger comes down on [part], the [th] on the list, or lifts from it. */
const finger = (
  renderer: ReactTestRenderer,
  move: "down" | "up" | "taken",
  part?: ReactTestInstance,
  th = 1,
) => {
  const list = renderer.root.findAll(
    (node) => String(node.type) === "view" && node.props["onTouchStartCapture"] !== undefined,
  )[0]?.props;
  const event = (touches: number) => ({
    nativeEvent: { touches: Array.from({ length: touches }) },
  });
  if (move === "taken") return list?.["onTouchCancel"](event(0));
  if (move === "up") return list?.["onTouchEnd"](event(th - 1));
  list?.["onTouchStartCapture"](event(th));
  if (part!.props["rowKey"] === undefined) part!.props["onTouchStart"]?.(event(th));
  else part!.props["onTouched"]?.(part!.props["rowKey"]);
};
const pressRow = (row: ReactTestInstance, long = false) =>
  row.props[long ? "onLongPress" : "onPress"](row.props["rowKey"]);

/** Taps the list while it is held, [y] dp down it and [x] across its 360, the finger sliding [by]. */
const tapHeld = (
  renderer: ReactTestRenderer,
  x: number,
  y: number,
  { long = false, by = [], lift }: { long?: boolean; by?: readonly number[]; lift?: number } = {},
) => {
  const [view] = renderer.root.findAll(
    (node) => String(node.type) === "press" && node.props["onLayout"] !== undefined,
  );
  assert.equal(view!.props["pointerEvents"], "auto", "the held list hears the tap");
  view!.props["onLayout"]({ nativeEvent: { layout: { width: 360 } } });
  const at = (slid: number) => ({ nativeEvent: { pageX: x, pageY: y - slid } });
  view!.props["onTouchStart"](at(0));
  view!.props["onPressIn"]({ nativeEvent: { locationX: x, locationY: y } });
  for (const slid of by) view!.props["onTouchMove"](at(slid));
  // As React Native calls them: a press before the touch's end.
  const up = at(lift ?? by.at(-1) ?? 0);
  view!.props[long ? "onLongPress" : "onPress"](up);
  view!.props["onTouchEnd"]?.(up);
};

test("a tap while Next's rows come acts on the row the eye reads (#3358)", async () => {
  const renderer = await drawQueue(queueAt(1));
  // Under the heading: the second row, which is k3 until the picture is half gone.
  const second = 64 + 56 + 20;
  const [row, remove, handle] = [100, 290, 340];
  const taps = () => {
    Object.assign(scope(), { played: [], removed: [], menu: undefined });
    for (const x of [row, remove, handle]) tapHeld(renderer, x, second);
    tapHeld(renderer, row, second, { long: true });
    const { played, removed, menu } = scope();
    return { played, removed, menu: menu !== undefined };
  };
  const k3 = { played: ["k3"], removed: ["k3"], menu: true };
  try {
    scope().scroll!.set(scope().list!.initialScrollOffset as number);
    await act(() => show(queueAt(2)));
    assert.deepEqual(taps(), k3, "before the picture stands");
    await pictured(true);
    assert.equal(drawnSongs()[0], "k3", "the list itself has the new rows");
    assert.deepEqual(taps(), k3, "over the new rows");
    // A finger the list itself hears only now: the eye read another row there.
    Object.assign(scope(), { played: [], removed: [] });
    const { row: under, x } = cellOf(renderer, "k4");
    finger(renderer, "down", under);
    pressRow(under);
    finger(renderer, "up");
    finger(renderer, "down", x);
    x.props["onPress"]();
    finger(renderer, "up");
    assert.deepEqual([scope().played, scope().removed], [[], []]);
    await drawAll();
    assert.deepEqual(taps(), k3, "as the fade begins");
    await faded();
    assert.deepEqual(free(renderer), [true, true]);
  } finally {
    await act(() => renderer.unmount());
  }
});

test("a press that began before the change acts on the row it began on (#3364)", async () => {
  scope().recycles = true;
  const renderer = await drawQueue(queueAt(1));
  const did = () => {
    const { played, removed, menuOf } = scope();
    Object.assign(scope(), { played: [], removed: [], menuOf: undefined });
    return { played, removed, menuOf };
  };
  const none = { played: [], removed: [], menuOf: undefined };
  try {
    did();
    const { row, x } = cellOf(renderer, "k3");
    for (const part of ["row", "x", "menu"] as const) {
      await act(() => show(queueAt(1)));
      await turned();
      assert.equal(row.props["rowKey"], "k3");
      finger(renderer, "down", part === "x" ? x : row);
      // A second finger elsewhere changes nothing.
      finger(renderer, "down", cellOf(renderer, "k6").row, 2);
      finger(renderer, "up", undefined, 2);
      await act(() =>
        show(
          queueAt(
            1,
            without("2").map((key) => `k${key}`),
          ),
        ),
      );
      await pictured(true);
      assert.equal(row.props["rowKey"], "k4", "its view has the next song by now");
      if (part === "x") x.props["onPress"]();
      else pressRow(row, part === "menu");
      finger(renderer, "up");
      assert.deepEqual(did(), {
        ...none,
        ...{ row: { played: ["k3"] }, x: { removed: ["k3"] }, menu: { menuOf: "t3" } }[part],
      });
      // A screen reader has no finger down: it names the row it is on, whatever covers it.
      pressRow(row);
      x.props["onPress"]();
      row.props["onExtraAction"]("k4", "remove");
      row.props["onExtraAction"]("k4", "longpress");
      assert.deepEqual(did(), { played: ["k4"], removed: ["k4", "k4"], menuOf: "t4" });
      await drawAll();
      await faded();
    }
    // A scroll took the finger: what comes next has a row of its own.
    finger(renderer, "down", cellOf(renderer, "k6").row);
    finger(renderer, "taken");
    pressRow(row);
    assert.deepEqual(did().played, ["k4"]);
  } finally {
    scope().recycles = false;
    await act(() => renderer.unmount());
  }
});

test("a swipe while Next's rows come plays and removes nothing (#3364)", async () => {
  const renderer = await drawQueue(queueAt(1));
  const second = 64 + 56 + 20;
  try {
    scope().scroll!.set(scope().list!.initialScrollOffset as number);
    await act(() => show(queueAt(2)));
    Object.assign(scope(), { played: [], removed: [], menu: undefined });
    // Away, and away and back.
    for (const by of [
      [40, 100],
      [40, 0],
    ]) {
      tapHeld(renderer, 100, second, { by });
      tapHeld(renderer, 290, second, { by });
      tapHeld(renderer, 100, second, { by, long: true });
    }
    // Told only as it lifts.
    tapHeld(renderer, 100, second, { lift: 100 });
    tapHeld(renderer, 290, second, { lift: 100 });
    const { played, removed, menu } = scope();
    assert.deepEqual({ played, removed, menu }, { played: [], removed: [], menu: undefined });
    tapHeld(renderer, 100, second, { by: [2, 4] });
    assert.deepEqual(scope().played, ["k3"], "a finger that only trembles still taps");
  } finally {
    await act(() => renderer.unmount());
  }
});

test("a cell that goes to another song on a scroll keeps the row it has", async () => {
  scope().recycles = true;
  const renderer = await drawQueue(queueAt(1));
  try {
    const rows = () => queueCells(renderer).map((cell) => cell.row);
    const before = rows();
    await act(() => show(queueAt(1, ["k0", "k1", "k3", "k4", "k5", "k6", "k7", "k8", "k9"])));
    await turned();
    const after = rows();
    assert.equal(after[0]!.props.shown.rowKey, "k3");
    assert.deepEqual(
      after.map((row, index) => row === before[index]),
      after.map(() => true),
    );
  } finally {
    scope().recycles = false;
    await act(() => renderer.unmount());
  }
});

test("the ground's new colours render the Queue's bars, not its list; a turn of the pages no row (#3451)", async () => {
  show(queueAt(3));
  const first = { name: "first" } as never;
  const second = { name: "second" } as never;
  const pane = (ground: never, visible: boolean, active = true) =>
    createElement(UpNextList, { bottomInset: 0, ground, paneTop: 0, active, visible });
  let renderer: ReactTestRenderer | undefined;
  await act(() => {
    renderer = create(pane(first, true));
  });
  try {
    await drawAll();
    const rendersFor = async (to: ReturnType<typeof pane>) => {
      Object.assign(scope(), { listRenders: 0, cells: 0, grounds: [] });
      await act(() => renderer?.update(to));
      const { listRenders: list, cells, grounds } = scope();
      assert.ok(grounds!.length > 0);
      return { list, cells, colours: [...new Set(grounds)] };
    };
    assert.deepEqual(
      {
        newColours: await rendersFor(pane(second, true)),
        // Away to the player and back, the ground changing with each.
        toPlayer: await rendersFor(pane(first, false)),
        toQueue: await rendersFor(pane(second, true)),
      },
      {
        newColours: { list: 0, cells: 0, colours: [second] },
        toPlayer: { list: 2, cells: 0, colours: [first] },
        toQueue: { list: 2, cells: 0, colours: [second] },
      },
    );
  } finally {
    await act(() => renderer?.unmount());
    Object.assign(scope(), { rows: [], cells: 0, grounds: [] });
  }
});
