import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestInstance, type ReactTestRenderer } from "react-test-renderer";

import { drawnStyle, flightStubs, phone } from "../perf/flightPhoneStub.ts";
import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const [{ TrackHeader }] = await loadWithStubs<[typeof import("./TrackHeader.tsx")]>(
  [import.meta.resolve("./TrackHeader.tsx")],
  {
    ...flightStubs,
    "@/motion/FlightLayer": stubModule("export const FlightEnd = ({ children }) => children;"),
    "@/catalog/Artwork": stubModule('export const Artwork = "artwork";'),
    "@/catalog/MemberCircle": stubModule("export const MemberCircle = () => null;"),
    "@/components/Text": stubModule('export const Text = "text";'),
    "@/motion/Press": stubModule('export const Press = "press";'),
    "./playerMorph": stubModule("export const TurnedPart = ({ children }) => children;"),
    "./playingAdder": stubModule("export const usePlayingAdder = () => undefined;"),
  },
);

let tree: ReactTestRenderer | undefined;
const show = (id: string, { visible = true, cover = id as string | null } = {}) =>
  act(async () => {
    const header = createElement(TrackHeader, {
      item: { id, title: id, artist: `by ${id}`, artworkUri: cover && `${cover}.jpg` } as never,
      onShowPlayer: () => {},
      visible,
    });
    if (tree) tree.update(header);
    else tree = create(header);
  });
const covers = () => tree!.root.findAll((node) => String(node.type) === "artwork");
const loads = (song: string) =>
  act(async () => {
    for (const { props } of covers())
      if (props["uri"] === `${song}.jpg`) (props["onReady"] as (uri: string) => void)(props["uri"]);
  });
const opacity = (node: ReactTestInstance | null): number =>
  node === null
    ? 1
    : Number(drawnStyle(node.props["style"])["opacity"] ?? 1) * opacity(node.parent);
/** All that shows of the header, each part with how much of it does when that isn't all. */
const seen = () =>
  [...covers(), ...tree!.root.findAll((node) => String(node.type) === "text")].flatMap((node) => {
    const shows = opacity(node);
    const what = node.props["children"] ?? node.props["uri"] ?? "placeholder";
    return shows === 0 ? [] : [shows === 1 ? String(what) : `${what} ${shows}`];
  });
const whole = (song: string) => [`${song}.jpg`, song, `by ${song}`];

beforeEach(async () => {
  phone.running.clear();
  if (tree) await act(async () => tree!.unmount());
  tree = undefined;
  await show("a");
  await loads("a");
});

test("with no frame to spare the header is the old song whole, then the new one whole (#3358)", async () => {
  await show("b");
  assert.deepEqual(seen(), whole("a"), "until the new cover is loaded");
  const coming = covers().find(({ props }) => props["uri"] === "b.jpg");
  await loads("b");
  assert.deepEqual(seen(), whole("b"), "in one commit, that no frame has to follow");
  assert.deepEqual(covers(), [coming], "the cover that loaded is the one that shows");
  assert.equal(phone.running.size, 0);
});

test("a second song takes the place of the one still to come", async () => {
  await show("b");
  await show("c");
  assert.deepEqual(seen(), whole("a"));
  await loads("b");
  assert.deepEqual(seen(), whole("a"));
  await loads("c");
  assert.deepEqual(seen(), whole("c"));
  await show("a");
  assert.deepEqual(seen(), whole("c"), "a song seen before waits for its cover too");
  await show("c");
  assert.deepEqual(seen(), whole("c"));
});

test("a cover that is late keeps the song from showing only for a while", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  await show("b");
  await act(async () => t.mock.timers.tick(399));
  assert.deepEqual(seen(), whole("a"));
  await act(async () => t.mock.timers.tick(1));
  assert.deepEqual(seen(), whole("b"));
});

test("with no new cover to wait for, or out of sight, the song is there at once", async () => {
  const [cover] = covers();
  await show("b", { cover: "a" });
  assert.deepEqual(seen(), ["a.jpg", "b", "by b"]);
  assert.deepEqual(covers(), [cover], "the same cover stays as it is");
  await show("c", { cover: null });
  assert.deepEqual(seen(), ["placeholder", "c", "by c"]);
  await show("b");
  await loads("b");
  await show("c", { cover: null });
  await show("b");
  assert.deepEqual(seen(), ["placeholder", "c", "by c"], "one that has to load again");
  await show("d", { visible: false });
  assert.deepEqual(seen(), whole("d"));
});
