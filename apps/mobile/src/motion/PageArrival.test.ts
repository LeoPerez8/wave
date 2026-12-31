import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, mock, test } from "node:test";
import { createElement, Suspense, use } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { drawnStyle, flightStubs, phone, viewAt } from "../perf/flightPhoneStub.ts";
import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";
import type { Measurable } from "./measureRect.ts";

// A page a flight opens comes in over its list, on the flight's own first frame (#3358).

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const at = (path: string) => import.meta.resolve(path);
/** What Android is told of how pages close, and what the phone draws. */
const told = {
  closes: [] as string[][],
  released: [] as [route: string, covers: boolean][],
  effects: "full" as "full" | "simple",
};
Object.assign(globalThis, { __pageArrival: told });
const [
  { PageArrival },
  { endFlight, endFlightsHome, flightDrawn, flights, landFlight, startFlight },
  { FlightEnd },
  { startPageFlight, withFlight },
  { headInSight },
] = await loadWithStubs<
  [
    typeof import("./PageArrival.tsx"),
    typeof import("./flight.ts"),
    typeof import("./FlightLayer.tsx"),
    typeof import("./pageFlight.ts"),
    typeof import("./measureRect.ts"),
  ]
>(
  [
    at("./PageArrival.tsx"),
    at("./flight.ts"),
    at("./FlightLayer.tsx"),
    at("./pageFlight.ts"),
    at("./measureRect.ts"),
  ],
  {
    ...flightStubs,
    "expo-router": stubModule("export const useLocalSearchParams = () => ({});"),
    "@/glass/phoneEffects": stubModule(
      "export const phoneEffects = () => globalThis.__pageArrival.effects;",
    ),
    "@/native/waveNative": stubModule(`export const WaveNative = {
    closePageWith: (...told) => globalThis.__pageArrival.closes.push(told),
    releasePage: (...told) => globalThis.__pageArrival.released.push(told),
  };`),
  },
);

let tree: ReactTestRenderer;
let renders = 0;
const Page = () => {
  renders++;
  return null;
};
const open = (animation: string, flight?: string) =>
  act(async () => {
    tree = create(
      createElement(
        PageArrival,
        { route: { params: { flight } }, animation } as never,
        createElement(Page),
      ),
    );
  });
const page = () => tree.root.findAll(({ type }) => (type as unknown) === "view")[0];
const opacity = () => drawnStyle(page()?.props.style)["opacity"];
const pass = (ms: number) =>
  act(async () => Array.from(phone.running.values()).forEach((tick) => tick(ms)));
const start = (extra: object = {}) =>
  startFlight("page:1", {
    ms: 600,
    lead: "cover",
    landWithin: 1500,
    parts: {
      cover: {
        draw: { image: "file:///a" },
        from: { at: { left: 24, top: 200, right: 72, bottom: 248 } },
      },
    },
    ...extra,
  });
const land = () =>
  landFlight("page:1", "cover", { at: { left: 24, top: 90, right: 360, bottom: 426 } });

beforeEach(() => {
  mock.timers.enable({ apis: ["setTimeout"] });
  Object.assign(phone, { scale: 1, reach: 0 });
  phone.running.clear();
  renders = 0;
  hero = HERO;
  Object.assign(told, { closes: [], released: [], effects: "full" });
});
afterEach(async () => {
  await act(async () => tree.unmount());
  for (const key of flights.get().keys()) endFlight(key);
  mock.timers.reset();
});

test("the page waits unseen for its flight, then both move from the same frame, with no render", async () => {
  start();
  await open("fade", "page:1");
  assert.equal(opacity(), 0);
  await act(async () => land());
  assert.equal(phone.running.size, 0, "its picture isn't ready");
  assert.equal(opacity(), 0);
  const before = renders;
  await act(async () => flightDrawn("page:1", "cover"));
  assert.equal(phone.running.size, 2, "the copy and the page");
  await pass(150);
  assert.equal(opacity(), 0.5);
  await pass(150);
  assert.equal(opacity(), 1);
  assert.equal(renders, before);
});

test("it fades as one picture, so what both screens draw alike never dims", async () => {
  await open("fade");
  assert.equal(page()?.props.needsOffscreenAlphaCompositing, true);
});

test("a flight that can't leave gives way, and the page fades in without it", async () => {
  start();
  await open("fade", "page:1");
  await act(async () => (mock.timers.tick(100), mock.timers.tick(1)));
  assert.equal(flights.get().size, 0);
  await pass(300);
  assert.equal(opacity(), 1);
});

test("however long the page takes, Android can see it isn't whole, and only then lets go", async () => {
  start({ landWithin: 60_000, takeOffWithin: 60_000 });
  await open("fade", "page:1");
  assert.equal(page()?.props.nativeID, "page-arrival");
  await act(async () => mock.timers.tick(5000));
  await pass(5000);
  assert.equal(opacity(), 0, "the list under it holds until this is 1 (PageHold.kt)");
  await act(async () => land());
  await act(async () => flightDrawn("page:1", "cover"));
  await pass(150);
  assert.ok((opacity() as number) < 1);
  await pass(300);
  assert.equal(opacity(), 1);
});

test("a slower page asks for longer", async () => {
  start({ takeOffWithin: 400 });
  await open("fade", "page:1");
  await act(async () => mock.timers.tick(300));
  assert.equal(flights.get().size, 1);
  assert.equal(opacity(), 0);
});

test("a page that slides in is just there", async () => {
  await open("default");
  assert.equal(page(), undefined);
});

/** Where the tapped row is; null once it is gone or shows another item. */
let row: { left: number; top: number; right: number; bottom: number } | null;
const ROW = { left: 24, top: 200, right: 72, bottom: 248 };
const HERO = { left: 0, top: 0, right: 384, bottom: 384 };
/** Where the page has it now. */
let hero = HERO;
/** Opens the screen of route [name] from the row, as a push does, and lands its flight: its key. */
const landOn = async (name: string, plan: object = {}): Promise<string> => {
  row = ROW;
  const flight = startPageFlight(
    "a",
    {
      ms: 600,
      parts: { cover: { draw: { image: "file:///a" }, from: { at: () => row } } },
      ...plan,
    },
    "cover",
  )!;
  withFlight("", "a");
  // A screen that brings its own stack isn't given the params of its page.
  const route = { key: `${name}-${flight}`, name, params: name === "library" ? {} : { flight } };
  await act(async () => {
    tree = create(
      createElement(
        PageArrival,
        { route, animation: "fade" } as never,
        createElement(FlightEnd, { flight, part: "cover" }, "cover"),
      ),
      { createNodeMock: () => viewAt(() => hero) },
    );
  });
  await act(async () => flightDrawn(flight, "cover"));
  await pass(600);
  assert.deepEqual(told.closes, [], "open, it asks for nothing");
  return flight;
};
const landed = () => [...flights.get().values()][0];
/** The album's page: its flight ends as it lands. */
const once = { onEnd: () => [...flights.get().keys()].forEach(endFlight) };
const back = () => act(async () => tree.unmount());

test("Back with its row in place fades the page as its picture flies home", async () => {
  await landOn("artist/[id]");
  await back();
  assert.equal(landed()?.towards, "from");
  assert.deepEqual(told.closes, []);
});

test("the closing page holds until the copy covers it, and only then does the copy move", async () => {
  const draw = { image: "file:///a" };
  const cover = { draw, from: { at: () => row }, window: [0, 0.6], dissolves: true };
  const flight = await landOn("artist/[id]", { parts: { cover } });
  await back();
  await act(async () => flightDrawn(flight, "cover"));
  assert.equal(landed()?.stage, "flying");
  const { progress } = landed()!;
  await pass(30);
  assert.deepEqual(told.released, []);
  assert.ok(progress.get() > 0.6, "a copy moves from the end of its window on");
  await pass(30);
  assert.deepEqual(told.released, [[`artist/[id]-${flight}`, true]]);
  assert.equal(progress.get(), 0.6);
  await pass(60);
  assert.ok(progress.get() < 0.6);
});

test("a flight home that can't leave lets the page go as it is", async () => {
  const flight = await landOn("artist/[id]");
  await back();
  assert.equal(landed()?.stage, "loading", "its picture has to load again");
  assert.deepEqual(told.released, []);
  await act(async () => (mock.timers.tick(100), mock.timers.tick(1)));
  assert.equal(landed(), undefined);
  assert.deepEqual(told.released, [[`artist/[id]-${flight}`, false]]);
});

test("Back halfway in turns the flight round, and the page fades", async () => {
  await landOn("artist/[id]", { ms: 2400 });
  assert.equal(landed()?.stage, "flying");
  await back();
  assert.equal(landed()?.towards, "from");
  assert.deepEqual(told.closes, []);
});

for (const [why, change] of [
  ["its row is gone or shows another item", () => (row = null)],
  ["its row scrolled away", () => (row = { ...ROW, top: -30, bottom: 18 })],
  ["its row is in a hidden tab", () => (row = { left: 0, top: 0, right: 0, bottom: 0 })],
  ["its flight was dropped for newer ones", (flight: string) => endFlight(flight)],
] as const)
  test(`Back closes the page as any other when ${why}`, async () => {
    const flight = await landOn("artist/[id]");
    await act(async () => void change(flight));
    await back();
    assert.equal(flights.get().size, 0);
    assert.deepEqual(told.closes, [[`artist/[id]-${flight}`, "default"]]);
  });

test("so it does when a deeper page covered it: what closes in sight is that one", async () => {
  row = ROW;
  const never = new Promise<never>(() => {});
  // What a screen under another is (react-freeze).
  const Frozen = ({ frozen }: { frozen: boolean }) => (frozen ? use(never) : null);
  const parts = { cover: { draw: { image: "file:///a" }, from: { at: () => row } } };
  const flight = startPageFlight("a", { ms: 600, parts }, "cover")!;
  withFlight("", "a");
  const route = { key: `library-${flight}`, name: "library", params: {} };
  const stack = (frozen: boolean) =>
    createElement(
      PageArrival,
      { route, animation: "fade" } as never,
      createElement(
        Suspense,
        { fallback: null },
        createElement(Frozen, { frozen }),
        createElement(FlightEnd, { flight, part: "cover" }, "cover"),
      ),
    );
  await act(async () => {
    tree = create(stack(false), { createNodeMock: () => viewAt(() => HERO) });
  });
  await act(async () => flightDrawn(flight, "cover"));
  await pass(600);
  await act(async () => tree.update(stack(true)));
  assert.equal(landed()?.stage, "resting", "covered, it is kept for the way home");
  await act(async () => tree.update(stack(false)));
  assert.equal(landed()?.stage, "resting");
  await act(async () => tree.update(stack(true)));
  await back();
  assert.equal(landed(), undefined);
  assert.deepEqual(told.closes, [[route.key, "default"]]);
});

// Find takes the head out of the list while a query is typed, and puts it back once it's cleared.
/** Shows the open page of [flight] with its head, or without. */
const shows = (name: string, flight: string, head: boolean) =>
  act(async () =>
    tree.update(
      createElement(
        PageArrival,
        {
          route: { key: `${name}-${flight}`, name, params: { flight } },
          animation: "fade",
        } as never,
        head ? createElement(FlightEnd, { flight, part: "cover" }, "cover") : null,
      ),
    ),
  );

test("a head that leaves its open page takes nothing home, and Back closes the page as any other", async () => {
  const flight = await landOn("artist/[id]");
  await shows("artist/[id]", flight, false);
  assert.equal(landed()?.stage, "resting");
  assert.equal(phone.running.size, 0, "nothing moves");
  assert.deepEqual(told.closes, []);
  await back();
  assert.equal(flights.get().size, 0, "and nothing is kept for a page that is gone");
  assert.deepEqual(told.closes, [[`artist/[id]-${flight}`, "default"]]);
});

test("the head back on its page, Back flies home as before", async () => {
  const flight = await landOn("artist/[id]");
  for (const head of [false, true, false, true]) {
    await shows("artist/[id]", flight, head);
    assert.equal(landed()?.stage, "resting");
  }
  await back();
  assert.equal(landed()?.towards, "from");
  assert.deepEqual(told.closes, []);
});

test("a head that leaves its open page mid-flight takes the copy with it", async () => {
  const flight = await landOn("artist/[id]", { ms: 2400 });
  assert.equal(landed()?.stage, "flying");
  await shows("artist/[id]", flight, false);
  assert.equal(landed(), undefined);
});

test("a head back while the list is scrolled past it is where Back leaves from, once in sight", async () => {
  const flight = await landOn("artist/[id]");
  const SCROLLED = { ...HERO, top: HERO.top + 52, bottom: HERO.bottom + 52 };
  let at: typeof HERO | undefined;
  const put = (head: boolean) =>
    act(async () =>
      tree.update(
        createElement(
          PageArrival,
          {
            route: { key: `artist/[id]-${flight}`, name: "artist/[id]", params: { flight } },
            animation: "fade",
          } as never,
          head
            ? createElement(
                FlightEnd,
                {
                  flight,
                  part: "cover",
                  place: (view: unknown) => (view ? at : undefined),
                } as never,
                "cover",
              )
            : null,
        ),
      ),
    );
  await put(false);
  await put(true);
  at = SCROLLED;
  await back();
  assert.equal(landed()?.towards, "from");
  assert.deepEqual(landed()?.parts["cover"]?.toRect, SCROLLED);
});

for (const [where, y] of [
  ["out of sight", -500],
  ["partly out of sight", -52],
] as const)
  test(`Back with the head scrolled ${where} closes the page as any other, and nothing flies`, async () => {
    const flight = await landOn("artist/[id]");
    const at = { ...HERO, top: HERO.top + y, bottom: HERO.bottom + y };
    const place = (view: unknown) =>
      view ? headInSight(viewAt(() => at) as Measurable) : undefined;
    await act(async () =>
      tree.update(
        createElement(
          PageArrival,
          {
            route: { key: `artist/[id]-${flight}`, name: "artist/[id]", params: { flight } },
            animation: "fade",
          } as never,
          createElement(FlightEnd, { flight, part: "cover", place }, "cover"),
        ),
      ),
    );
    await back();
    assert.equal(landed(), undefined);
    assert.deepEqual(told.closes, [[`artist/[id]-${flight}`, "default"]]);
  });

for (const [what, y, flies] of [
  ["above the window takes nothing home", -HERO.bottom, false],
  ["cut by the window's top leaves from there", -52, true],
] as const)
  test(`a portrait ${what}`, async () => {
    await landOn("artist/[id]");
    hero = { ...HERO, top: HERO.top + y, bottom: HERO.bottom + y };
    await back();
    assert.deepEqual(landed()?.parts["cover"]?.toRect, flies ? hero : undefined);
  });

/** A list's own page, under the one the flight opened. */
const listPage = async () => {
  let list!: ReactTestRenderer;
  const route = { key: "list", name: "playlists", params: {} };
  await act(async () => {
    list = create(createElement(PageArrival, { route, animation: "default" } as never, "list"));
  });
  return () => act(async () => list.unmount());
};
/** Back from the page a flight opened, its copy on its way home. */
const homebound = async (): Promise<string> => {
  const flight = await landOn("artist/[id]");
  await back();
  await act(async () => flightDrawn(flight, "cover"));
  await pass(100);
  assert.equal(landed()?.stage, "flying");
  return flight;
};

test("the page a copy flies home to closing, the copy fades with it and is gone", async () => {
  const close = await listPage();
  await homebound();
  assert.equal(landed()?.shown.get(), 1);
  await close();
  assert.equal(landed()?.shown.get(), 1, "it never goes in one frame");
  await pass(80);
  assert.equal(landed()?.shown.get(), 0.5);
  await pass(80);
  assert.equal(landed(), undefined);
});

test("it takes as long as Android takes to close that page", () => {
  const kotlin = android("java/com/swmansion/rnscreens/PageLeave.kt");
  assert.match(kotlin, /FADES_MS = 160L/);
});

test("where pages close at once, so does the copy with them", async () => {
  const close = await listPage();
  await homebound();
  told.effects = "simple";
  await close();
  assert.equal(landed(), undefined);
});

test("another tab showing takes the copy with it at once, and no other flight", async () => {
  await homebound();
  start();
  await act(async () => endFlightsHome());
  assert.deepEqual([...flights.get().keys()], ["page:1"]);
});

test("one of two ends of a cover that changes picture mid-flight goes, and the flight goes on", async () => {
  const flight = await landOn("artist/[id]", { ms: 2400 });
  const pictures = (...keys: string[]) =>
    act(async () =>
      tree.update(
        createElement(
          PageArrival,
          {
            route: { key: `artist/[id]-${flight}`, name: "artist/[id]", params: { flight } },
            animation: "fade",
          } as never,
          keys.map((key) => createElement(FlightEnd, { key, flight, part: "cover" }, key)),
        ),
      ),
    );
  await pictures("a", "b");
  await pictures("b");
  assert.equal(landed()?.stage, "flying");
  assert.equal(landed()?.towards, "to");
});

test("so does the album the player opened, whose flight ends as it lands", async () => {
  const flight = await landOn("library", once);
  await back();
  assert.deepEqual(told.closes, [[`library-${flight}`, "default"]]);
});

test("with simple effects it closes at once, as any page then does", async () => {
  told.effects = "simple";
  const flight = await landOn("library", once);
  await back();
  assert.deepEqual(told.closes, [[`library-${flight}`, "none"]]);
});

test("a Recap goes down, as one opened without a flight", async () => {
  const flight = await landOn("recap/[id]", once);
  await back();
  assert.deepEqual(told.closes, [[`recap/[id]-${flight}`, "fade_from_bottom"]]);
});

test("a page that fades in with no flight tells Android how it closes, so it isn't held (#3358)", async () => {
  await act(async () => {
    tree = create(
      createElement(
        PageArrival,
        { route: { key: "access-1", name: "access", params: {} }, animation: "fade" } as never,
        createElement(Page),
      ),
    );
  });
  await back();
  assert.deepEqual(told.closes, [["access-1", "default"]]);
});

const android = (path: string) =>
  readFileSync(
    new URL(`../../node_modules/react-native-screens/android/src/main/${path}`, import.meta.url),
    "utf8",
  );
const anim = (name: string) => android(`res/base/anim/${name}.xml`);
const lasts = (name: string) => Number(/:duration="(\d+)"/.exec(anim(name))?.[1]);
/** The animations of a page that opens, or closes, without a flight: the one that comes, then the other. */
const [opens, closes] = [
  ...android("java/com/swmansion/rnscreens/utils/FragmentTransactionKt.kt").matchAll(
    /StackAnimation\.DEFAULT ->\s+this\.setCustomAnimations\(\s+R\.anim\.(\w+),\s+R\.anim\.(\w+),/g,
  ),
].map(([, comes, goes]) => [comes!, goes!] as const);

test("a page opens and closes in place, so no strip of the screen under it shows beside it", () => {
  for (const name of [...opens!, ...closes!]) assert.doesNotMatch(anim(name), /translate|scale/);
});

test("the screen under a page is whole for as long as the page isn't", () => {
  const [enter, under] = opens!;
  assert.ok(lasts(under) > lasts(enter));
  const kotlin = android("java/com/swmansion/rnscreens/ScreenStackFragment.kt");
  for (const name of closes!)
    assert.match(
      kotlin,
      new RegExp(`R\\.anim\\.${name}\\) return PageLeave\\(`),
      "one clock for both",
    );
});

test("while a page fades in, the screen under it is one picture and not drawn whole each frame", () => {
  const rnscreens = "java/com/swmansion/rnscreens";
  assert.match(
    android(`${rnscreens}/ScreenStackFragment.kt`),
    /R\.anim\.rns_page_hold\) return PageHold\(screen\.container\?\.topScreen, screen\.takeIf \{ !enter \}\)/,
  );
  const layers = android(`${rnscreens}/PageLayers.kt`);
  const ends = /private fun end\(\) \{([\s\S]*?)\n {4}\}/.exec(layers)?.[1] ?? "";
  assert.match(ends, /arrival\.setLayerType\(View\.LAYER_TYPE_NONE/);
  assert.match(
    ends,
    /covered\.setTransitioning\(false\)/,
    "a list kept as a picture scrolls badly",
  );
  const keeps = Number(/COVERED_FOR_MS = (\d+)L/.exec(layers)?.[1]);
  const holds = Number(/ENDS_MS = (\d+)L/.exec(android(`${rnscreens}/PageHold.kt`))?.[1]);
  assert.ok(keeps > holds, "it is one picture for as long as it is under the page");
});
