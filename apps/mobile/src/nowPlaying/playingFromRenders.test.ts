import assert from "node:assert/strict";
import { beforeEach, mock, test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestInstance, type ReactTestRenderer } from "react-test-renderer";

import { makeExternalStore } from "@wave/client/externalStore";
import type { QueueState } from "@wave/core";

import { CLOSED_CATCH_UP_MS } from "./closedFollow.ts";
import { loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";

// Now Playing's header line (#2803): what it says and opens, and what a song change costs it.

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
mock.timers.enable({ apis: ["setTimeout"] });

const react = JSON.stringify(import.meta.resolve("react"));
const store = JSON.stringify(import.meta.resolve("@wave/client/externalStore"));

interface Store<T> {
  get: () => T;
  set: (value: T) => void;
}
interface Scope {
  renders: number;
  done: unknown[];
  path: string;
  queue: Store<QueueState | null>;
  shown: Store<boolean>;
  party: Store<object | null>;
  /** What the Library answered, by query key. */
  names: Store<Record<string, string | null>>;
}
const shared = "globalThis.__wavePlayingFrom";
const held: Scope = {
  renders: 0,
  done: [],
  path: "/",
  queue: makeExternalStore<QueueState | null>(null),
  shown: makeExternalStore<boolean>(true),
  party: makeExternalStore<object | null>(null),
  names: makeExternalStore<Record<string, string | null>>({}),
};
Object.assign(globalThis, { __wavePlayingFrom: held });

const opens = (names: string) =>
  names
    .split(" ")
    .map(
      (name) => `export const ${name} = (...args) => void scope.done.push(["${name}", ...args]);`,
    )
    .join("\n");

const [{ PlayingFrom }] = await loadWithStubs<[typeof import("./PlayingFrom.tsx")]>(
  [import.meta.resolve("./PlayingFrom.tsx")],
  {
    ...nativeStubs(),
    "@/playback/Queue": stubModule(`export const queueState = ${shared}.queue;`),
    "@/playback/magicSessionStore": stubModule(`
      import { makeExternalStore } from ${store};
      export const magicSession = makeExternalStore(null);
    `),
    "@/party/party": stubModule(`
      import { useSyncExternalStore } from ${react};
      export const useParty = () =>
        useSyncExternalStore(${shared}.party.subscribe, ${shared}.party.get);
    `),
    "./sheet": stubModule(`
      import { useSyncExternalStore } from ${react};
      const scope = ${shared};
      export const useNowPlayingShown = () =>
        useSyncExternalStore(scope.shown.subscribe, scope.shown.get);
      export const closeNowPlaying = () => void scope.done.push(["close"]);
      export const closeNowPlayingForLink = (go) => { scope.done.push(["closeForLink"]); go(); };
    `),
    "@/library/sharedQueries": stubModule(`
      import { useSyncExternalStore } from ${react};
      const { names } = ${shared};
      export const libraryQuery = (key, reads) => ({ key, reads });
      export const useLibraryQuery = (query, initial) => {
        const read = useSyncExternalStore(names.subscribe, names.get);
        return query === null || read[query.key] === undefined ? initial : read[query.key];
      };
    `),
    "@/library/LibraryStore": stubModule(`export const LibraryStore = { use: () => null };`),
    "@/library/routes": stubModule(`
      const scope = ${shared};
      export const currentRouteNow = () => ({ pathname: scope.path, params: {} });
      ${opens("openArtist openGenre openPlaylist")}
    `),
    "@/lib/timingRouter": stubModule(`
      const scope = ${shared};
      export const router = { push: (href) => void scope.done.push(["push", href]) };
    `),
    "@/madeForYou/routes": stubModule(`const scope = ${shared}; ${opens("openSmartPlaylist")}`),
    "@/ytmusic/routes": stubModule(`
      const scope = ${shared};
      export const ytArtistPageHere = () => null;
      ${opens("openDiscoverMix openYtArtist openYtArtistNamed openYtPlaylist")}
    `),
    "@/ytmusic/knownYtArtists": stubModule(`export const keptYtArtist = () => undefined;`),
    "@/ytmusic/ytPlaylistHeads": stubModule(`export const keptYtPlaylistHead = () => undefined;`),
    "@/home/discoverMixes": stubModule(
      `export const useDiscoverMixTitle = (id) => (id === null ? null : "M83 Mix");`,
    ),
    "@/catalog/grid": stubModule(`export const CELL = 8;`),
    "@/components/Text": stubModule(`
      import { createElement } from ${react};
      export const Text = (props) => createElement("words", props);
    `),
    "@/motion/Crossfade": stubModule(
      `export const Crossfade = ({ children }) => children ?? null;`,
    ),
    "@/motion/Press": stubModule(`
      import { createElement } from ${react};
      export const Press = (props) => createElement("press", props);
    `),
    "@/perf/perf": stubModule(`export const useRenderCount = () => { ${shared}.renders += 1; };`),
  },
);

const queueOf = (context: QueueState["context"], index = 0): QueueState => ({
  context,
  entries: ["1", "2", "3"].map((trackId, contextIndex) => ({
    key: trackId,
    trackId,
    // The third is lined up by hand.
    contextIndex: contextIndex === 2 ? null : contextIndex,
  })),
  index,
  shuffle: false,
  repeat: "off",
  nextKey: 4,
});
const PLAYLIST = { kind: "playlist", id: "7" } as const;

let drawn: ReactTestRenderer | undefined;
const draw = async (queue: QueueState): Promise<void> => {
  held.queue.set(queue);
  await act(() => {
    drawn = create(createElement(PlayingFrom, { ink: "#ffffff" }));
  });
};
const all = (type: string): ReactTestInstance[] =>
  drawn!.root.findAll((node) => (node.type as unknown) === type);
const lines = (): unknown[] => all("words").map((node) => node.props["children"]);
const link = (): ReactTestInstance | undefined => all("press")[0];
const tap = async (): Promise<void> => {
  await act(() => (link()!.props["onPress"] as () => void)());
};

beforeEach(async () => {
  await act(() => drawn?.unmount());
  const s = held;
  s.shown.set(true);
  s.party.set(null);
  s.names.set({ "nameOf:playlist:7": "Na estrada", "nameOf:artist:3": "M83" });
  s.path = "/";
  s.done = [];
});

test("a playlist's name is a link that closes Now Playing and opens it", async () => {
  await draw(queueOf(PLAYLIST));
  assert.deepEqual(lines(), ["Playing from", "Na estrada"]);
  assert.equal(link()?.props["accessibilityRole"], "link");
  assert.equal(link()?.props["accessibilityLabel"], "Playing from Na estrada");
  // Over the artwork's colours no tone reads for sure: both lines take the header's ink.
  for (const line of all("words")) assert.deepEqual(line.props["style"], { color: "#ffffff" });
  await tap();
  assert.deepEqual(held.done, [["closeForLink"], ["openPlaylist", 7]]);
});

test("over its own page a tap only closes Now Playing", async () => {
  held.path = "/playlists/playlist/7";
  await draw(queueOf(PLAYLIST));
  await tap();
  assert.deepEqual(held.done, [["close"]]);
});

test("every page has its name and its way in", async () => {
  const cases = [
    ["artist", "3", "M83", ["openArtist", 3]],
    ["favorites", null, "Favorites", ["push", "/library/favorites"]],
    ["smart", "just-arrived", "Just arrived", ["openSmartPlaylist", "just-arrived"]],
    ["ytArtist", "name:Justice", "Justice", ["openYtArtistNamed", "Justice"]],
    ["discoverMix", "artist:m83", "M83 Mix", ["openDiscoverMix", "artist:m83"]],
  ] as const;
  for (const [kind, id, name, opened] of cases) {
    held.done = [];
    await draw(queueOf({ kind, id }));
    assert.deepEqual(lines(), ["Playing from", name]);
    await tap();
    assert.deepEqual(held.done.at(-1), opened);
    await act(() => drawn?.unmount());
  }
});

test("a rename shows, and a playlist that is gone or not read yet shows nothing", async () => {
  await draw(queueOf(PLAYLIST));
  await act(() => held.names.set({ "nameOf:playlist:7": "Night drive" }));
  assert.deepEqual(lines(), ["Playing from", "Night drive"]);
  await act(() => held.names.set({ "nameOf:playlist:7": null }));
  assert.equal(drawn!.toJSON(), null);
  await act(() => held.names.set({}));
  assert.equal(drawn!.toJSON(), null);
});

test("a lined-up song says Added by you, with no tap", async () => {
  await draw(queueOf(PLAYLIST, 2));
  assert.deepEqual(lines(), ["Added by you"]);
  assert.equal(link(), undefined);
});

test("an album shows nothing", async () => {
  await draw(queueOf({ kind: "album", id: "1" }));
  assert.equal(drawn!.toJSON(), null);
});

test("a party's pill takes the place", async () => {
  await draw(queueOf(PLAYLIST));
  await act(() => held.party.set({}));
  assert.equal(drawn!.toJSON(), null);
});

test("the next song of the same list renders nothing", async () => {
  await draw(queueOf(PLAYLIST));
  held.renders = 0;
  await act(() => held.queue.set(queueOf({ ...PLAYLIST }, 1)));
  assert.equal(held.renders, 0);
  await act(() => held.queue.set(queueOf({ ...PLAYLIST }, 2)));
  assert.equal(held.renders, 1);
});

test("closed, it catches up once playback is quiet", async () => {
  held.shown.set(false);
  await draw(queueOf(PLAYLIST));
  held.renders = 0;
  await act(() => held.queue.set(queueOf({ kind: "artist", id: "3" })));
  assert.equal(held.renders, 0);
  await act(() => mock.timers.tick(CLOSED_CATCH_UP_MS));
  assert.deepEqual(lines(), ["Playing from", "M83"]);
});
