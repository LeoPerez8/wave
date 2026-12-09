import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create } from "react-test-renderer";

import type { OrbitSong, ServedOrbit } from "@wave/core";

import { iconStubs, loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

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
    shown: { carousels: [eva], edit: [], invitation: false },
    covers: new Map(),
    menus: [] as [string, number, unknown, unknown][],
    queues: [] as [string, number | "all"][],
    shownTiles: [] as unknown[],
  },
});

interface Harness {
  menus: [string, number, unknown, unknown][];
  queues: [string, number | "all"][];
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
    ...iconStubs({ IconPlayerPlay: "IconPlayerPlay" }),
    "@/catalog/CoverRow": stubModule(
      `import { createElement } from ${reactModule};
       export const COVER_ROW_TILE = 120;
       export const CoverRow = (props) => createElement("coverRow", null, props.children);`,
    ),
    "@/catalog/cards/SongCard": host("SongCard"),
    "@/catalog/grid": stubModule(`export const CELL = 8;`),
    "@/catalog/TitledSection": host("TitledSection"),
    "@/components/ArrangementEditor": host("ArrangementEditor"),
    "@/components/IconButton": host("IconButton"),
    "@/components/Text": host("Text"),
    "@/components/TextButton": host("TextButton"),
    "@/localisation/localisation": stubModule(
      `const localisation = { strings: { home: { otherOrbits: {
         edit: "Edit", play: (name) => "Play " + name,
         startFrom: (title, credit, name) => title + ", " + credit + ", " + name,
       }, sections: { "other-orbits": "Other orbits" } } } };
       export const useLocalisation = () => localisation;
       export const currentLocalisation = () => localisation;`,
    ),
    "@/motion/Press": host("Press"),
    "@/motion/pressedRect": stubModule(`export const pressedRect = () => null;`),
    "@/overlay/overlay": stubModule(`export const openOverlay = () => {};`),
    "@/playback/magicQueueStart": stubModule(`export const runMagicQueueStart = () => {};`),
    "@/playback/orbitMagicQueue": stubModule(
      `export const startOrbitMagicQueue = (owner, which) => { ${shared}.queues.push([owner.accountId, which]); return null; };`,
    ),
    "@/playback/orbitSongActions": stubModule(
      `export const openOrbitSongActions = (owner, index, magicQueue, select) => ${shared}.menus.push([owner.accountId, index, magicQueue, select]);
       export const readOrbitTiles = async () => ${shared}.tiles;`,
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

test("a carousel draws each song of the orbit, even two of the same recording", () => {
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
