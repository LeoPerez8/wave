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
    menus: [] as [string, number][],
  },
});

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
    "@/playback/orbitMagicQueue": stubModule(`export const startOrbitMagicQueue = () => null;`),
    "@/playback/orbitSongActions": stubModule(
      `export const openOrbitSongActions = (owner, index) => ${shared}.menus.push([owner.accountId, index]);`,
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

/** Draws the section, Home selecting or not. */
const renderSection = (selecting: boolean) => {
  let renderer: ReturnType<typeof create> | undefined;
  act(() => {
    renderer = create(
      createElement(OtherOrbitsSection, {
        title: "Other orbits",
        selection: { selecting } as never,
      }),
    );
  });
  return renderer!;
};

test("a long press on an orbit's song opens that song's menu, but not while Home selects", () => {
  const menus = (globalThis as unknown as Record<string, { menus: [string, number][] }>)[HARNESS]!
    .menus;
  const renderer = renderSection(false);
  const third = renderer.root.findAllByType("SongCard" as never)[2]!;
  act(() => third.props.onLongPress());
  assert.deepEqual(menus, [["eva", 2]]);
  act(() => renderer.unmount());

  const selecting = renderSection(true);
  assert.equal(selecting.root.findAllByType("SongCard" as never)[2]!.props.onLongPress, undefined);
  act(() => selecting.unmount());
});
