import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
import { createElement, Fragment, useLayoutEffect, type ReactNode } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { drawnStyle, flightStubs, phone, viewAt } from "../perf/flightPhoneStub.ts";
import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

/** The toast showing: its icon, its Undo, and what tells it has gone. */
const toast: { icon: ReactNode; undo: () => void; gone: () => void } = {
  icon: null,
  undo: () => {},
  gone: () => {},
};
Object.assign(globalThis, { __removedToast: toast });

const [{ coversOf, showRemoved, useRemovedCovers }, { FlightLayer }] = await loadWithStubs<
  [typeof import("./removedCovers.tsx"), typeof import("../motion/FlightLayer.tsx")]
>([import.meta.resolve("./removedCovers.tsx"), import.meta.resolve("../motion/FlightLayer.tsx")], {
  ...flightStubs,
  "@/overlay/undoToast": stubModule(`
    export const showUndoToast = (text, undo, icon) => {
      globalThis.__removedToast.gone();
      return new Promise((gone) => Object.assign(globalThis.__removedToast, { icon, undo, gone }));
    };
  `),
  "@/playback/queueTracks": stubModule(`
    export const queueTracks = {
      get: () => ({ get: (id) => ({ artworkPath: null, thumbPath: "/art/" + id + ".jpg" }) }),
    };
  `),
  "@/catalog/Artwork": stubModule(`export const Artwork = "artwork";`),
});

const entries = (keys: string) =>
  keys.split(" ").map((key) => ({ key, trackId: key, contextIndex: null }));
const ALL = entries("a b c d e f g h i j k l m n");
const without = (keys: string) => ALL.filter(({ key }) => !keys.split(" ").includes(key));

let scrolled = 0;
let list: ReturnType<typeof useRemovedCovers>;
function Queue({ shown, active }: { shown: typeof ALL; active: boolean }) {
  const found = useRemovedCovers({
    entries: shown,
    active,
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
    left: () => 16,
  });
  useLayoutEffect(() => {
    list = found;
  });
  return null;
}

let tree: ReactTestRenderer | undefined;
let page: { shown: typeof ALL; active: boolean };
const show = (change: Partial<typeof page> = {}) =>
  act(async () => {
    page = { ...page, ...change };
    const all = createElement(
      Fragment,
      null,
      createElement(FlightLayer),
      createElement(Queue, page),
      toast.icon,
    );
    if (tree) tree.update(all);
    else
      tree = create(all, {
        createNodeMock: () => viewAt(() => ({ left: 40, top: 40, right: 72, bottom: 72 })),
      });
  });
const remove = async (keys: string) => {
  const covers = coversOf(entries(keys));
  await act(async () => showRemoved("Removed", keys.split(" "), covers, () => {}));
  await show({ shown: without(keys) });
};
const restore = async () => {
  await act(async () => toast.undo());
  await show({ shown: ALL });
};
const images = () => tree!.root.findAll((node) => (node.type as unknown) === "image");
const load = () => act(async () => images().forEach((image) => image.props.onLoad()));
const wait = (ms: number) =>
  act(async () => {
    mock.timers.tick(ms);
    for (const step of Array.from(phone.running.values())) step(ms);
  });
const copies = () =>
  images().map((image) => String((image.props.source as { uri: string }).uri).slice(-5, -4));
/** The copy drawn last: its middle, down the screen, and how much of it shows. */
const copy = () => {
  const boxes = tree!.root
    .findAll((node) => (node.type as unknown) === "view")
    .map((node) => drawnStyle(node.props.style))
    .filter((style) => "translateX" in ((style["transform"] as object[] | undefined)?.[0] ?? {}));
  const box = boxes.at(-1)!;
  const [, down] = box["transform"] as [object, { translateY: number }];
  return { y: Math.round(down.translateY + Number(box["height"]) / 2), opacity: box["opacity"] };
};

beforeEach(async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  phone.scale = 1;
  scrolled = 0;
  toast.icon = null;
  page = { shown: ALL, active: true };
  await show();
});
afterEach(async () => {
  await act(async () => tree?.unmount());
  tree = undefined;
  await act(async () => toast.gone());
  phone.running.clear();
  mock.timers.reset();
});

test("a removed song's cover goes from its row to the toast, and Undo sends it back", async () => {
  await remove("b");
  await load();
  assert.equal(copy().y, 100 + 64 + 56 + 28, "it leaves from its row");
  await wait(640);
  assert.deepEqual(copies(), [], "it waits in the toast");

  await restore();
  assert.deepEqual([...list.away], ["b"], "the row keeps its place empty");
  assert.deepEqual([...list.restored], ["b"]);
  await load();
  assert.equal(copy().y, 56);
  await act(async () => toast.gone());
  await wait(620);
  assert.ok(Math.abs(copy().y - 248) <= 1);
  await wait(20);
  assert.deepEqual(copies(), []);
  assert.equal(list.away.size, 0);
  assert.equal(list.restored.size, 0);
});

test("several removed at once are a stack of three, the first on top", async () => {
  await remove("b c d e");
  assert.deepEqual(copies(), ["d", "c", "b"]);
});

test("a long selection reads no more covers than the toast can show", () => {
  assert.deepEqual([...coversOf(ALL).keys()], ["a", "b", "c", "d"]);
});

test("Undo on the way up turns the cover round where it is", async () => {
  await remove("b");
  await load();
  await wait(320);
  const { y } = copy();
  assert.ok(y > 56 && y < 248);
  await restore();
  await load();
  assert.equal(copy().y, y);
  await wait(640);
  assert.deepEqual(copies(), []);
});

test("removing one after another leaves no cover behind", async () => {
  await remove("b");
  await load();
  await wait(200);
  await remove("c");
  await load();
  await wait(130);
  await wait(640);
  assert.deepEqual(copies(), []);
  await act(async () => toast.gone());
  assert.deepEqual(copies(), []);
});

test("back to a row out of sight, the cover leaves by the edge on that side", async () => {
  await remove("b");
  await load();
  await wait(640);
  scrolled = 400;
  await restore();
  await load();
  await wait(639);
  assert.ok(copy().y < 164 && Number(copy().opacity) < 0.05, "over the top");
});

test("scrolling, leaving the Queue and Remove animations show the row at once", async () => {
  await remove("b");
  await load();
  await wait(640);
  await restore();
  assert.equal(list.away.size, 1);
  await act(async () => list.end());
  assert.equal(list.away.size, 0);
  assert.deepEqual(copies(), []);

  await remove("c");
  await show({ active: false });
  await restore();
  assert.equal(list.away.size, 0);

  phone.scale = 0;
  await show({ active: true });
  await remove("d");
  assert.deepEqual(copies(), []);
  await restore();
  assert.equal(list.away.size, 0);
});
