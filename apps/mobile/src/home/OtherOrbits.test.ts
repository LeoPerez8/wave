import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement, type ComponentProps } from "react";
import { act, create } from "react-test-renderer";

import { UNDERLINE_WAVE, type OrbitSong, type ServedOrbit } from "@wave/core";

import {
  countingReanimated,
  loadWithStubs,
  nativeStubs,
  stubModule,
} from "../perf/renderHarness.ts";

Object.assign(globalThis, {
  IS_REACT_ACT_ENVIRONMENT: true,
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
    playback: { item: null, isPlaying: false },
    played: [] as unknown[],
    songMenus: [] as unknown[],
    visible: true,
    sightListeners: new Set<(visible: boolean) => void>(),
  },
});

interface Harness {
  deferred?: (() => void)[];
  blur?: () => void;
  held?: boolean;
  free?: () => void;
  overlay?: { render: (close: () => void) => React.ReactElement };
  playback: {
    item: { id: string; title: string; artist: string } | null;
    isPlaying: boolean;
    listening?: { listenedMs: number };
  };
  history?: unknown;
  ownPlay?: unknown;
  ownMenu?: string;
  shown: unknown;
  covers: Map<string, { library: string }>;
  cards: string[];
  menus: [string, number, unknown, unknown][];
  queues: [string, number | "all"][];
  owners: { summary: { orbit: OrbitSong[] } }[];
  reduceMotion: boolean;
  played: OrbitSong[];
  songMenus: OrbitSong[];
  visible: boolean;
  sightListeners: Set<(visible: boolean) => void>;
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
    "@tabler/icons-react-native/IconCheck": stubModule(
      `import { createElement } from ${reactModule}; export default props => createElement("IconCheck", props);`,
    ),
    "expo-router": stubModule(
      `export const useFocusEffect = effect => { ${shared}.blur = effect(); };`,
    ),
    "react-native-gesture-handler": stubModule(`
       import { createElement } from ${reactModule};
       export const GestureDetector = props => createElement("gesture", props);
       export const usePanGesture = config => config;
    `),
    "react-native-worklets": stubModule(
      `export const scheduleOnRN = (fn, ...args) => {
        const later = ${shared}.deferred;
        if (later) later.push(() => fn(...args));
        else fn(...args);
      };`,
    ),
    // The shared marks and swaps have their own tests: here, only what they show.
    "@/motion/MotionSwap": stubModule("export const MotionSwap = ({ children }) => children;"),
    "@/motion/MotionPresence": stubModule(
      "export const MotionPresence = ({ shown, children }) => (shown ? children : null);",
    ),
    "@/motion/heldTouchFree": stubModule(
      `export const heldTouchFree = {get: () => !${shared}.held};`,
    ),
    "@/lib/interactionCounts": stubModule("export const countInteraction = () => {};"),
    "@/lib/backgroundWork": stubModule(
      `export const whenFree = (run) => { ${shared}.free = run; return () => { if (${shared}.free === run) ${shared}.free = undefined; }; };`,
    ),
    // Android's: the pages on each side are mounted, and only its surface draws them.
    "@/motion/LiquidDrag": stubModule(`
      import { createElement } from ${reactModule};
      const Page = (props) => createElement("page", props, props.children);
      export const LiquidDrag = ({ before, after, children, page, slot, ...props }) =>
        createElement("drag", { page, ...props }, [
          createElement(Page, { key: slot - 1 }, before),
          createElement(Page, { key: slot, inPlace: true }, children),
          createElement(Page, { key: slot + 1 }, after),
        ]);
    `),
    "react-native": stubModule(
      `export const View = "view";
       export const useWindowDimensions = () => ({ fontScale: 2, width: 400, height: 800 });`,
    ),
    "react-native-reanimated": stubModule(
      `export * from "${countingReanimated}";
      export {default} from "${countingReanimated}";
      export const useReducedMotion = () => ${shared}.reduceMotion;`,
    ),
    "@/glass/waveGlass": host("NativeWaveUnderline"),
    "@/library/sharedQueries": stubModule(
      `export const libraryQuery=key=>key; export const useLibraryQuery=(query)=>query?${shared}.history ?? null:null;`,
    ),
    "@/library/LibraryStore": stubModule("export const LibraryStore={};"),
    "@/songs/mixedSongs": stubModule(
      `export const openMixedSongActions=item=>{${shared}.ownMenu=item;};`,
    ),
    "@/playback/Player": stubModule(`export const playbackState = {get:()=>${shared}.playback};`),
    "@/playback/Queue": stubModule(
      `export const queueState = {get:()=>({context:{kind:"magicQueue",id:"active"},index:0,entries:[{key:"entry",trackId:"71"}]})};`,
    ),
    "@/playback/actions": stubModule(
      `export const playTrackIds=(...args)=>{${shared}.ownPlay=args;};export const playDiscoverSongs=(...args)=>{${shared}.ownPlay=args;};`,
    ),
    "@/playback/ActionsMenu": stubModule(
      `export const openQueuedSongActions = id=>{${shared}.ownMenu=id;};`,
    ),
    "@/sync/ownAccount": stubModule("export const useOwnAccount=()=>null;"),
    "@/motion/HeldScrollLock": host("HeldScrollView"),
    "@/components/TextField": host("TextField"),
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
      `export const CELL = 8, FOOTNOTE_LINE=18; export const grid={margin:24};export const twoLineRowHeight = () => 56;`,
    ),
    "@/catalog/TitledSection": host("TitledSection"),
    "@/components/ArrangementEditor": host("ArrangementEditor"),
    "@/components/IconButton": host("IconButton"),
    "@/components/Text": host("Text"),
    "@/components/TextButton": host("TextButton"),
    "@/localisation/localisation": stubModule(
      `const localisation = { strings: { playbackText: {unknownArtist:"Unknown artist"},home: { otherOrbits: {liveName:name=>name+" (live)",
         edit: "Edit", mine:"Mine",all:n=>"All ("+n+")",play: (name) => "Play " + name,
         startFrom: (title, credit, name) => title + ", " + credit + ", " + name,
         line: (line) => line.kind === "listening"
           ? "Listening now · " + line.song.title + " — " + line.song.credit
           : "Last played · " + line.song.title + " — " + line.song.credit,
         lineLabel: (name, line) => line.kind === "listening"
           ? (name === null ? "You are" : name + " is") + " listening to " + line.song.title
           : (name ?? "You") + " last listened to " + line.song.title,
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
       export const useSightedSelector = (store,select)=>select(store.get()); export const useScreenSight = () => sight;`,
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
    const entering = lineButton(renderer)!.find(
      (node) => node.type === ("view" as never) && typeof node.props.entering === "function",
    );
    assert.equal(entering.props.entering().initialValues.opacity, 0);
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
  assert.deepEqual(texts, ["Listening now · Civil War — Guns N' Roses"]);

  act(() => line.props.onPress());
  assert.deepEqual(harness.played, [playing], "the line's song, played");
  assert.deepEqual(harness.queues, [], "no Magic Queue");
  await act(async () => renderer.unmount());
});

test("a long press on the line opens the song's own menu", async () => {
  Object.assign(harness, { played: [], songMenus: [] });
  const renderer = await renderWithLine({ kind: "listened", song: playing, minutes: 23 });
  const line = lineButton(renderer)!;
  assert.equal(line.props.accessibilityLabel, "Eva last listened to Civil War");
  assert.deepEqual(
    line.findAllByType("Text" as never).map((text) => text.props.children),
    ["Last played · Civil War — Guns N' Roses"],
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

test("the ring slides to the person chosen, and is simply there where the strip opens", async (t) => {
  const original = harness.shown;
  harness.shown = {
    carousels: ["eva", "luz"].map((accountId) => ({
      orbit: { ...eva, accountId, name: accountId },
      line: null,
    })),
    invitation: false,
    edit: [],
  };
  const tree = await renderSection(homeSelection(false).selection);
  t.after(() => {
    act(() => tree.unmount());
    harness.shown = original;
  });
  const ring = () =>
    tree.root.find(
      (node) => node.type === "view" && /border-foreground/.test(node.props.className ?? ""),
    ).props.style[1].transform[0].translateX;
  const opened = ring();
  const props = tree.root.findByType(OtherOrbitsSection).props as ComponentProps<
    typeof OtherOrbitsSection
  >;
  act(() => tree.root.findByProps({ accessibilityLabel: "luz" }).props.onPress());
  act(() => tree.update(createElement(OtherOrbitsSection, props)));
  assert.ok(ring() > opened);
});

test("each live portrait has the native underline sized by its own name, even when unselected", async (t) => {
  const original = harness.shown;
  const live = { kind: "listening", song: playing };
  harness.shown = {
    carousels: [
      { orbit: eva, line: null },
      { orbit: { ...eva, accountId: "luz", name: "Luz" }, line: live },
      { orbit: { ...eva, accountId: "jo", name: "Jo" }, line: live },
    ],
    invitation: false,
    edit: [],
  };
  const tree = await renderSection(homeSelection(false).selection);
  t.after(() => {
    act(() => tree.unmount());
    harness.shown = original;
  });
  const strip = tree.root.findByType("HeldScrollView" as never);
  const portrait = strip.findByProps({ accessibilityLabel: "Luz (live)" });
  const padding = portrait.props.style.paddingBottom;
  assert.ok(padding >= 1);
  assert.equal(padding + (strip.props.style?.marginBottom ?? 0), 0);
  const wave = () => tree.root.findAllByType("NativeWaveUnderline" as never);
  assert.equal(wave().length, 2);
  for (const mark of wave()) {
    assert.equal(mark.props.color, "colour:highlight");
    assert.equal(mark.props.animating, true);
    assert.equal(mark.props.style.height, UNDERLINE_WAVE.amplitude * 2 + UNDERLINE_WAVE.stroke);
    assert.equal(mark.props.style.left, 0);
    assert.equal(mark.props.style.right, 0);
    assert.equal(mark.props.style.bottom, -1);
    assert.equal(mark.props.pointerEvents, "none");
    const nameBox = tree.root.find(
      (node) =>
        node.type === "view" &&
        node.props.style?.maxWidth === "100%" &&
        node.findAllByType("NativeWaveUnderline" as never).includes(mark),
    );
    assert.equal(nameBox.props.style.width, undefined);
    assert.equal(nameBox.props.style.paddingBottom ?? 0, 0);
    assert.equal(nameBox.findByType("Text" as never).props.tone, "highlight");
    assert.equal(nameBox.props.style.maxWidth, "100%");
    assert.equal(nameBox.findByType("Text" as never).props.numberOfLines, 1);
  }
  assert.equal(lineButton(tree), undefined);
  const space = () =>
    tree.root.findAll((node) => node.type === "view" && node.props.style?.minHeight === 36).length;
  assert.equal(space(), 1);
  act(() => tree.root.findByProps({ accessibilityLabel: "Luz (live)" }).props.onPress());
  assert.equal(space(), 1);
  assert.equal(tree.root.findByProps({ children: "Luz" }).props.tone, "highlight");
  assert.equal(lineButton(tree)!.findByType("Text" as never).props.tone, "highlight");
  assert.equal(lineButton(tree)!.findAllByType("NativeWaveUnderline" as never).length, 0);
});

test("the live underline pauses offscreen and under Reduce motion, and disappears after playback", async () => {
  harness.visible = false;
  const tree = await renderWithLine({ kind: "listening", song: playing });
  const mark = () => tree.root.findByType("NativeWaveUnderline" as never).props;
  assert.equal(mark().animating, false);
  act(() => {
    harness.visible = true;
    for (const listener of harness.sightListeners) listener(true);
  });
  assert.equal(mark().animating, true);
  act(() => tree.unmount());
  harness.reduceMotion = true;
  const still = await renderWithLine({ kind: "listening", song: playing });
  assert.equal(still.root.findByType("NativeWaveUnderline" as never).props.animating, false);
  act(() => still.unmount());
  harness.reduceMotion = false;
  const last = await renderWithLine({ kind: "listened", song: playing, minutes: 3000 });
  assert.equal(last.root.findAllByType("NativeWaveUnderline" as never).length, 0);
  assert.equal(lineButton(last)!.findByType("Text" as never).props.tone, "secondary");
  act(() => last.unmount());
});

test("Mine follows real playback and never reports a queued but unheard song", async (t) => {
  const original = harness.shown;
  harness.shown = { carousels: [{ orbit: eva, line: null }], invitation: false, edit: [] };
  const item = { id: "entry", title: "Song", artist: "Credit" };
  harness.playback = { item, isPlaying: false };
  const section = () =>
    createElement(OtherOrbitsSection, {
      title: "Orbits",
      selection: homeSelection(false).selection as never,
      ownGrid: createElement("own-grid"),
    });
  let tree!: ReturnType<typeof create>;
  await act(async () => {
    tree = create(section());
  });
  t.after(() => {
    act(() => tree.unmount());
    harness.shown = original;
    harness.playback = { item: null, isPlaying: false };
    delete harness.history;
  });
  assert.equal(lineButton(tree), undefined);
  harness.playback = { item, isPlaying: true };
  act(() => tree.update(section()));
  assert.equal(lineButton(tree)!.props.accessibilityLabel, "You are listening to Song");
  assert.equal(tree.root.findAllByType("NativeWaveUnderline" as never).length, 1);
  act(() => lineButton(tree)!.props.onPress());
  act(() => lineButton(tree)!.props.onLongPress());
  assert.deepEqual(harness.ownPlay, [[71], new Set(), 0, { kind: "listeningNow", id: null }]);
  assert.ok(tree.root.findByProps({ accessibilityLabel: "Mine (live)" }));
  assert.equal(harness.ownMenu, "71");
  harness.history = {
    snapshot: { title: "Older", artist: "Older artist" },
    song: null,
    streamedSong: null,
  };
  harness.playback = { item: { ...item, artist: "" }, isPlaying: true };
  act(() => tree.update(section()));
  assert.match(lineButton(tree)!.findByType("Text" as never).props.children, /Unknown artist/);
  harness.playback = { item: { ...item, id: "other" }, isPlaying: true };
  act(() => tree.update(section()));
  assert.equal(lineButton(tree), undefined);
  assert.equal(tree.root.findAllByType("NativeWaveUnderline" as never).length, 0);
  delete harness.history;
  harness.playback = { item, isPlaying: false, listening: { listenedMs: 1500 } };
  act(() => tree.update(section()));
  assert.equal(lineButton(tree)!.props.accessibilityLabel, "You last listened to Song");
  harness.playback = { item: null, isPlaying: false };
  act(() => tree.update(section()));
  assert.equal(lineButton(tree), undefined);
  const song = { id: 42, title: "Earlier", artist: "Artist" };
  harness.history = { snapshot: song, song, streamedSong: null };
  act(() => tree.update(section()));
  assert.equal(lineButton(tree)!.props.accessibilityLabel, "You last listened to Earlier");
  act(() => lineButton(tree)!.props.onPress());
  act(() => lineButton(tree)!.props.onLongPress());
  assert.deepEqual(harness.ownPlay, [
    [{ source: "library", track: song }],
    0,
    { kind: "listeningNow", id: null },
  ]);
  assert.deepEqual(harness.ownMenu, { source: "library", track: song });
  harness.history = {
    snapshot: song,
    song: null,
    streamedSong: null,
    recordingKey: "removed",
    videoId: null,
    durationMs: 200000,
  };
  act(() => tree.update(section()));
  act(() => lineButton(tree)!.props.onPress());
  act(() => lineButton(tree)!.props.onLongPress());
  assert.equal(harness.played.at(-1)?.recordingKey, "removed");
  assert.deepEqual(harness.songMenus.at(-1), harness.played.at(-1));
  assert.equal(tree.root.findAllByType("NativeWaveUnderline" as never).length, 0);
});

test("an open picker follows starts and pauses for Mine and friends without resetting search", async (t) => {
  const original = harness.shown;
  const selection = homeSelection(false).selection;
  const renderHome = () =>
    createElement(OtherOrbitsSection, {
      title: "Orbits",
      selection: selection as never,
      ownGrid: createElement("own-grid"),
    });
  let home!: ReturnType<typeof create>;
  let list!: ReturnType<typeof create>;
  const update = (live: boolean) => {
    harness.playback = { item: { id: "entry", title: "Song", artist: "Artist" }, isPlaying: live };
    harness.shown = {
      carousels: [{ orbit: eva, line: live ? { kind: "listening", song: playing } : null }],
      invitation: false,
      edit: [],
    };
  };
  update(false);
  t.after(() => {
    act(() => {
      list?.unmount();
      home?.unmount();
    });
    harness.shown = original;
    harness.playback = { item: null, isPlaying: false };
  });
  await act(async () => {
    home = create(renderHome());
  });
  act(() => home.root.findByType("TitledSection" as never).props.action.onPress());
  act(() => {
    list = create(harness.overlay!.render(() => {}));
  });
  const names = () =>
    list.root.findAllByType("Press" as never).map((row) => row.props.accessibilityLabel);
  assert.deepEqual(names(), ["Mine", "Eva"]);
  const mine = () => list.root.findAllByType("Press" as never)[0]!;
  assert.equal(mine().findByType("AccountPhoto" as never).props.size, 36);
  assert.equal(mine().findByType("Text" as never).props.tone, "foreground");
  assert.equal(mine().findAllByType("NativeWaveUnderline" as never).length, 0);
  assert.equal(mine().findAllByType("IconCheck" as never).length, 1);
  update(true);
  act(() => home.update(renderHome()));
  assert.deepEqual(names(), ["Mine (live)", "Eva (live)"]);
  assert.equal(mine().findByType("Text" as never).props.tone, "highlight");
  assert.equal(mine().findAllByType("NativeWaveUnderline" as never).length, 1);
  assert.equal(mine().findAllByType("IconCheck" as never).length, 1);
  act(() => list.root.findByType("TextField" as never).props.onChangeText("ev"));
  update(false);
  act(() => home.update(renderHome()));
  assert.deepEqual(names(), ["Eva"]);
  act(() => list.root.findByType("TextField" as never).props.onChangeText(""));
  assert.deepEqual(names(), ["Mine", "Eva"]);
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
      { orbit: eva, line: { kind: "listening", song: playing } },
      { orbit: luz, line: { kind: "listening", song: playing } },
    ],
    edit: [],
    invitation: false,
  };
  harness.queues = [];
  harness.playback = { item: { id: "entry", title: "Now", artist: "Artist" }, isPlaying: true };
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
    const selectedRow = list!.root
      .findAllByType("Press" as never)
      .find((row) => row.props.accessibilityState?.selected);
    assert.ok(selectedRow, "All marks the person whose orbit is open");
    assert.equal(selectedRow.findAllByType("IconCheck" as never).length, 1);
    const name = selectedRow
      .findAllByType("view" as never)
      .find((view) => view.findAllByType("Text" as never).length > 0);
    assert.equal(
      name?.props.style.flex,
      undefined,
      "the name wrapper does not grow across the picker row",
    );
    assert.equal(name?.props.style.flexShrink, 1, "the selected name yields space to its check");
    assert.equal(selectedRow.findByType("Text" as never).props.tone, "highlight");
    assert.equal(selectedRow.findAllByType("NativeWaveUnderline" as never).length, 1);
    act(() => field.props.onChangeText("lUz"));
    const matches = list!.root.findAllByType("Press" as never);
    assert.equal(matches.length, 1);
    assert.equal(matches[0]!.findByType("Text" as never).props.tone, "highlight");
    assert.equal(matches[0]!.findAllByType("NativeWaveUnderline" as never).length, 1);
    assert.equal(matches[0]!.findAllByType("IconCheck" as never).length, 0);
    act(() => matches[0]!.props.onPress());
    assert.equal(closed, true);
    assert.equal(songCards(home!)[0]!.props.title, "Luz song");
    assert.deepEqual(harness.queues, []);
    act(() =>
      home!.root
        .findAllByType("Press" as never)
        .find((p) => p.props.accessibilityLabel.startsWith("Mine"))!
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
    harness.playback = { item: null, isPlaying: false };
  }
});

test("Home returns to Mine when my grid becomes available after a shared orbit", async () => {
  const selection = homeSelection(false).selection;
  const section = (available: boolean) =>
    createElement(OtherOrbitsSection, {
      title: "Orbits",
      selection: selection as never,
      ownGrid: available ? createElement("own-grid") : null,
    });
  let home!: ReturnType<typeof create>;
  await act(async () => {
    home = create(section(false));
  });
  try {
    assert.equal(songCards(home)[0]?.props.title, "First");
    act(() => home.update(section(true)));
    assert.equal(home.root.findAllByType("own-grid" as never).length, 1);
    act(() =>
      home.root
        .findAllByType("Press" as never)
        .find((p) => p.props.accessibilityLabel === "Eva")!
        .props.onPress(),
    );
    assert.equal(songCards(home)[0]?.props.title, "First");
    act(() => harness.blur!());
    assert.equal(home.root.findAllByType("own-grid" as never).length, 1);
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
  const shown = () =>
    tree.root.find((node) => node.type === ("page" as never) && node.props.inPlace);
  const cardsIn = () => shown().findAllByType("SongCard" as never);
  const quiet = () => act(() => harness.free?.());
  const surface = () => tree.root.findByType("drag" as never).props;
  const finishDrag = () =>
    act(() =>
      (globalThis as unknown as { __waveTimingDone: (ok: boolean) => void }).__waveTimingDone(true),
    );
  assert.equal(songCards(tree).length, 0, "Home's first frames mount one grid");
  await quiet();
  assert.equal(songCards(tree).length, 9, "the next one waits mounted");
  assert.equal(cardsIn().length, 0);

  // A drag, a pause and a cancel: React hears nothing of it until the end, and then nothing changes.
  const before = surface();
  const drawn = harness.cards.length;
  pan().onUpdate({ translationX: -140, velocityX: -450, y: 85 });
  assert.ok(surface().progress.get() > 0);
  const clock = t.mock.method(Date, "now", () => 1000);
  pan().onUpdate({ translationX: -140, velocityX: -650, y: 85 });
  clock.mock.mockImplementation(() => 1100);
  swipe(-140, 0, true);
  clock.mock.restore();
  assert.equal(surface().speed.get(), 0, "a pause clears the last flick velocity");
  finishDrag();
  assert.deepEqual(selected(), ["Mine"]);
  assert.equal(surface(), before, "no commit");
  assert.equal(harness.cards.length, drawn);
  assert.equal(surface().progress.get(), 0);

  swipe(200);
  swipe(-30);
  swipe(-200, 0, true);
  harness.held = true;
  swipe(-200);
  delete harness.held;
  assert.deepEqual(selected(), ["Mine"]);

  const incoming = songCards(tree)[0];
  pan().onUpdate({ translationX: -190, velocityX: -650, y: 82 });
  swipe(-200);
  assert.equal(surface(), before, "nor as it is let go");
  finishDrag();
  assert.deepEqual(selected(), ["Eva"]);
  assert.ok(cardsIn()[0] === incoming, "the grid that waited becomes the active one in place");
  assert.equal(cardsIn().length, 9);
  assert.notEqual(surface().dragged.get(), surface().page, "the drag was the last page's");
  assert.equal(tree.root.findAllByType("own-grid" as never).length, 1, "the one it left stays");
  assert.equal(shown().findAllByType("own-grid" as never).length, 0);
  assert.equal(songCards(tree).length, 9, "the one after mounts later");
  // #3375: the next finger is already down, so no background turn can run.
  // The video moves 526 px left over a ~960 px grid before reversing.
  const across = { translationX: -192, velocityX: -300, y: 70 };
  act(() => pan().onActivate?.(across));
  pan().onUpdate(across);
  assert.ok(surface().progress.get() > 0.5);
  assert.equal(songCards(tree).length, 10, "the next grid follows the finger before idle");
  assert.deepEqual(selected(), ["Eva"], "the drag can still reverse");

  pan().onUpdate({ translationX: 145, velocityX: 210, y: 70 });
  assert.ok(surface().progress.get() < 0);
  pan().onUpdate({ translationX: -140, velocityX: -700, y: 70 });
  swipe(-32, -700);
  finishDrag();
  assert.deepEqual(selected(), ["Luz"]);
  assert.deepEqual(
    cardsIn().map((card) => card.props.title),
    ["Luz song"],
  );
  swipe(-200);
  assert.deepEqual(selected(), ["Luz"]);
  pan().onUpdate({ translationX: 0, velocityX: 0, y: 70 });
  swipe(200);
  assert.deepEqual(selected(), ["Eva"]);
  await act(async () => tree.update(section(true)));
  assert.equal(pan().enabled, false);
  swipe(200);
  assert.deepEqual(selected(), ["Eva"]);
  await act(async () => tree.update(section(false)));
  swipe(200);
  assert.deepEqual(selected(), ["Mine"]);
  assert.equal(shown().findAllByType("own-grid" as never).length, 1);

  await quiet();
  const mine = tree.root.findByType("own-grid" as never);
  act(() => pan().onUpdate({ translationX: -190, velocityX: -650, y: 82 }));
  swipe(-200);
  act(() => {
    harness.blur?.();
  });
  assert.ok(
    tree.root.findByType("own-grid" as never) === mine,
    "leaving Home keeps the drawn grid",
  );
  assert.equal(surface().progress.get(), 0);
  finishDrag();
  assert.deepEqual(selected(), ["Mine"], "Home left mid-swipe stays where it was");
  assert.deepEqual(harness.queues, []);
});

test("a swipe lets go of its drag when the person changes under it, or no neighbour was drawn", async (t) => {
  const original = harness.shown;
  harness.shown = { carousels: [{ orbit: eva, line: null }], edit: [], invitation: false };
  let tree!: ReturnType<typeof create>;
  t.after(() => {
    act(() => tree?.unmount());
    harness.shown = original;
  });
  await act(async () => {
    tree = create(
      createElement(OtherOrbitsSection, {
        title: "Orbits",
        selection: homeSelection(false).selection as never,
        ownGrid: createElement("own-grid"),
      }),
    );
  });
  const pan = () => tree.root.findByType("gesture" as never).props.gesture;
  const surface = () => tree.root.findByType("drag" as never).props;
  const faces = () =>
    tree.root
      .findAllByType("Press" as never)
      .filter((press) => press.props.accessibilityState !== undefined);
  const chosen = () =>
    faces().find((press) => press.props.accessibilityState.selected)?.props.accessibilityLabel;
  const letGo = (translationX: number) =>
    act(() => pan().onDeactivate({ translationX, velocityX: 0, canceled: false }));
  const atRest = () => [surface().progress.get(), surface().target.get()];

  // Swiped before the next grid had mounted: the person changes within the same slot.
  pan().onUpdate({ translationX: -200, velocityX: 0, y: 85 });
  letGo(-200);
  assert.equal(chosen(), "Eva");
  assert.notEqual(surface().dragged.get(), surface().page);
  assert.deepEqual(atRest(), [0, 0], "nothing of the drag is left after the switch");

  // Mine is tapped while a swipe settles.
  await act(() => harness.free?.());
  pan().onUpdate({ translationX: 200, velocityX: 0, y: 85 });
  letGo(200);
  act(() => faces()[0]!.props.onPress());
  assert.equal(chosen(), "Mine");
  // Return to Eva before her old completion gets a turn on JS.
  act(() => faces()[1]!.props.onPress());
  act(() =>
    (globalThis as unknown as { __waveTimingDone: (ok: boolean) => void }).__waveTimingDone(true),
  );
  assert.equal(chosen(), "Eva", "the late completion cannot pick Mine again");
  assert.notEqual(surface().dragged.get(), surface().page);
  assert.deepEqual(atRest(), [0, 0]);
});

test("a quick second swipe never leaks into the fourth grid when it mounts later", async (t) => {
  const original = harness.shown;
  harness.shown = {
    carousels: ["Eva", "Luz", "Rui"].map((name) => ({
      orbit: { ...eva, name, accountId: name.toLowerCase() },
      line: null,
    })),
    edit: [],
    invitation: false,
  };
  let tree!: ReturnType<typeof create>;
  t.after(() => {
    act(() => tree?.unmount());
    harness.shown = original;
  });
  await act(async () => {
    tree = create(
      createElement(OtherOrbitsSection, {
        title: "Orbits",
        selection: homeSelection(false).selection as never,
        ownGrid: createElement("own-grid"),
      }),
    );
  });
  const pan = () => tree.root.findByType("gesture" as never).props.gesture;
  const surface = () => tree.root.findByType("drag" as never).props;
  const next = () => {
    pan().onUpdate({ translationX: -160, velocityX: -700, y: 85 });
    act(() => pan().onDeactivate({ translationX: -160, velocityX: -700, canceled: false }));
  };
  await act(() => harness.free?.());
  next();
  act(() =>
    (globalThis as unknown as { __waveTimingDone: (ok: boolean) => void }).__waveTimingDone(true),
  );
  // The next grid isn't mounted yet. Delay the JS-to-UI reset until after React commits.
  const progress = surface().progress;
  const clear = progress.set;
  t.mock.method(progress, "set", (n: number) => {
    if (n !== 0) clear(n);
  });
  next();
  await act(() => harness.free?.());
  assert.equal(
    tree.root.findByProps({ accessibilityLabel: "Luz" }).props.accessibilityState.selected,
    true,
  );
  assert.ok(surface().children[2].props.children, "Rui now waits beside Luz");
  assert.equal(
    surface().dragged.get() === surface().page ? progress.get() : 0,
    0,
    "the resting grid must not show any part of Rui",
  );
});

test("two quick swipes count from successive people even before the first landing", async (t) => {
  const original = harness.shown;
  harness.shown = {
    carousels: ["Eva", "Luz", "Rui"].map((name) => ({
      orbit: { ...eva, name, accountId: name.toLowerCase() },
      line: null,
    })),
    edit: [],
    invitation: false,
  };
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
  const pan = () => tree.root.findByType("gesture" as never).props.gesture;
  const swipe = (direction = -1, canceled = false) => {
    const event = { translationX: direction * 235, velocityX: direction * 1567, y: 85, canceled };
    act(() => pan().onActivate(event));
    act(() => pan().onUpdate(event));
    act(() => pan().onDeactivate(event));
  };
  const land = () =>
    act(() =>
      (globalThis as unknown as { __waveTimingDone: (ok: boolean) => void }).__waveTimingDone(true),
    );
  const selected = () =>
    tree.root
      .findAllByType("Press" as never)
      .filter((node) => node.props.accessibilityState?.selected)
      .map((node) => node.props.accessibilityLabel);
  await act(() => harness.free?.());
  swipe();
  swipe();
  land();
  await act(() => harness.free?.());
  assert.deepEqual(selected(), ["Luz"], "two 150 ms swipes from Mine reach the third person");
  swipe(1);
  swipe();
  land();
  assert.deepEqual(selected(), ["Luz"], "a reverse swipe returns to the starting person");
  await act(() => harness.free?.());
  swipe(1);
  swipe(1, true);
  land();
  assert.deepEqual(selected(), ["Eva"], "a cancelled second swipe leaves the first intact");
  await act(() => harness.free?.());
  swipe();
  swipe();
  act(() => tree.update(section(true)));
  land();
  assert.deepEqual(selected(), ["Eva"], "selection stops both turns");
  act(() => tree.update(section(false)));
  await act(() => harness.free?.());
  swipe();
  swipe();
  act(() => harness.blur?.());
  land();
  assert.deepEqual(selected(), ["Mine"], "leaving Home retires the queued turn too");
  await act(() => harness.free?.());
  swipe();
  const oldPan = pan();
  land();
  act(() => oldPan.onDeactivate({ translationX: -235, velocityX: -1567, canceled: false }));
  assert.deepEqual(
    selected(),
    ["Luz"],
    "a second lift already in flight can reach JS after landing",
  );

  act(() => harness.blur?.());
  await act(() => harness.free?.());
  const deferred: (() => void)[] = [];
  harness.deferred = deferred;
  try {
    swipe(1);
    swipe();
  } finally {
    delete harness.deferred;
  }
  act(() => deferred.forEach((run) => run()));
  assert.deepEqual(selected(), ["Eva"], "an outward swipe at Mine has no landing to wait for");
  await act(() => harness.free?.());
  swipe();
  land();
  assert.deepEqual(selected(), ["Luz"], "no stale release can turn a later swipe into two");
});

test("Mine fills in directly when there is no other grid to swipe to", async (t) => {
  const original = harness.shown;
  harness.shown = { carousels: [], edit: [], invitation: false };
  let tree!: ReturnType<typeof create>;
  t.after(() => {
    act(() => tree?.unmount());
    harness.shown = original;
  });
  const section = (count: number) =>
    createElement(OtherOrbitsSection, {
      title: "Orbits",
      selection: homeSelection(false).selection as never,
      ownGrid: createElement(
        "own-grid",
        null,
        Array.from({ length: count }, (_, key) => createElement("tile", { key })),
      ),
    });
  await act(async () => {
    tree = create(section(3));
  });
  for (const count of [3, 6, 9]) {
    act(() => tree.update(section(count)));
    assert.equal(tree.root.findAllByType("tile" as never).length, count);
    assert.equal(tree.root.findAllByType("drag" as never).length, 0);
  }
  harness.shown = original;
  act(() => tree.update(section(9)));
  assert.equal(tree.root.findAllByType("drag" as never).length, 1);
  assert.equal(
    tree.root.findByProps({ accessibilityLabel: "Mine" }).props.accessibilityState.selected,
    true,
  );
});
