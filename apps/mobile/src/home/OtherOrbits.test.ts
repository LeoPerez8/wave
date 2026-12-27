import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create } from "react-test-renderer";

import type { OrbitSong, ServedOrbit } from "@wave/core";

import { loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";

Object.assign(globalThis, {
  IS_REACT_ACT_ENVIRONMENT: true,
  requestAnimationFrame: (run: () => void) => (run(), 0),
  cancelAnimationFrame: () => {},
});

const HARNESS = "__otherOrbitsTest";
const shared = `globalThis.${HARNESS}`;
const reactModule = JSON.stringify(import.meta.resolve("react"));

const song = (recordingKey: string, title: string): OrbitSong => ({
  recordingKey,
  videoId: null,
  title,
  credit: "Artist",
  album: null,
  albumArtist: "Artist",
  durationMs: 200_000,
});

/** Eva's orbit, whose summary names one recording twice (two of her songs are the same recording). */
const eva: ServedOrbit = {
  accountId: "eva",
  name: "Eva",
  photo: null,
  summary: {
    at: 1_000,
    orbit: [
      song("same", "First"),
      song("same", "Second"),
      ...Array.from({ length: 7 }, (_, index) => song(`k${index}`, `Song ${index}`)),
    ],
    taste: { songs: [], artists: [], genres: [] },
    disliked: [],
  },
};
Object.assign(globalThis, {
  [HARNESS]: {
    shown: { carousels: [{ orbit: eva, line: null }], edit: [], invitation: false },
    covers: new Map(),
    cards: [] as string[],
    menus: [] as [string, number, unknown, unknown][],
    queues: [] as [string, number | "all"][],
    owners: [] as unknown[],
    shownTiles: [] as unknown[],
    reduceMotion: false,
    repeats: [] as unknown[],
    flows: [] as unknown[],
    cancels: 0,
    played: [] as unknown[],
    songMenus: [] as unknown[],
    visible: true,
    sightListeners: new Set<(visible: boolean) => void>(),
  },
});

interface Harness {
  held?: boolean;
  overlay?: { render: (close: () => void) => React.ReactElement };
  flows: unknown[];
  shown: unknown;
  covers: Map<string, { library: string }>;
  cards: string[];
  menus: [string, number, unknown, unknown][];
  queues: [string, number | "all"][];
  owners: { summary: { orbit: OrbitSong[] } }[];
  reduceMotion: boolean;
  cancels: number;
  played: OrbitSong[];
  songMenus: OrbitSong[];
  visible: boolean;
  sightListeners: Set<(visible: boolean) => void>;
  repeats: {
    animation: { to: number; options: { duration: number; easing: unknown } };
    times: number;
    reverse: boolean;
  }[];
  shownTiles: unknown[];
}
const harness = (globalThis as unknown as Record<string, Harness>)[HARNESS]!;

/** Eva's songs as tiles, by place. */
const tiles = eva.summary.orbit.map((entry) => ({
  kind: "track",
  item: { unsearched: { title: entry.title } },
}));

const host = (name: string) =>
  stubModule(
    `import { createElement } from ${reactModule}; export const ${name} = (props) => createElement(${JSON.stringify(name)}, props, props.children);`,
  );

const [{ OtherOrbitsSection }] = await loadWithStubs<[typeof import("./OtherOrbits.tsx")]>(
  [import.meta.resolve("./OtherOrbits.tsx")],
  {
    ...nativeStubs(),
    "react-native-gesture-handler": stubModule(`
       import { createElement } from ${reactModule};
       export const GestureDetector = props => createElement("gesture", props);
       export const usePanGesture = config => config;
    `),
    "react-native-worklets": stubModule(
      "export const scheduleOnRN = (fn, ...args) => fn(...args);",
    ),
    "@/motion/heldTouchFree": stubModule(
      `export const heldTouchFree = {get: () => !${shared}.held};`,
    ),
    "@/lib/interactionCounts": stubModule("export const countInteraction = () => {};"),
    "react-native": stubModule(
      `export const View = "view";
       export const useWindowDimensions = () => ({ fontScale: 2, width: 400, height: 800 });`,
    ),
    "react-native-reanimated": stubModule(
      `export const Easing = { linear: "linear" };
       export const useReducedMotion = () => ${shared}.reduceMotion;
       export const useSharedValue = (initial) => ({ value: initial, get() { return this.value; }, set(next) { this.value = next; } });
       export const withTiming = (to, options) => ({ to, options });
       export const withRepeat = (animation, times, reverse) => { ${shared}.repeats.push({ animation, times, reverse }); return 0; };
       export const cancelAnimation = () => { ${shared}.cancels += 1; };`,
    ),
    "@/sync/ownAccount": stubModule("export const useOwnAccount=()=>null;"),
    "@/motion/HeldScrollLock": host("HeldScrollView"),
    "@/components/TextField": host("TextField"),
    "@/components/WaveMark": stubModule(
      `import { createElement } from ${reactModule};
       export const WaveMark = (props) => { ${shared}.flows.push(props.flow?.running); return createElement("WaveMark", props); };`,
    ),
    "@/theme/useThemeColor": stubModule(`export const useThemeColor = (name) => "colour:" + name;`),
    "@/catalog/CoverRow": stubModule(
      `import { createElement } from ${reactModule};
       export const COVER_ROW_TILE = 120;
       export const CoverRow = (props) => createElement("coverRow", null, props.children);`,
    ),
    "@/catalog/cards/SongCard": stubModule(
      `import { createElement } from ${reactModule};
       export const SongCard = props => { ${shared}.cards.push(props.label); return createElement("SongCard", props); };`,
    ),
    "@/catalog/grid": stubModule(
      `export const CELL = 8; export const grid={margin:24};export const twoLineRowHeight = () => 56;`,
    ),
    "@/catalog/TitledSection": host("TitledSection"),
    "@/components/ArrangementEditor": host("ArrangementEditor"),
    "@/components/IconButton": host("IconButton"),
    "@/components/Text": host("Text"),
    "@/components/TextButton": host("TextButton"),
    "@/localisation/localisation": stubModule(
      `const localisation = { strings: { home: { otherOrbits: {
         edit: "Edit", mine:"Mine",all:n=>"All ("+n+")",play: (name) => "Play " + name,
         startFrom: (title, credit, name) => title + ", " + credit + ", " + name,
         line: (line) => line.kind === "listening"
           ? "Listening · " + line.song.title + " — " + line.song.credit
           : "Listened " + line.minutes + " min ago · " + line.song.title + " — " + line.song.credit,
         lineLabel: (name, line) => line.kind === "listening"
           ? name + " is listening to " + line.song.title
           : name + " listened to " + line.song.title + " " + line.minutes,
       }, sections: { "other-orbits": "Other orbits" } } } };
       export const useLocalisation = () => localisation;
       export const currentLocalisation = () => localisation;`,
    ),
    "@/motion/Press": host("Press"),
    "@/motion/pressedRect": stubModule(`export const pressedRect = () => null;`),
    "@/overlay/overlay": stubModule(
      `export const openOverlay = request => { ${shared}.overlay=request; };`,
    ),
    "@/playback/magicQueueStart": stubModule(`export const runMagicQueueStart = () => {};`),
    "@/playback/orbitMagicQueue": stubModule(
      `export const startOrbitMagicQueue = (owner, which) => { ${shared}.queues.push([owner.accountId, which]); ${shared}.owners.push(owner); return null; };`,
    ),
    "@/playback/orbitSongActions": stubModule(
      `export const openOrbitSongActions = (owner, index, magicQueue, select) => { ${shared}.menus.push([owner.accountId, index, magicQueue, select]); ${shared}.owners.push(owner); };
       export const readOrbitTiles = async () => ${shared}.tiles;
       export const playOrbitSong = async (song) => { ${shared}.played.push(song); };
       export const openOrbitSongMenu = (song) => { ${shared}.songMenus.push(song); };`,
    ),
    "@/lib/screenSight": stubModule(
      `const sight = {
         visible: () => ${shared}.visible,
         subscribe: (listener) => {
           ${shared}.sightListeners.add(listener);
           return () => ${shared}.sightListeners.delete(listener);
         },
       };
       export const useScreenSight = () => sight;`,
    ),
    "@/selection/useHomeSelection": stubModule(
      `export const useHomeTiles = (selection, items) => { ${shared}.shownTiles = items; };`,
    ),
    "@/settings/AccountPhoto": host("AccountPhoto"),
    "@/sync/waveSignedIn": stubModule(`export const useWaveSignedIn = () => true;`),
    "./otherOrbitsStore": stubModule(
      `export const useOtherOrbits = () => ${shared};
       export const currentOtherOrbits = () => ${shared}.shown;
       export const otherOrbitsShownFor = () => ${shared}.shown;
       export const setOtherOrbitsChoice = () => {};`,
    ),
  },
);

test("an orbit draws each song of the orbit, even two of the same recording", () => {
  const warnings: string[] = [];
  const error = console.error;
  console.error = (...args: unknown[]) => warnings.push(args.map(String).join(" "));
  let renderer: ReturnType<typeof create> | undefined;
  try {
    act(() => {
      renderer = create(
        createElement(OtherOrbitsSection, {
          title: "Other orbits",
          selection: { selecting: false } as never,
        }),
      );
    });
  } finally {
    console.error = error;
  }
  const cards = renderer!.root.findAllByType("SongCard" as never);
  assert.deepEqual(
    cards.map((card) => card.props.title),
    eva.summary.orbit.map((entry) => entry.title),
  );
  assert.deepEqual(
    warnings.filter((warning) => warning.includes("same key")),
    [],
  );
  act(() => renderer!.unmount());
});

/** Home's selection as the section sees it, noting what it's asked to do. */
const homeSelection = (selecting: boolean) => {
  const started: unknown[] = [];
  const toggled: unknown[] = [];
  return {
    started,
    toggled,
    selection: {
      selecting,
      enabled: true,
      isChecked: (tile: unknown) => tile === tiles[0],
      start: (tile: unknown) => started.push(tile),
      toggle: (tile: unknown) => toggled.push(tile),
    },
  };
};

/** Draws the section with [selection]. */
const renderSection = async (selection: unknown) => {
  let renderer: ReturnType<typeof create> | undefined;
  await act(async () => {
    renderer = create(
      createElement(OtherOrbitsSection, { title: "Other orbits", selection: selection as never }),
    );
  });
  return renderer!;
};

const songCards = (renderer: ReturnType<typeof create>) =>
  renderer.root.findAllByType("SongCard" as never);

test("a long press on an orbit's song opens that song's menu, whose Magic Queue is the orbit's and whose Select starts Home's selection with it", async () => {
  Object.assign(harness, { menus: [], queues: [], shownTiles: [] });
  const home = homeSelection(false);
  const renderer = await renderSection(home.selection);
  act(() => songCards(renderer)[2]!.props.onLongPress());
  const [[account, index, magicQueue, select]] = harness.menus as [
    [string, number, () => void, (found: unknown, tile: unknown) => void],
  ];
  assert.deepEqual([account, index], ["eva", 2]);

  magicQueue();
  assert.deepEqual(harness.queues, [["eva", 2]], "as a tap on the song starts it");

  await act(async () => select(tiles, tiles[2]));
  assert.deepEqual(home.started, [tiles[2]]);
  assert.deepEqual(harness.shownTiles, tiles, "its songs are Home's tiles from then on");
  await act(async () => renderer.unmount());
});

test("while Home selects, a tap checks an orbit's song and a long press does nothing", async () => {
  Object.assign(harness, { menus: [], shownTiles: [], tiles });
  const home = homeSelection(true);
  const renderer = await renderSection(home.selection);
  const cards = songCards(renderer);
  assert.equal(cards[2]!.props.onLongPress, undefined);
  assert.deepEqual(
    cards.map((card) => card.props.checked),
    tiles.map((_, place) => place === 0),
  );
  act(() => cards[3]!.props.onPress());
  assert.deepEqual(home.toggled, [tiles[3]]);
  assert.deepEqual(home.started, []);
  await act(async () => renderer.unmount());
});

const playing: OrbitSong = { ...song("playing", "Civil War"), credit: "Guns N' Roses" };

test("listening and cover updates leave other people's song cards mounted and idle", async () => {
  const original = harness.shown;
  const other = {
    ...eva,
    accountId: "luz",
    name: "Luz",
    summary: { ...eva.summary, orbit: [song("luz", "Track")] },
  };
  const show = (line: unknown) => {
    harness.shown = {
      carousels: [
        { orbit: eva, line },
        { orbit: other, line: null },
      ],
      edit: [],
      invitation: false,
    };
  };
  show(null);
  const { selection } = homeSelection(false);
  const renderer = await renderSection(selection);
  const update = () =>
    act(() =>
      renderer.update(
        createElement(OtherOrbitsSection, { title: "Other orbits", selection: selection as never }),
      ),
    );
  try {
    harness.cards.length = 0;
    show({ kind: "listening", song: playing });
    update();
    assert.equal(lineButton(renderer)?.props.accessibilityLabel, "Eva is listening to Civil War");
    assert.deepEqual(harness.cards, []);
    harness.covers = new Map([["luz", { library: "file:///new.jpg" }]]);
    update();
    assert.deepEqual(
      harness.cards,
      [],
      "a cover change in a hidden orbit never redraws the visible grid",
    );
    const luz = renderer.root
      .findAllByType("Press" as never)
      .find((press) => press.props.accessibilityLabel === "Luz");
    act(() => luz!.props.onPress());
    assert.deepEqual(harness.cards, ["Track, Artist, Luz"]);
    assert.equal(songCards(renderer).at(-1)!.props.artworkUri, "file:///new.jpg");
  } finally {
    act(() => renderer.unmount());
    harness.covers = new Map();
    harness.shown = original;
  }
});

/** Draws the section with Eva's carousel under [line]. */
const renderWithLine = async (line: unknown) => {
  Object.assign(harness, {
    shown: { carousels: [{ orbit: eva, line }], edit: [], invitation: false },
    menus: [],
    queues: [],
    owners: [],
  });
  return renderSection(homeSelection(false).selection);
};

const lineButton = (renderer: ReturnType<typeof create>) =>
  renderer.root
    .findAllByType("Press" as never)
    .find((press) => /listen/.test(String(press.props.accessibilityLabel)));

test("choosing an orbit only changes the grid; the song starts the queue", async () => {
  const renderer = await renderWithLine(null);
  const evaButton = renderer.root
    .findAllByType("Press" as never)
    .find((p) => p.props.accessibilityLabel === "Eva");
  act(() => evaButton!.props.onPress());
  assert.deepEqual(harness.queues, []);
  const cards = songCards(renderer);
  assert.equal(cards[0]!.props.overlay, true);
  act(() => cards[2]!.props.onPress());
  assert.deepEqual(harness.queues, [["eva", 2]]);
  await act(async () => renderer.unmount());
});

test("a person listening has the line under their name, and a tap plays that song", async () => {
  Object.assign(harness, { played: [], songMenus: [] });
  const renderer = await renderWithLine({ kind: "listening", song: playing });
  const line = lineButton(renderer)!;
  assert.equal(line.props.accessibilityLabel, "Eva is listening to Civil War");
  const texts = line.findAllByType("Text" as never).map((text) => text.props.children);
  assert.deepEqual(texts, ["Listening · Civil War — Guns N' Roses"]);

  act(() => line.props.onPress());
  assert.deepEqual(harness.played, [playing], "the line's song, played");
  assert.deepEqual(harness.queues, [], "no Magic Queue");
  await act(async () => renderer.unmount());
});

test("a long press on the line opens the song's own menu", async () => {
  Object.assign(harness, { played: [], songMenus: [] });
  const renderer = await renderWithLine({ kind: "listened", song: playing, minutes: 23 });
  const line = lineButton(renderer)!;
  assert.equal(line.props.accessibilityLabel, "Eva listened to Civil War 23");
  assert.deepEqual(
    line.findAllByType("Text" as never).map((text) => text.props.children),
    ["Listened 23 min ago · Civil War — Guns N' Roses"],
  );

  act(() => line.props.onLongPress());
  assert.deepEqual(harness.songMenus, [playing]);
  assert.deepEqual(harness.menus, [], "not an orbit song's menu");
  assert.deepEqual([harness.played, harness.queues], [[], []]);
  await act(async () => renderer.unmount());
});

test("without a line, the head has no line button", async () => {
  const renderer = await renderWithLine(null);
  assert.equal(lineButton(renderer), undefined);
  await act(async () => renderer.unmount());
});

test("the listening line flows Wave's waves at its text size in the accent colour, on repeat", async () => {
  Object.assign(harness, { reduceMotion: false, repeats: [], flows: [] });
  const renderer = await renderWithLine({ kind: "listening", song: playing });
  assert.deepEqual(harness.flows, [false, true], "still first: its frames are drawn after (#2705)");
  const [mark] = renderer.root.findAllByType("WaveMark" as never);
  assert.equal(mark!.props.size, 13 * 2, "the footnote's size at the font scale");
  assert.equal(mark!.props.colour, "colour:accent");
  assert.equal(mark!.props.flow.running, true);
  const [repeat] = harness.repeats;
  assert.deepEqual([repeat!.animation.to, repeat!.times, repeat!.reverse], [1, -1, false]);
  assert.equal(repeat!.animation.options.easing, "linear");
  await act(async () => renderer.unmount());
});

test("the waves stand still while Home is out of sight, and flow again once it's back", async () => {
  Object.assign(harness, { reduceMotion: false, repeats: [], cancels: 0, visible: false });
  const renderer = await renderWithLine({ kind: "listening", song: playing });
  const mark = () => renderer.root.findAllByType("WaveMark" as never)[0]!;
  assert.equal(mark().props.flow, undefined, "drawn out of sight: the still mark");
  assert.deepEqual(harness.repeats, []);

  await act(async () => {
    harness.visible = true;
    for (const listener of harness.sightListeners) listener(true);
  });
  assert.equal(mark().props.flow.running, true);
  assert.equal(harness.repeats.length, 1);

  await act(async () => {
    harness.visible = false;
    for (const listener of harness.sightListeners) listener(false);
  });
  assert.equal(mark().props.flow, undefined, "a pushed screen, Now Playing, a tab, the background");
  assert.equal(harness.cancels, 1, "the repeat is cancelled");

  await act(async () => {
    harness.visible = true;
    for (const listener of harness.sightListeners) listener(true);
  });
  assert.equal(mark().props.flow.running, true);
  assert.equal(harness.repeats.length, 2, "it flows again");
  await act(async () => renderer.unmount());
});

test("under Reduce motion the waves stand still, and a listened line has none", async () => {
  Object.assign(harness, { reduceMotion: true, repeats: [] });
  const still = await renderWithLine({ kind: "listening", song: playing });
  const [mark] = still.root.findAllByType("WaveMark" as never);
  assert.equal(mark!.props.flow, undefined);
  assert.deepEqual(harness.repeats, []);
  await act(async () => still.unmount());
  harness.reduceMotion = false;
  const listened = await renderWithLine({ kind: "listened", song: playing, minutes: 5 });
  assert.deepEqual(listened.root.findAllByType("WaveMark" as never), []);
  await act(async () => listened.unmount());
});

test("All finds a chosen person across accents and opens their grid without starting playback", async () => {
  const original = harness.shown;
  const luz = {
    ...eva,
    name: "Lúz",
    accountId: "luz",
    summary: { ...eva.summary, orbit: [song("luz", "Luz song")] },
  };
  harness.shown = {
    carousels: [
      { orbit: eva, line: null },
      { orbit: luz, line: null },
    ],
    edit: [],
    invitation: false,
  };
  harness.queues = [];
  const selection = homeSelection(false).selection;
  let home: ReturnType<typeof create> | undefined;
  let list: ReturnType<typeof create> | undefined;
  let closed = false;
  try {
    await act(async () => {
      home = create(
        createElement(OtherOrbitsSection, {
          title: "Orbits",
          selection: selection as never,
          ownGrid: createElement("own-grid"),
        }),
      );
    });
    assert.equal(songCards(home!).length, 0);
    const action = home!.root.findByType("TitledSection" as never).props.action;
    assert.equal(action.label, "All (3)");
    act(() => action.onPress());
    act(() => {
      list = create(
        harness.overlay!.render(() => {
          closed = true;
        }),
      );
    });
    const field = list!.root.findByType("TextField" as never);
    assert.ok(field.props.style.minHeight > 48, "the search field grows with larger text");
    act(() => field.props.onChangeText("lUz"));
    const matches = list!.root.findAllByType("Press" as never);
    assert.equal(matches.length, 1);
    act(() => matches[0]!.props.onPress());
    assert.equal(closed, true);
    assert.equal(songCards(home!)[0]!.props.title, "Luz song");
    assert.deepEqual(harness.queues, []);
    act(() =>
      home!.root
        .findAllByType("Press" as never)
        .find((p) => p.props.accessibilityLabel === "Mine")!
        .props.onPress(),
    );
    assert.equal(songCards(home!).length, 0);
    assert.deepEqual(harness.queues, []);
  } finally {
    act(() => {
      home?.unmount();
      list?.unmount();
    });
    harness.shown = original;
  }
});

test("a layout that showed other people first still lets me return to my own orbit", async () => {
  const selection = homeSelection(false).selection;
  let home!: ReturnType<typeof create>;
  await act(async () => {
    home = create(
      createElement(OtherOrbitsSection, {
        title: "Orbits",
        selection: selection as never,
        ownGrid: createElement("own-grid"),
        preferOthers: true,
      }),
    );
  });
  try {
    assert.equal(songCards(home)[0]?.props.title, "First");
    act(() =>
      home.root
        .findAllByType("Press" as never)
        .find((p) => p.props.accessibilityLabel === "Mine")!
        .props.onPress(),
    );
    assert.equal(songCards(home).length, 0);
  } finally {
    act(() => home.unmount());
  }
});

test("the initial shared orbit follows its person when the strip reorders", async () => {
  const original = harness.shown;
  const luz = {
    ...eva,
    accountId: "luz",
    name: "Luz",
    summary: { ...eva.summary, orbit: [song("luz", "Luz song")] },
  };
  const show = (people: ServedOrbit[]) => {
    harness.shown = {
      carousels: people.map((orbit) => ({ orbit, line: null })),
      edit: [],
      invitation: false,
    };
  };
  const offsets: number[] = [];
  const selection = homeSelection(false).selection;
  const section = () =>
    createElement(OtherOrbitsSection, { title: "Orbits", selection: selection as never });
  let home!: ReturnType<typeof create>;
  try {
    show([eva, luz]);
    await act(async () => {
      home = create(section(), {
        createNodeMock: ({ type }) =>
          type === "HeldScrollView"
            ? { scrollTo: ({ x }: { x: number }) => offsets.push(x) }
            : null,
      });
    });
    act(() =>
      home.root
        .findByType("HeldScrollView" as never)
        .props.onLayout({ nativeEvent: { layout: { width: 160 } } }),
    );
    show([luz, eva]);
    act(() => home.update(section()));
    assert.equal(songCards(home)[0]?.props.title, "First");
    assert.ok((offsets.at(-1) ?? 0) > 0);
    show([luz]);
    act(() => home.update(section()));
    assert.equal(songCards(home)[0]?.props.title, "Luz song");
  } finally {
    act(() => home?.unmount());
    harness.shown = original;
  }
});

test("a grid swipe follows the photo order, includes Mine and keeps a single grid active", async (t) => {
  const original = harness.shown;
  const luz = {
    ...eva,
    accountId: "luz",
    name: "Luz",
    summary: { ...eva.summary, orbit: [song("light", "Luz song")] },
  };
  harness.shown = {
    carousels: [eva, luz].map((orbit) => ({ orbit, line: null })),
    edit: [],
    invitation: false,
  };
  harness.queues = [];
  let tree!: ReturnType<typeof create>;
  t.after(() => {
    act(() => tree?.unmount());
    harness.shown = original;
  });
  const section = (selecting: boolean) =>
    createElement(OtherOrbitsSection, {
      title: "Orbits",
      selection: homeSelection(selecting).selection as never,
      ownGrid: createElement("own-grid"),
    });
  await act(async () => {
    tree = create(section(false));
  });
  const detector = () => tree.root.findByType("gesture" as never);
  const pan = () => detector().props.gesture;
  const swipe = (translationX: number, velocityX = 0, canceled = false) =>
    act(() => pan().onDeactivate({ translationX, velocityX, canceled }));
  const selected = () =>
    tree.root
      .findAllByType("Press" as never)
      .filter((p) => p.props.accessibilityState?.selected)
      .map((p) => p.props.accessibilityLabel);
  assert.equal(detector().findAllByType("HeldScrollView" as never).length, 0);
  assert.deepEqual(pan().activeOffsetX, [-24, 24]);
  assert.deepEqual(pan().failOffsetY, [-12, 12]);
  assert.equal(pan().enabled.get(), true);
  assert.deepEqual(selected(), ["Mine"]);
  swipe(200);
  swipe(-30);
  swipe(-200, 0, true);
  harness.held = true;
  swipe(-200);
  delete harness.held;
  assert.deepEqual(selected(), ["Mine"]);
  swipe(-200);
  assert.deepEqual(selected(), ["Eva"]);
  assert.equal(songCards(tree).length, 9);
  assert.equal(tree.root.findAllByType("own-grid" as never).length, 0);
  swipe(-32, -700);
  assert.deepEqual(selected(), ["Luz"]);
  assert.deepEqual(
    songCards(tree).map((card) => card.props.title),
    ["Luz song"],
  );
  swipe(-200);
  assert.deepEqual(selected(), ["Luz"]);
  swipe(200);
  assert.deepEqual(selected(), ["Eva"]);
  await act(async () => tree.update(section(true)));
  assert.equal(pan().enabled, false);
  swipe(200);
  assert.deepEqual(selected(), ["Eva"]);
  await act(async () => tree.update(section(false)));
  swipe(200);
  assert.deepEqual(selected(), ["Mine"]);
  assert.equal(tree.root.findAllByType("own-grid" as never).length, 1);
  assert.equal(songCards(tree).length, 0);
  assert.deepEqual(harness.queues, []);
});
