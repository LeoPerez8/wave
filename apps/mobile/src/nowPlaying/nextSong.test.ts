import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
import { createElement, Fragment, useLayoutEffect, useSyncExternalStore } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { makeExternalStore } from "@wave/client/externalStore";
import type { QueueState } from "@wave/core";

import { drawnStyle, flightStubs, phone, viewAt } from "../perf/flightPhoneStub.ts";
import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const queueState = makeExternalStore<QueueState | null>(null);
const playbackState = makeExternalStore<{ item: object | null }>({ item: null });
Object.assign(globalThis, { __nextSongTest: { queueState, playbackState } });

const [{ NextSongEnd, headerLines, useHeaderSong, useNextSong }, { FlightLayer }, { endFlight }] =
  await loadWithStubs<
    [
      typeof import("./nextSong.tsx"),
      typeof import("../motion/FlightLayer.tsx"),
      typeof import("../motion/flight.ts"),
    ]
  >(
    [
      import.meta.resolve("./nextSong.tsx"),
      import.meta.resolve("../motion/FlightLayer.tsx"),
      import.meta.resolve("../motion/flight.ts"),
    ],
    {
      ...flightStubs,
      "@/playback/Queue": stubModule(`export const { queueState } = globalThis.__nextSongTest;`),
      "@/playback/Player": stubModule(
        `export const { playbackState } = globalThis.__nextSongTest;`,
      ),
      "@/catalog/Artwork": stubModule(`export const Artwork = "artwork";`),
    },
  );

const queueAt = (index: number): QueueState => ({
  context: null,
  entries: ["a", "b", "c", "d"].map((key) => ({ key, trackId: key, contextIndex: null })),
  index,
  shuffle: false,
  repeat: "off",
  nextKey: 9,
});
const item = (key: string) => ({
  id: key,
  title: `Song ${key}`,
  artist: `Artist ${key}`,
  artworkUri: `file:///${key}.jpg`,
});

let scrolled = 0;
let settled = true;
let tree: ReactTestRenderer | undefined;
function Queue({ active = true }: { active?: boolean }) {
  useNextSong({
    active,
    settled: () => settled,
    places: () => ({
      top: 100,
      bottom: 700,
      scroll: scrolled,
      start: 0,
      bar: 64,
      rowHeight: 56,
      added: null,
      status: 0,
    }),
    songRow: (key) =>
      ({
        title: `Song ${key}`,
        secondLine: `Artist ${key}`,
        artworkUri: `file:///${key}.jpg`,
      }) as never,
  });
  return null;
}
/** The header's song, as `QueueHeader` draws it, and what it showed and hid in each commit. */
const header: [song: string, away: boolean][] = [];
function Header() {
  const { item: playing } = useSyncExternalStore(playbackState.subscribe, playbackState.get);
  const shown = useHeaderSong(playing as never) as unknown as { id: string };
  useLayoutEffect(() => {
    header.push([shown.id, tree !== undefined && headerAway()[1]!]);
  });
  return null;
}
const PLACES = {
  cover: { left: 16, top: 30, right: 72, bottom: 86 },
  title: { left: 84, top: 36, right: 140, bottom: 58 },
  artist: { left: 84, top: 58, right: 140, bottom: 80 },
};
const page = (active = true) =>
  createElement(
    Fragment,
    null,
    createElement(FlightLayer),
    ...(["cover", "title", "artist"] as const).map((part) =>
      createElement(NextSongEnd, { key: part, part } as never, createElement(part as never)),
    ),
    createElement(Queue, { active }),
    createElement(Header),
  );
const change = (run: () => void) => act(async () => run());
const wait = (ms: number) =>
  act(async () => {
    mock.timers.tick(ms);
    for (const step of Array.from(phone.running.values())) step(ms);
  });
const load = () =>
  act(async () => {
    for (const image of tree!.root.findAll((node) => (node.type as unknown) === "image"))
      image.props.onLoad?.();
  });
const texts = () =>
  tree!.root
    .findAll((node) => (node.type as unknown) === "text")
    .map((node) => node.props.children);
const headerAway = () =>
  (["cover", "title", "artist"] as const).map(
    (part) =>
      drawnStyle(tree!.root.find((node) => (node.type as unknown) === part).parent!.props.style)[
        "opacity"
      ] === 0,
  );

beforeEach(async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  phone.scale = 1;
  scrolled = 0;
  settled = true;
  queueState.set(queueAt(0));
  playbackState.set({ item: item("a") });
  headerLines.current = viewAt(() => ({ left: 84, top: 30, right: 264, bottom: 86 })) as never;
  await act(async () => {
    tree = create(page(), {
      createNodeMock: (element) => {
        const part = (element.props as { children?: { type?: keyof typeof PLACES } }).children
          ?.type;
        return part && part in PLACES ? viewAt(() => PLACES[part]) : {};
      },
    });
  });
});
afterEach(async () => {
  await act(async () => tree?.unmount());
  phone.running.clear();
  mock.timers.reset();
});

test("the next song rises from its row into the header, over the one leaving", async () => {
  await change(() => queueState.set(queueAt(1)));
  assert.deepEqual(headerAway(), [false, false, false], "the header stays until it is covered");
  await load();
  assert.deepEqual(texts(), ["Song a", "Artist a", "Song b", "Artist b"]);
  assert.deepEqual(headerAway(), [true, true, true]);
  await change(() => playbackState.set({ item: item("b") }));
  assert.equal(texts().length, 4, "the player saying so too starts nothing");
  await wait(720);
  assert.deepEqual(texts(), []);
  assert.deepEqual(headerAway(), [false, false, false]);
});

test("a second skip takes over from where the first got to, and nothing is left behind", async () => {
  await change(() => queueState.set(queueAt(1)));
  await load();
  await wait(360);
  await change(() => queueState.set(queueAt(2)));
  assert.deepEqual(headerAway(), [true, true, true], "the header never blinks between the two");
  await load();
  assert.deepEqual(texts(), ["Song b", "Artist b", "Song c", "Artist c"]);
  await wait(720);
  assert.deepEqual(texts(), []);
  assert.deepEqual(headerAway(), [false, false, false]);
});

test("going back meanwhile, or closing the Queue, ends it at once", async () => {
  await change(() => queueState.set(queueAt(1)));
  await load();
  await change(() => queueState.set(queueAt(0)));
  assert.deepEqual(texts(), []);

  await change(() => queueState.set(queueAt(1)));
  await load();
  await act(async () => tree!.update(page(false)));
  assert.deepEqual(texts(), []);
  assert.deepEqual(headerAway(), [false, false, false]);
});

test("a song that changes with the pages half turned leaves the travelling header alone (#3358)", async () => {
  settled = false;
  await change(() => queueState.set(queueAt(1)));
  await load();
  assert.deepEqual(texts(), []);
  assert.deepEqual(headerAway(), [false, false, false]);
});

test("a row out of sight and Remove animations leave the header to change by itself", async () => {
  scrolled = 200;
  await change(() => queueState.set(queueAt(1)));
  assert.deepEqual(texts(), []);
  scrolled = 0;
  phone.scale = 0;
  await change(() => queueState.set(queueAt(2)));
  assert.deepEqual(texts(), []);
});

test("the header shows the old song until its copy leaves, however late, and never again (#3358)", async () => {
  const seen = () => header.map(([song]) => song);
  header.length = 0;
  await change(() => {
    queueState.set(queueAt(1));
    playbackState.set({ item: item("b") });
  });
  assert.ok(!seen().includes("b"), "the copies aren't drawn yet");
  await load();
  assert.deepEqual(header.at(-1), ["b", true], "both in the commit that shows the copies");
  await wait(720);
  assert.equal(seen().lastIndexOf("a") < seen().indexOf("b"), true);
  assert.deepEqual(headerAway(), [false, false, false]);
});

test("a flight that never leaves gives the header its new song (#3358)", async () => {
  await change(() => {
    queueState.set(queueAt(1));
    playbackState.set({ item: item("b") });
  });
  await change(() => endFlight("queue:next"));
  assert.equal(header.at(-1)![0], "b");
});
