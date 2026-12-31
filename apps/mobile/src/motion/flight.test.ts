import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
import { createElement, Fragment, type ReactNode } from "react";
import { act, create, type ReactTestInstance, type ReactTestRenderer } from "react-test-renderer";

import { drawnStyle as flat, flightStubs, phone, viewAt as view } from "../perf/flightPhoneStub.ts";
import { loadWithStubs } from "../perf/renderHarness.ts";

Object.assign(globalThis, {
  IS_REACT_ACT_ENVIRONMENT: true,
  requestAnimationFrame: (run: () => void) => run(),
});

const [flight, layer] = await loadWithStubs<
  [typeof import("./flight.ts"), typeof import("./FlightLayer.tsx")]
>([import.meta.resolve("./flight.ts"), import.meta.resolve("./FlightLayer.tsx")], {
  ...flightStubs,
});
const { afterFlights, endFlight, endLook, flights, returnFlight, startFlight } = flight;
const { FlightEnd, FlightLayer, useFlightHeading, useFlightProgress, useHeldInFlight } = layer;

type Rect = { left: number; top: number; right: number; bottom: number };
const row: Rect = { left: 24, top: 480, right: 72, bottom: 528 };
const page: Rect = { left: 0, top: 0, right: 384, bottom: 384 };

let tree: ReactTestRenderer;
/** Where each destination measures, by the part it is the end of. */
let places: Record<string, Rect | undefined>;
const show = (screen: ReactNode) =>
  act(async () => {
    const content = createElement(Fragment, null, createElement(FlightLayer), screen);
    if (tree) tree.update(content);
    else
      tree = create(content, {
        createNodeMock: ({ props }) => {
          const testID = flat((props as { style?: unknown }).style)["testID"] as string | undefined;
          return view(() => (testID === undefined ? undefined : places[testID]));
        },
      });
  });
const end = (part: string, extra: object = {}) =>
  createElement(
    FlightEnd,
    // The mock reads which end a host view is from its style, the only prop a caller gives it.
    { flight: "artist", part, style: { testID: part } as object, ...extra },
    part,
  );

const hosts = (type: string): ReactTestInstance[] =>
  tree.root.findAll((node) => (node.type as unknown) === type);
/** Whether something round [node] keeps it out of sight. */
const hidden = ({ parent }: ReactTestInstance): boolean =>
  parent !== null &&
  (((parent.type as unknown) === "view" && flat(parent.props.style)["opacity"] === 0) ||
    hidden(parent));
/** The boxes the copies cover on screen now. */
const copies = (): Rect[] =>
  hosts("view").flatMap((node) => {
    const style = flat(node.props.style);
    // One that only loads is out of sight.
    if (hidden(node)) return [];
    const moves = style["transform"] as Record<string, number>[] | undefined;
    if (!moves?.some((move) => "translateX" in move) || style["width"] === undefined) return [];
    const { translateX, translateY, scaleX, scaleY } = Object.assign({}, ...moves);
    const width = style["width"] as number;
    const height = style["height"] as number;
    const left = Math.round(translateX + (width * (1 - scaleX)) / 2);
    const top = Math.round(translateY + (height * (1 - scaleY)) / 2);
    return [
      {
        left,
        top,
        right: Math.round(left + width * scaleX),
        bottom: Math.round(top + height * scaleY),
      },
    ];
  });
/** How much of a destination's own content shows. */
const shown = (part: string): number => {
  const outer = hosts("view").find(({ props }) => flat(props.style)["testID"] === part)!;
  const inner = outer.findAll((node) => (node.type as unknown) === "view")[1]!;
  return (
    (flat(outer.props.style)["opacity"] as number) * (flat(inner.props.style)["opacity"] as number)
  );
};
const pass = (ms: number) =>
  act(async () => {
    // Those running now: one that ends may start another.
    Array.from(phone.running.values()).forEach((tick) => tick(ms));
  });
const imageLoads = () =>
  act(async () => {
    for (const { props } of hosts("image")) props.onLoad();
  });

const tap = (extra: object = {}, from: Rect | null = row) =>
  act(async () =>
    startFlight("artist", {
      ms: 600,
      parts: {
        portrait: {
          draw: { image: "file:///a" },
          from: { at: () => (from === null ? null : view(() => from)), radius: 24 },
        },
      },
      ...extra,
    }),
  );

beforeEach(async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  Object.assign(phone, { scale: 1, reach: 0 });
  phone.running.clear();
  places = { portrait: page, name: { left: 60, top: 40, right: 360, bottom: 72 } };
  await show(null);
});
afterEach(async () => {
  await show(null);
  await act(async () => {
    for (const key of flights.get().keys()) endFlight(key);
  });
  mock.timers.reset();
});

test("nothing is drawn while idle, and the tap itself only starts to load the picture", async () => {
  assert.equal(hosts("view").length, 0);
  await tap();
  assert.equal(hosts("image").length, 1);
  assert.deepEqual(copies(), []);
  assert.equal(phone.running.size, 0);
});

test("a tapped portrait grows into the page's and hands over to it", async () => {
  await tap();
  await show(end("portrait"));
  // The page's own never shows ahead of the copy.
  assert.equal(shown("portrait"), 0);
  assert.deepEqual(copies(), [], "the row shows its own until the copy is ready");
  await imageLoads();
  assert.deepEqual(copies(), [row]);
  await pass(300);
  assert.deepEqual(copies(), [{ left: 12, top: 240, right: 228, bottom: 456 }]);
  await pass(300);
  assert.deepEqual(copies(), []);
  assert.equal(shown("portrait"), 1);
});

test("Back flies it home along the same path as the page unmounts", async () => {
  const ends: string[] = [];
  await tap({ onEnd: (at: string) => ends.push(at) });
  await show(end("portrait"));
  await imageLoads();
  await pass(600);
  await show(null);
  assert.deepEqual(copies(), [page]);
  await imageLoads();
  await pass(150);
  const back = copies();
  await pass(450);
  assert.deepEqual(copies(), []);
  assert.deepEqual(ends, ["to", "from"]);
  await tap();
  await show(end("portrait"));
  await imageLoads();
  await pass(450);
  assert.deepEqual(copies(), back);
});

test("Back in the middle turns it round where it is, in the time it took to get there", async () => {
  await tap();
  await show(end("portrait"));
  await imageLoads();
  await pass(200);
  const there = copies();
  assert.equal(there.length, 1);
  await show(null);
  assert.deepEqual(copies(), there);
  await pass(200);
  assert.deepEqual(copies(), []);
  assert.equal(flights.get().size, 0);
});

test("the same tap again on its way home goes back out from there", async () => {
  await tap();
  await show(end("portrait"));
  await imageLoads();
  await pass(300);
  await show(null);
  await pass(100);
  const there = copies();
  assert.equal(there.length, 1);
  await tap();
  await show(end("portrait"));
  assert.deepEqual(copies(), there);
  await pass(400);
  assert.deepEqual(copies(), []);
  assert.equal(shown("portrait"), 1);
});

test("a destination that moves is followed without a jump", async () => {
  await tap();
  await show(end("portrait"));
  await imageLoads();
  await pass(300);
  const there = copies();
  assert.equal(there.length, 1);
  places["portrait"] = { left: 0, top: 100, right: 384, bottom: 484 };
  const outer = hosts("view").find(({ props }) => flat(props.style)["testID"] === "portrait")!;
  await act(async () => outer.props.onLayout());
  assert.deepEqual(copies(), there);
  await pass(299);
  assert.ok(Math.abs(copies()[0]!.top - 100) <= 2);
});

test("a source out of sight hides nothing: the page's own fades in", async () => {
  for (const from of [null, { ...row, top: -20 }, { left: 24, top: 700, right: 72, bottom: 748 }]) {
    phone.reach = 150;
    await tap({ underChrome: true }, from);
    await show(end("portrait"));
    assert.deepEqual(copies(), []);
    await pass(150);
    assert.equal(shown("portrait"), 0.5);
    await pass(450);
    assert.equal(shown("portrait"), 1);
    await show(null);
  }
});

test("an image that isn't ready stays out, and never holds the parts that are", async () => {
  await tap({
    parts: {
      portrait: { draw: { image: "file:///a" }, from: { at: row } },
      name: { draw: { text: "Name" }, from: { at: { ...row, right: 120 }, size: 15 } },
    },
  });
  await show(createElement(Fragment, null, end("portrait"), end("name", { size: 26 })));
  assert.equal(copies().length, 0);
  assert.equal(phone.running.size, 0);
  await act(async () => (mock.timers.tick(100), mock.timers.tick(1)));
  assert.equal(copies().length, 1);
  await pass(150);
  assert.equal(shown("portrait"), 0.5);
  assert.equal(shown("name"), 0);
});

const LED = {
  lead: "portrait",
  parts: {
    portrait: {
      draw: { image: "file:///a" },
      from: { at: row },
      window: [0, 0.8],
      dissolves: true,
    },
    name: { draw: { text: "Name" }, from: { at: { ...row, right: 120 }, size: 15 } },
  },
};

test("without its lead's picture the page just opens, and no name flies alone", async () => {
  await tap(LED);
  await show(createElement(Fragment, null, end("portrait"), end("name", { size: 26 })));
  await act(async () => (mock.timers.tick(100), mock.timers.tick(1)));
  assert.deepEqual(copies(), []);
  assert.deepEqual([shown("portrait"), shown("name")], [1, 1]);
  await show(null);
  assert.equal(flights.get().get("artist")?.towards, "from", "Back still has it to fly home");
});

test("a part that only goes out isn't drawn on Back, and its source shows at once", async () => {
  const { portrait, name } = LED.parts;
  await tap({ ...LED, parts: { portrait, name: { ...name, outward: true } } });
  await show(createElement(Fragment, null, end("portrait"), end("name", { size: 26 })));
  await imageLoads();
  assert.equal(copies().length, 2);
  await pass(5000);
  await show(null);
  const home = flights.get().get("artist");
  assert.equal(home?.towards, "from");
  assert.equal(copies().length, 1);
  assert.equal(endLook(home, "name", "from"), "here");
  assert.equal(endLook(home, "portrait", "from"), "away");
});

test("only a picture's place is marked for Android to hide", async () => {
  await show(createElement(Fragment, null, end("portrait"), end("name", { size: 26 })));
  const marks = hosts("view").flatMap(({ props }) => props.nativeID ?? []);
  assert.deepEqual(marks, ["flight-end"]);
});

test("a page's ends land, and their loaded pictures leave, in one change for all", async () => {
  const cover = { draw: { image: "file:///a" }, from: { at: row } };
  places = { cover: page, disc: page };
  await tap({ parts: { cover, disc: { ...cover, draw: { image: "file:///b" } } } });
  let changes = 0;
  const stop = flights.subscribe(() => changes++);
  await imageLoads();
  assert.equal(changes, 0, "a picture ready before its page is no news");
  await show(createElement(Fragment, null, end("cover"), end("disc")));
  stop();
  assert.equal(flights.get().get("artist")?.stage, "flying");
  assert.equal(changes, 1);
});

test("a picture that shrinks on its way loads at the size its source has it", async () => {
  await tap({}, { left: 24, top: 120, right: 360, bottom: 456 });
  const box = hosts("view").find(
    ({ props }) =>
      "translateX" in ((flat(props.style)["transform"] as object[] | undefined)?.[0] ?? {}),
  );
  assert.equal(flat(box!.props.style)["width"], 336);
});

test("a lead that dissolves shows its end under it from its landing, and covers it again before it leaves", async () => {
  await tap({ ...LED, keeps: true });
  await show(createElement(Fragment, null, end("portrait"), end("name", { size: 26 })));
  await imageLoads();
  await pass(470);
  assert.equal(shown("portrait"), 0);
  await pass(20);
  assert.equal(shown("portrait"), 1);
  await pass(110);
  assert.equal(hosts("image").length, 1, "its picture waits for Back");
  assert.deepEqual(copies(), [], "out of sight");
  await show(null);
  assert.equal(flights.get().get("artist")?.stage, "flying", "with nothing to load");
  await pass(30);
  assert.deepEqual(copies()[0], page, "half in, it stands still over the page's own");
  await pass(30);
  assert.deepEqual(copies()[0], page);
  await pass(60);
  assert.notDeepEqual(copies()[0], page);
  await pass(420);
  assert.equal(flights.get().size, 0);
});

test("a destination that comes too late opens as usual", async () => {
  await tap();
  await act(async () => mock.timers.tick(400));
  await show(end("portrait"));
  assert.equal(shown("portrait"), 1);
  assert.deepEqual(copies(), []);
});

test("with Remove animations nothing flies, out or back", async () => {
  phone.scale = 0;
  await tap();
  await show(end("portrait"));
  assert.equal(shown("portrait"), 1);
  assert.equal(flights.get().size, 0);
  phone.scale = 1;
  await show(null);
  await tap();
  await show(end("portrait"));
  await imageLoads();
  await pass(600);
  phone.scale = 0;
  await act(async () => assert.equal(returnFlight("artist"), false));
  assert.deepEqual(copies(), []);
  assert.equal(shown("portrait"), 1);
});

test("what moves along follows the flight, and rests where its screen does without one", async () => {
  const seen: number[] = [];
  const Beside = () => {
    const progress = useFlightProgress("artist", 1);
    seen.push(progress.get());
    return null;
  };
  await show(createElement(Beside));
  assert.equal(seen.at(-1), 1);
  await show(null);
  await tap();
  await show(createElement(Fragment, null, createElement(Beside), end("portrait")));
  assert.equal(seen.at(-1), 0);
  await show(null);
  await tap();
  // A page without any end of the flight never waits for it.
  await show(createElement(Beside, { key: "alone" }));
  assert.equal(seen.at(-1), 1);
});

test("a card's flight goes back as it closes, with what it carries drawn afresh", async () => {
  const ends: string[] = [];
  let ink = "dark";
  await tap({
    onEnd: (at: string) => ends.push(at),
    parts: {
      verse: {
        draw: { node: () => createElement("verse", null, ink) },
        from: { at: row },
        to: { at: page },
      },
    },
  });
  const verse = () => tree.root.findByType("verse" as never).props.children as string;
  assert.equal(verse(), "dark");
  await pass(600);
  assert.deepEqual(copies(), []);
  ink = "light";
  await act(async () => assert.equal(returnFlight("artist"), true));
  assert.equal(verse(), "light");
  assert.deepEqual(copies(), [page]);
  await pass(600);
  assert.deepEqual(ends, ["to", "from"]);
  await act(async () => assert.equal(returnFlight("artist"), false));
});

test("a flight on its own screen sets off within two frames, whatever hasn't loaded (#3358)", async () => {
  await act(async () =>
    startFlight("artist", {
      ms: 600,
      parts: {
        portrait: { draw: { image: "file:///a" }, from: { at: row }, to: { at: page } },
        bar: { draw: { shape: "#fff" }, from: { at: row }, to: { at: page } },
      },
    }),
  );
  assert.equal(phone.running.size, 0);
  await act(async () => mock.timers.tick(34));
  assert.equal(phone.running.size, 1);
});

test("only the last flights are kept to fly home", async () => {
  for (let at = 0; at < 12; at++) {
    await act(async () =>
      startFlight(`shape:${at}`, {
        ms: 100,
        parts: { bar: { draw: { shape: "#fff" }, from: { at: row }, to: { at: page } } },
      }),
    );
    await pass(100);
  }
  assert.deepEqual(
    [...flights.get().keys()],
    [4, 5, 6, 7, 8, 9, 10, 11].map((at) => `shape:${at}`),
  );
});

const nameFrom = (place: object = {}) => ({
  parts: { name: { draw: { text: "Name" }, from: { at: { ...row, right: 120 }, size: 15 } } },
  ...place,
});

test("a title that takes two lines where it lands isn't flown as one", async () => {
  await tap(nameFrom());
  places["name"] = { left: 60, top: 40, right: 360, bottom: 104 };
  await show(end("name", { size: 26 }));
  assert.deepEqual(copies(), []);
  await show(null);
  await tap(nameFrom());
  // As tall, but one line of a larger type.
  await show(end("name", { size: 40 }));
  assert.equal(copies().length, 1);
});

test("an end that stays leaves its flight landed, to fly home when its page says so", async () => {
  await tap();
  await show(end("portrait", { stays: true }));
  await imageLoads();
  await pass(600);
  await show(null);
  assert.deepEqual(copies(), []);
  assert.equal(flights.get().get("artist")?.stage, "resting");
  await show(end("portrait", { stays: true }));
  await act(async () => void returnFlight("artist", { portrait: { image: "file:///b" } }));
  assert.deepEqual(copies(), [page]);
  // What it carries home is what its page shows by now.
  assert.deepEqual(hosts("image")[0]!.props.source, { uri: "file:///b" });
});

test("a screen reads where the flight is heading until it is over", async () => {
  const heard: string[] = [];
  const Reads = () => {
    heard.push(useFlightHeading("artist"));
    return null;
  };
  const both = () => createElement(Fragment, null, createElement(Reads), end("portrait"));
  await tap();
  await show(both());
  await imageLoads();
  await pass(600);
  await act(async () => void returnFlight("artist"));
  await imageLoads();
  await pass(600);
  assert.deepEqual([...new Set(heard)], ["to", "rest", "from", ""]);
});

test("what a page left for later waits until nothing is on its way", async () => {
  const done: string[] = [];
  afterFlights(() => done.push("at rest"));
  assert.deepEqual(done, ["at rest"]);
  await tap();
  await show(end("portrait"));
  afterFlights(() => done.push("landed"));
  await imageLoads();
  await pass(300);
  assert.deepEqual(done, ["at rest"]);
  await pass(400);
  assert.deepEqual(done, ["at rest", "landed"]);
});

test("a page that draws its place anew keeps its flight", async () => {
  await tap();
  await show(createElement("view" as never, { key: "a" }, end("portrait")));
  await imageLoads();
  await pass(600);
  await show(createElement("view" as never, { key: "b" }, end("portrait")));
  assert.equal(flights.get().get("artist")?.stage, "resting");
  assert.deepEqual(copies(), []);
});

test("what a page reads while its flight is on its way shows once it has landed", async () => {
  let renders = 0;
  const Songs = ({ count }: { count: number }) => {
    renders++;
    return String(count);
  };
  const Page = ({ count }: { count: number }) =>
    useHeldInFlight(
      "artist",
      createElement(Fragment, null, end("portrait"), createElement(Songs, { count })),
    );
  const shows = () => tree.root.findByType(Songs).props.count;
  await tap();
  await show(createElement(Page, { count: 0 }));
  await show(createElement(Page, { count: 9 }));
  assert.deepEqual([shows(), renders], [9, 2], "read in time: the page is still unseen");
  await imageLoads();
  await show(createElement(Page, { count: 20 }));
  await pass(300);
  assert.deepEqual([shows(), renders], [9, 2]);
  await pass(400);
  assert.deepEqual([shows(), renders], [20, 3]);
});
