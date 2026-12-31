import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire, registerHooks } from "node:module";
import { test, type TestContext } from "node:test";
import { createElement, type Context, type ReactElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { iconStubs, stubModule } from "../perf/reactCompilerBuilds.ts";
import type { FlightPlan } from "../motion/flight.ts";
import type { PlaylistAddResult, PlaylistRow } from "@wave/client";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const react = JSON.stringify(import.meta.resolve("react"));
const rows = stubModule(`
  export let rows = [];
  export const setRows = next => { rows = next; };
  export const usePlaylists = () => rows;
`);
const overlay = stubModule(`
  import { createContext } from ${react};
  export const OverlayId = createContext(undefined);
  export const OverlayContentHeight = createContext(Infinity);
  export let opened;
  export const openOverlay = request => { opened = request; };
  export const setOverlaySearch = () => {};
  export const whenOverlayCloses = () => () => {};
  export const followUp = run => run();
  export let pending;
  export const presentOverlay = request => new Promise(resolve => { pending = { request, resolve }; });
`);
const playlistsStub = stubModule(`
    export let created = { playlistId: 9, name: "After Hours", added: 3, alreadyIn: 0, itemIds: [1, 2, 3] };
    export const setCreated = answer => { created = answer; };
    export let known = [];
    export const setKnown = rows => { known = rows; };
    export const knownPlaylists = () => known;
    export const playlistNames = async () => [];
    export let addAnswer;
    export const setAddAnswer = answer => { addAnswer = answer; };
    export const undone = [], deleted = [];
    export const undoAddToPlaylist = async (...undo) => { undone.push(undo); };
    export const addToPlaylist = async () => addAnswer, adjustPlaylistImage = () => {},
      createPlaylist = async () => created, currentPlaylists = async () => known, deletePlaylists = async ids => { deleted.push(ids); },
      pickPlaylistImage = () => {}, removePlaylistImage = () => {}, renamePlaylist = () => {};
    export let presenceCalls = 0;
    export let answerPresence = async () => new Map();
    export const setPresence = answer => { answerPresence = answer; };
    export let presenceAsked = [];
    export const playlistPresence = songs => { presenceCalls += 1; presenceAsked = songs; return answerPresence(songs); };
  `);
const toasts = stubModule(`
  export const shown = [];
  export const showToast = (text, action, icon) => { shown.push({ text, action, icon }); };
  export const showUndoToast = (text, undo) => { shown.push({ text, undo }); };
`);
const flights = stubModule(`
  export let flying;
  export const startFlight = (key, plan) => { flying = plan; };
  export const endFlight = () => { flying = undefined; };
`);
const alerts = stubModule(`
  export const asked = [];
  export let answer = false;
  export const setAnswer = next => { answer = next; };
  export const confirmAction = async spec => { asked.push(spec.title); return answer; };
`);
const stubs: Record<string, string> = {
  "react-native": stubModule(`
    export const Text = "text", View = "view", Pressable = "pressable";
    export const Keyboard = { dismiss() {}, addListener: () => ({ remove() {} }) };
    export const StyleSheet = { hairlineWidth: 1 };
    export const useWindowDimensions = () => ({ width: 412, height: 915, fontScale: 1 });
  `),
  "react-native-reanimated": stubModule(`
    import { createElement, useEffect } from ${react};
    export const withDelay = (delay, animation) => ({ delay, animation });
    export const withTiming = (to, config) => ({ to, config });
    export const useReducedMotion = () => !!globalThis.playlistMosaicReduced;
    export default { View: function AnimatedView(props) {
      useEffect(() => { globalThis.playlistMosaicMounts = (globalThis.playlistMosaicMounts || 0) + 1; }, []);
      return createElement("animated-view", props, props.children);
    } };
  `),
  "@/motion/motionDuration": stubModule(`
    export const motionDuration = ms => ms * (globalThis.playlistMosaicScale ?? 1);
    export const useReducedMotion = () => !!globalThis.playlistMosaicReduced;
    export const layoutDuration = motionDuration, timingConfig = duration => ({ duration });
  `),
  "@/motion/MotionSwap": stubModule("export const MotionSwap = ({ children }) => children;"),
  "@/motion/flight": flights,
  "@/motion/FlightLayer": stubModule("export const useFlightAway = () => false;"),
  "@/motion/measureRect": stubModule("export const measureRectNow = () => undefined;"),
  ...iconStubs({ IconPlus: "plus", IconSearch: "search", IconX: "clear" }),
  "@/catalog/CatalogLine": stubModule('export const CatalogLine = "heading";'),
  "@/catalog/Hairline": stubModule('export const Hairline = "hairline";'),
  "@/catalog/PlaylistEntry": stubModule('export const PlaylistEntry = "article";'),
  "@/catalog/Artwork": stubModule('export const Artwork = "artwork";'),
  "@/components/Text": stubModule('export const Text = "text";'),
  "@/components/TextField": stubModule('export const TextField = "input";'),
  "@/components/TextButton": stubModule(`
    import { createElement } from ${react};
    export const TextButton = ({ children, ...props }) => createElement("button", props);
  `),
  "@/components/IconButton": stubModule('export const IconButton = "nav";'),
  "@/localisation/localisation": stubModule(`
    import { catalogueOf } from ${JSON.stringify(import.meta.resolve("@wave/core"))};
    export const currentLocalisation = () => ({ language: "en", strings: catalogueOf("en") });
    export const useLocalisation = currentLocalisation;
  `),
  "@/overlay/alert": alerts,
  "@/overlay/CardEntries": stubModule('export const CardEntries = "section";'),
  "@/overlay/overlay": overlay,
  "@/overlay/toast": toasts,
  "@/overlay/undoToast": toasts,
  "@/perf/perf": stubModule(
    "export const PERF_ENABLED = false;\nexport const perfMark = () => {};",
  ),
  "@/motion/MotionSlot": stubModule(`
    import { createElement } from ${react};
    export const MotionSlot = ({ children, swapKey }) => createElement("motion-slot", { swapKey }, children);
  `),
  "./hooks": rows,
  "./playlistImports": stubModule("export const cancelPlaylistImport = () => {};"),
  "./PhotoCropperHost": stubModule("export const framePhoto = () => {};"),
  "./playlists": playlistsStub,
  "./ytLibraryImport": stubModule(
    "export const currentYtLibraryOrigins = () => {}, dropDeletedYtLibraryReads = () => {};",
  ),
};
const expoRequire = createRequire(createRequire(import.meta.url).resolve("expo/package.json"));
const presetRequire = createRequire(expoRequire.resolve("babel-preset-expo"));
const babel = presetRequire("@babel/core");
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    const stub = stubs[specifier];
    if (stub !== undefined) return { url: stub, shortCircuit: true };
    if (specifier === "./PlaylistPickerSearch") specifier += ".tsx";
    if (specifier === "./PlaylistLanding") specifier += ".tsx";
    if (specifier === "./usePlaylistPickerSearch" || specifier === "./landingStep")
      specifier += ".ts";
    if (specifier === "@/catalog/grid") specifier = "../catalog/grid.ts";
    if (specifier === "@/components/textVariants") specifier = "../components/textVariants.ts";
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (/\/Playlist(Sheets|PickerSearch|Landing)\.tsx$/.test(url)) {
      return {
        format: "module",
        source: babel.transformSync(readFileSync(new URL(url), "utf8"), {
          filename: new URL(url).pathname,
          babelrc: false,
          configFile: false,
          plugins: [
            [presetRequire.resolve("@babel/plugin-transform-typescript"), { isTSX: true }],
            [presetRequire.resolve("@babel/plugin-transform-react-jsx"), { runtime: "automatic" }],
          ],
        }).code,
        shortCircuit: true,
      };
    }
    return nextLoad(url, context);
  },
});
let sheets: typeof import("./PlaylistSheets.tsx");
let picker: typeof import("./PlaylistPickerSearch.tsx");
let source: { setRows: (rows: readonly PlaylistRow[]) => void };
let presenceStub: {
  setKnown: (rows: readonly PlaylistRow[]) => void;
  setCreated: (answer: {
    playlistId: number;
    name: string;
    added: number;
    alreadyIn: number;
    itemIds: number[];
  }) => void;
  presenceCalls: number;
  presenceAsked: readonly unknown[];
  setPresence: (answer: (songs: readonly unknown[]) => Promise<Map<number, unknown>>) => void;
  setAddAnswer: (answer: PlaylistAddResult) => void;
  undone: readonly unknown[];
  deleted: readonly unknown[];
};
let flightStub: { flying?: FlightPlan };
let alertStub: { asked: readonly string[]; setAnswer: (answer: boolean) => void };
let toastStub: { shown: { text: string; undo?: () => void; icon?: ReactElement }[] };
let promptStub: {
  pending?: {
    request: { render: (finish: (name: string | null) => void) => ReactElement };
    resolve: (name: string | null) => void;
  };
};
let host: {
  opened: { render: (close: () => void) => ReactElement; anchor?: unknown };
  OverlayContentHeight: Context<number>;
};
try {
  sheets = await import("./PlaylistSheets.tsx");
  picker = await import("./PlaylistPickerSearch.tsx");
  source = await import(rows);
  presenceStub = await import(playlistsStub);
  host = await import(overlay);
  toastStub = await import(toasts);
  promptStub = await import(overlay);
  alertStub = await import(alerts);
  flightStub = await import(flights);
} finally {
  hooks.deregister();
}

const renderCard = () => host.opened.render(() => {});

test("creating from songs shows real mosaic covers settling into place in its success toast", async () => {
  const paths = ["/album-one.jpg", "/album-two.jpg", "/album-three.jpg", "/album-four.jpg"];
  presenceStub.setCreated({
    playlistId: 9,
    name: "After Hours",
    added: 3,
    alreadyIn: 0,
    itemIds: [1, 2, 3],
  });
  source.setRows([
    {
      id: 9,
      name: "After Hours",
      sort: "after hours",
      createdAt: 0,
      lastEntryAddedAt: 1,
      trackCount: 3,
      durationMs: 120,
      unavailableCount: 0,
      unknownLengthCount: 0,
      thumbPaths: paths,
      artworkPaths: paths,
      hasImage: false,
    },
  ]);
  presenceStub.setKnown([
    {
      id: 9,
      name: "After Hours",
      sort: "after hours",
      createdAt: 0,
      lastEntryAddedAt: 1,
      trackCount: 3,
      durationMs: 120,
      unavailableCount: 0,
      unknownLengthCount: 0,
      thumbPaths: paths,
      artworkPaths: paths,
      hasImage: false,
    },
  ]);
  const creating = sheets.newPlaylist(async () => [
    { source: "library", trackId: 1 },
    { source: "library", trackId: 2 },
    { source: "library", trackId: 3 },
  ]);
  await new Promise((resolve) => setImmediate(resolve));
  let prompt!: ReactTestRenderer;
  act(() => {
    prompt = create(
      promptStub.pending!.request.render((name) => promptStub.pending!.resolve(name)),
    );
  });
  await act(async () => {
    prompt.root
      .findAllByType("button" as never)
      .at(-1)!
      .props.onPress();
    promptStub.pending!.resolve("After Hours");
  });
  await creating;
  act(() => prompt.unmount());
  const shown = toastStub.shown.at(-1)!;
  assert.equal(shown.text, "Added 3 songs to After Hours");
  const icon = shown.icon;
  assert.ok(icon);
  assert.equal((icon.props as { playlistId: number }).playlistId, 9);
  assert.equal("handoff" in (icon.props as Record<string, unknown>), false);
  let mosaic!: ReactTestRenderer;
  Object.assign(globalThis, {
    playlistMosaicScale: 0.5,
    playlistMosaicReduced: false,
    playlistMosaicMounts: 0,
  });
  act(() => {
    mosaic = create(icon);
  });
  assert.deepEqual(
    mosaic.root.findAllByType("artwork" as never).map((cover) => cover.props.uri),
    paths,
  );
  const cells = mosaic.root.findAllByType("animated-view" as never);
  assert.equal(cells.length, 4);
  const entering = cells.map((cover) => cover.props.entering());
  assert.deepEqual(
    entering.map((animation) => [
      animation.animations.opacity.animation.config.duration,
      animation.animations.opacity.delay,
    ]),
    [
      [70, 0],
      [70, 17.5],
      [70, 35],
      [70, 52.5],
    ],
  );
  assert.deepEqual(
    entering.map((animation) => animation.initialValues.transform),
    [
      [{ translateX: 4 }, { translateY: 4 }],
      [{ translateX: -4 }, { translateY: 4 }],
      [{ translateX: 4 }, { translateY: -4 }],
      [{ translateX: -4 }, { translateY: -4 }],
    ],
  );
  const mounts = (globalThis as typeof globalThis & { playlistMosaicMounts: number })
    .playlistMosaicMounts;
  act(() => mosaic.update(icon));
  assert.equal(
    (globalThis as typeof globalThis & { playlistMosaicMounts: number }).playlistMosaicMounts,
    mounts,
  );
  act(() => mosaic.unmount());
  Object.assign(globalThis, { playlistMosaicScale: 1, playlistMosaicReduced: false });
  source.setRows([
    { ...morning, id: 10, artworkPaths: ["/single.jpg"], thumbPaths: ["/single.jpg"] },
  ]);
  presenceStub.setKnown([
    { ...morning, id: 10, artworkPaths: ["/single.jpg"], thumbPaths: ["/single.jpg"] },
  ]);
  const singleToast = toastStub.shown.length;
  presenceStub.setCreated({
    playlistId: 10,
    name: "Morning",
    added: 1,
    alreadyIn: 0,
    itemIds: [1],
  });
  const singleCreating = sheets.newPlaylist(async () => [{ source: "library", trackId: 1 }]);
  await new Promise((resolve) => setImmediate(resolve));
  let singlePrompt!: ReactTestRenderer;
  act(() => {
    singlePrompt = create(
      promptStub.pending!.request.render((name) => promptStub.pending!.resolve(name)),
    );
  });
  await act(async () => {
    singlePrompt.root
      .findAllByType("button" as never)
      .at(-1)!
      .props.onPress();
    promptStub.pending!.resolve("Morning");
  });
  await singleCreating;
  act(() => singlePrompt.unmount());
  const singleIcon = toastStub.shown[singleToast]!.icon!;
  let single!: ReactTestRenderer;
  act(() => {
    single = create(singleIcon);
  });
  assert.deepEqual(
    single.root.findAllByType("artwork" as never).map((cover) => cover.props.uri),
    ["/single.jpg"],
  );
  assert.deepEqual(
    single.root.findAllByType("animated-view" as never)[0]!.props.entering().initialValues
      .transform,
    [{ translateX: 0 }, { translateY: 4 }],
  );
  act(() => single.unmount());
  Object.assign(globalThis, { playlistMosaicReduced: true });
  let still!: ReactTestRenderer;
  act(() => {
    still = create(singleIcon);
  });
  assert.equal(still.root.findAllByType("animated-view" as never)[0]!.props.entering, undefined);
  act(() => still.unmount());
  Object.assign(globalThis, { playlistMosaicReduced: false });
  source.setRows([]);
  presenceStub.setKnown([]);
  presenceStub.setCreated({ playlistId: 11, name: "No art", added: 1, alreadyIn: 0, itemIds: [1] });
  const noArtToast = toastStub.shown.length;
  const noArtCreating = sheets.newPlaylist(async () => [{ source: "library", trackId: 1 }]);
  await new Promise((resolve) => setImmediate(resolve));
  let noArtPrompt!: ReactTestRenderer;
  act(() => {
    noArtPrompt = create(
      promptStub.pending!.request.render((name) => promptStub.pending!.resolve(name)),
    );
  });
  await act(async () => {
    noArtPrompt.root
      .findAllByType("button" as never)
      .at(-1)!
      .props.onPress();
    promptStub.pending!.resolve("No art");
  });
  await noArtCreating;
  act(() => noArtPrompt.unmount());
  assert.equal(toastStub.shown[noArtToast]!.icon, null);
  let empty!: ReactTestRenderer;
  act(() => {
    empty = create(createElement(icon.type, { playlistId: 10 }));
  });
  assert.equal(empty.toJSON(), null);
  act(() => empty.unmount());
});

const morning = {
  id: 1,
  name: "Morning",
  sort: "morning",
  createdAt: 0,
  lastEntryAddedAt: 10,
  trackCount: 1,
  durationMs: 100,
  unavailableCount: 0,
  unknownLengthCount: 0,
  thumbPaths: [],
  artworkPaths: [],
  hasImage: false,
} satisfies PlaylistRow;

test("short search scrolls the subject with entries while the field stays fixed, then restores portrait", () => {
  source.setRows([morning]);
  sheets.openAddToPlaylist({ title: "Song", songs: async () => [] });
  let maxHeight = 600;
  const card = () => createElement(host.OverlayContentHeight, { value: maxHeight }, renderCard());
  let renderer: ReactTestRenderer;
  act(() => {
    renderer = create(card());
  });
  const entries = () => renderer!.root.findByType("section");
  const scrollingSubject = () =>
    entries()
      .findAllByType("text")
      .some((node) => node.children.includes("Song"));
  try {
    act(() => entries().props.onOverflowChange(true));
    act(() => renderer!.root.findByType("nav").props.onPress());
    const field = () => renderer!.root.findByType("input");
    assert.equal(field().props.disableFullscreenUI, true);
    assert.equal(scrollingSubject(), false);
    maxHeight = 66; // 98dp card above a landscape keyboard, minus the host's 32dp padding.
    act(() => renderer!.update(card()));
    assert.equal(scrollingSubject(), true);
    assert.equal(entries().findAllByType("input").length, 0);
    assert.equal(field().props.autoFocus, true);
    maxHeight = 600;
    act(() => renderer!.update(card()));
    assert.equal(scrollingSubject(), false);
  } finally {
    act(() => renderer!.unmount());
  }
});

test("New Playlist stays above the scrolling choices until an empty search opens", () => {
  source.setRows([morning]);
  sheets.openAddToPlaylist({ title: "Song", songs: async () => [] });
  assert.equal(host.opened.anchor, undefined);
  let renderer: ReactTestRenderer;
  act(() => {
    renderer = create(host.opened.render(() => {}));
  });
  try {
    const entries = () => renderer!.root.findByType("section");
    assert.equal(entries().findAllByType("button").length, 0, "the creation row is pinned");
    assert.equal(renderer!.root.findAllByType("button").length, 1);
    act(() => entries().props.onOverflowChange(true));
    act(() => renderer!.root.findByType("nav").props.onPress());
    assert.equal(entries().findAllByType("button").length, 1, "empty search can scroll creation");
    act(() => renderer!.root.findByType("input").props.onChangeText("mor"));
    assert.equal(renderer!.root.findAllByType("button").length, 0);
    act(() => renderer!.root.findByType("nav").props.onPress());
    assert.equal(entries().findAllByType("button").length, 1);
    act(() => renderer!.root.findByType("nav").props.onPress());
    assert.equal(entries().findAllByType("button").length, 0);
    assert.equal(renderer!.root.findAllByType("button").length, 1);
  } finally {
    act(() => renderer!.unmount());
  }
});

test("dividers separate choices once in closed search, empty search, results and no match", () => {
  source.setRows([morning, { ...morning, id: 2, name: "Morning drive", lastEntryAddedAt: 20 }]);
  sheets.openAddToPlaylist({ title: "Song", songs: async () => [] });
  let renderer: ReactTestRenderer;
  act(() => {
    renderer = create(host.opened.render(() => {}));
  });
  // Flatten layout wrappers; each visible header, choice and separator remains.
  const visible = (): string[] =>
    renderer!.root
      .findAll(
        (node) =>
          typeof node.type === "string" &&
          ["heading", "input", "button", "article", "hairline"].includes(node.type),
      )
      .map((node) => node.type as string);
  const headingMode = () =>
    renderer!.root
      .findAll((node) => String(node.type) === "motion-slot")
      .find((node) => node.props.swapKey === "search")?.props.swapKey ?? "title";
  try {
    const withCreation = [
      "heading",
      "hairline",
      "button",
      "hairline",
      "article",
      "hairline",
      "article",
    ];
    assert.deepEqual(visible(), withCreation);
    assert.equal(headingMode(), "title");
    act(() => renderer!.root.findByType("section").props.onOverflowChange(true));
    act(() => renderer!.root.findByType("nav").props.onPress());
    assert.equal(headingMode(), "search");
    assert.deepEqual(visible(), ["input", ...withCreation.slice(1)]);
    act(() => renderer!.root.findByType("input").props.onChangeText("mor"));
    assert.deepEqual(visible(), ["input", "hairline", "article", "hairline", "article"]);
    act(() => renderer!.root.findByType("input").props.onChangeText("missing"));
    assert.deepEqual(visible(), ["input", "hairline"]);
    assert.equal(
      renderer!.root
        .findAll((node) => String(node.type) === "motion-slot")
        .some((node) => node.props.swapKey === "no-match"),
      true,
    );
    assert.equal(
      renderer!.root
        .findAllByType("text")
        .some((node) => node.children.includes("No playlists match")),
      true,
    );
    act(() => renderer!.root.findByType("nav").props.onPress());
    assert.deepEqual(visible(), ["input", ...withCreation.slice(1)]);
  } finally {
    act(() => renderer!.unmount());
  }
});

test("layout renders reuse search results, while a changed query or playlist updates them", () => {
  let search: ReturnType<typeof picker.usePlaylistPickerSearch<PlaylistRow>>;
  let playlists = [morning];
  function Search() {
    search = picker.usePlaylistPickerSearch(playlists);
    return null;
  }
  let renderer: ReactTestRenderer;
  act(() => {
    renderer = create(createElement(Search));
  });
  try {
    act(() => search.setQuery("mor"));
    const found = search!.playlists;
    assert.deepEqual(
      found.map((row) => row.id),
      [1],
    );
    act(() => renderer!.update(createElement(Search)));
    assert.equal(search!.playlists, found, "unchanged search reuses its result");
    playlists = [{ ...morning, name: "Morning coffee", trackCount: 3 }];
    act(() => renderer!.update(createElement(Search)));
    assert.equal(search!.playlists[0]?.name, "Morning coffee");
    assert.equal(search!.playlists[0]?.trackCount, 3);
    act(() => search.setQuery("drive"));
    assert.equal(search!.noMatch, true);
    playlists = [{ ...morning, name: "Morning drive" }];
    act(() => renderer!.update(createElement(Search)));
    assert.deepEqual(
      search!.playlists.map((row) => row.name),
      ["Morning drive"],
    );
  } finally {
    act(() => renderer!.unmount());
  }
});

test("the rendered card keeps ranks through live edits and search, prepending new playlists", () => {
  const drive = { ...morning, id: 2, name: "Morning drive", lastEntryAddedAt: 20 };
  source.setRows([morning, drive]);
  sheets.openAddToPlaylist({ title: "Song", songs: async () => [] });
  let renderer: ReactTestRenderer;
  act(() => {
    renderer = create(renderCard());
  });
  const names = () => renderer!.root.findAllByType("article").map((row) => row.props.name);
  try {
    assert.deepEqual(names(), ["Morning drive", "Morning"]);
    const edited = { ...morning, name: "Morning coffee", lastEntryAddedAt: 100, trackCount: 3 };
    source.setRows([edited, drive]);
    act(() => renderer!.update(renderCard()));
    assert.deepEqual(names(), ["Morning drive", "Morning coffee"]);
    assert.equal(renderer!.root.findAllByType("article")[1]?.props.detail, "3 songs");
    source.setRows([
      edited,
      drive,
      { ...morning, id: 3, name: "Morning synced", lastEntryAddedAt: 1 },
    ]);
    act(() => renderer!.update(renderCard()));
    assert.deepEqual(names(), ["Morning synced", "Morning drive", "Morning coffee"]);
    act(() => renderer!.root.findByType("section").props.onOverflowChange(true));
    act(() => renderer!.root.findByType("nav").props.onPress());
    act(() => renderer!.root.findByType("input").props.onChangeText("mor"));
    assert.deepEqual(names(), ["Morning synced", "Morning drive", "Morning coffee"]);
    source.setRows([edited]);
    act(() => renderer!.update(renderCard()));
    assert.deepEqual(names(), ["Morning coffee"]);
  } finally {
    act(() => renderer!.unmount());
  }
});

test("the card opens with counts, then marks what each playlist holds, again when playlists change", async () => {
  const drive = { ...morning, id: 2, name: "Na estrada", lastEntryAddedAt: 20, trackCount: 8 };
  source.setRows([morning, drive]);
  let reads = 0;
  const songs = Array.from({ length: 8 }, (_, i) => ({ source: "library" as const, trackId: i }));
  let answer: (presence: Map<number, unknown>) => void = () => {};
  presenceStub.setPresence(
    () =>
      new Promise((resolve) => {
        answer = resolve;
      }),
  );
  sheets.openAddToPlaylist({
    title: "8 songs",
    songs: async () => {
      reads += 1;
      return songs;
    },
  });
  let renderer: ReactTestRenderer;
  act(() => {
    renderer = create(renderCard());
  });
  const rowsShown = () =>
    renderer!.root.findAllByType("article").map((row) => ({
      name: row.props.name,
      detail: row.props.detail,
      trailing: row.props.trailing,
      spoken: row.props.spokenDetail,
    }));
  try {
    // Open at once, the counts showing while the check runs.
    assert.deepEqual(
      rowsShown().map((row) => row.detail),
      ["8 songs", "1 song"],
    );
    await act(async () => {}); // the songs read, the check asked
    const calls = presenceStub.presenceCalls;
    await act(async () => {
      answer(new Map([[2, { present: 3, total: 8 }]]));
    });
    assert.deepEqual(rowsShown()[0], {
      name: "Na estrada",
      detail: "3 of 8 already here",
      trailing: { kind: "adds", text: "+5" },
      spoken: "3 of 8 already here, adds 5",
    });
    assert.equal(rowsShown()[1]?.detail, "1 song");
    // Another phone adds the rest: checked again, the songs not read again.
    presenceStub.setPresence(async () => new Map([[2, { present: 8, total: 8 }]]));
    source.setRows([morning, { ...drive, trackCount: 13 }]);
    await act(async () => {
      renderer!.update(renderCard());
    });
    assert.equal(presenceStub.presenceCalls, calls + 1);
    assert.equal(reads, 1);
    assert.deepEqual(rowsShown()[0], {
      name: "Na estrada",
      detail: "All already here",
      trailing: { kind: "check" },
      spoken: "All already here",
    });
  } finally {
    act(() => renderer!.unmount());
    presenceStub.setPresence(async () => new Map());
  }
});

test("a subject's marks check its songs read as ids alone, its full songs left for the add", async () => {
  source.setRows([morning]);
  let fullReads = 0;
  const ids = [{ source: "library" as const, trackId: 7 }];
  presenceStub.setPresence(async () => new Map([[1, { present: 1, total: 1 }]]));
  sheets.openAddToPlaylist({
    title: "Radiohead",
    songs: async () => {
      fullReads += 1;
      return [];
    },
    markSongs: async () => ids,
  });
  let renderer: ReactTestRenderer;
  act(() => {
    renderer = create(renderCard());
  });
  try {
    await act(async () => {});
    assert.deepEqual(presenceStub.presenceAsked, ids);
    assert.equal(fullReads, 0);
    assert.equal(renderer!.root.findAllByType("article")[0]?.props.detail, "Already here");
  } finally {
    act(() => renderer!.unmount());
    presenceStub.setPresence(async () => new Map());
  }
});

test("an add's toast has Undo for the entries it made, and none when the playlist had them all", async () => {
  source.setRows([morning]);
  const add = async (answer: Pick<PlaylistAddResult, "added" | "alreadyIn" | "itemIds">) => {
    presenceStub.setAddAnswer({ playlistId: 1, name: "Morning", ...answer });
    sheets.openAddToPlaylist({ title: "Song", songs: async () => [] });
    let card!: ReactTestRenderer;
    await act(async () => {
      card = create(renderCard());
    });
    await act(async () => {
      card.root.findByType("article" as never).props["onPress"]();
    });
    act(() => card.unmount());
    return toastStub.shown.at(-1)!;
  };
  const added = await add({ added: 2, alreadyIn: 1, itemIds: [7, 8] });
  assert.equal(added.text, "Added 2 songs to Morning · 1 was already in it");
  added.undo!();
  assert.deepEqual(presenceStub.undone, [[1, [7, 8]]]);

  const held = await add({ added: 0, alreadyIn: 1, itemIds: [] });
  assert.equal(held.text, "Already in Morning");
  assert.equal(held.undo, undefined);
});

/** Add to Playlist open for one song with a cover, over a playlist holding one. */
const landing = async (
  t: TestContext,
  run: (card: {
    row: () => { detail: string; landing?: { landed: boolean } };
    /** Taps the playlist's row. */
    tap: () => Promise<void>;
    /** Taps anywhere else on the card. */
    tapCard: () => Promise<void>;
    coverLoads: () => Promise<void>;
    after: (ms: number) => Promise<void>;
    arrive: () => Promise<void>;
    adds: () => number;
    closed: () => number;
  }) => Promise<void>,
  added = 1,
) => {
  source.setRows([morning]);
  presenceStub.setAddAnswer({
    playlistId: 1,
    name: "Morning",
    added,
    alreadyIn: 1 - added,
    itemIds: added === 0 ? [] : [7],
  });
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let adds = 0;
  let closed = 0;
  sheets.openAddToPlaylist({
    title: "Song",
    cover: "cover.jpg",
    markSongs: async () => [],
    songs: async () => {
      adds += 1;
      return [];
    },
  });
  let card!: ReactTestRenderer;
  await act(async () => {
    card = create(host.opened.render(() => (closed += 1)));
  });
  const find = (type: string) => card.root.findByType(type as never).props;
  try {
    await run({
      row: () => find("article") as never,
      tap: () => act(async () => find("article")["onPress"]()),
      tapCard: () => act(async () => find("pressable")["onPress"]()),
      coverLoads: () => act(async () => find("artwork")["onReady"]("cover.jpg")),
      after: (ms) => act(async () => t.mock.timers.tick(ms)),
      arrive: () => act(async () => flightStub.flying!.onEnd!("to")),
      adds: () => adds,
      closed: () => closed,
    });
  } finally {
    act(() => card.unmount());
    t.mock.timers.reset();
  }
};

test("a song's cover goes into the playlist tapped, its count steps up, then the card closes (#3311)", (t) =>
  landing(t, async ({ row, tap, coverLoads, after, arrive, adds, closed }) => {
    await tap();
    assert.equal(adds(), 1, "the tap adds it");
    assert.equal(row().landing?.landed, false);
    await coverLoads();
    assert.equal(flightStub.flying, undefined, "the cover comes up first");
    await after(140);
    assert.deepEqual(flightStub.flying!.parts["cover"]!.draw, { image: "cover.jpg" });
    assert.deepEqual([row().detail, closed()], ["1 song", 0]);
    await arrive();
    assert.deepEqual([row().detail, row().landing?.landed], ["2 songs", true]);
    await after(390);
    assert.deepEqual([closed(), adds()], [1, 1]);
  }));

test("another tap, on the card or its row, closes at once and adds nothing twice (#3311)", async (t) => {
  for (const again of ["tap", "tapCard"] as const)
    await landing(t, async (card) => {
      await card.tap();
      await card.coverLoads();
      await card.after(140);
      await card[again]();
      assert.deepEqual([card.closed(), card.adds()], [1, 1]);
      assert.equal(flightStub.flying, undefined);
      await card.after(2000);
      assert.equal(card.closed(), 1);
    });
});

test("the card never waits for a cover that doesn't load, or a song it had (#3311)", async (t) => {
  await landing(t, async ({ tap, after, closed }) => {
    await tap();
    await after(389);
    assert.equal(closed(), 0);
    await after(1);
    assert.equal(closed(), 1);
  });
  await landing(
    t,
    async ({ tap, closed }) => {
      await tap();
      assert.equal(closed(), 1);
    },
    0,
  );
});

test("with Remove animations a tap adds and closes at once (#3311)", async (t) => {
  const phone = globalThis as { playlistMosaicReduced?: boolean };
  phone.playlistMosaicReduced = true;
  try {
    await landing(t, async ({ row, tap, adds, closed }) => {
      await tap();
      assert.deepEqual([adds(), closed(), row().landing], [1, 1, undefined]);
    });
  } finally {
    delete phone.playlistMosaicReduced;
  }
});

test("a delete asks first: Cancel deletes nothing, and Delete takes all of them together", async () => {
  const playlists = [
    { id: 1, name: "Morning" },
    { id: 2, name: "Na estrada" },
  ];
  const steps: string[] = [];
  const press = async (answer: boolean) => {
    alertStub.setAnswer(answer);
    sheets.confirmDeletePlaylists(playlists, {
      onConfirm: () => steps.push("confirmed"),
      onDeleted: () => steps.push("deleted"),
    });
    await new Promise((resolve) => setImmediate(resolve));
  };
  await press(false);
  assert.deepEqual([presenceStub.deleted, steps], [[], []]);
  await press(true);
  assert.deepEqual(alertStub.asked, ["Delete 2 playlists?", "Delete 2 playlists?"]);
  assert.deepEqual(presenceStub.deleted, [[1, 2]]);
  assert.deepEqual(steps, ["confirmed", "deleted"]);
});
