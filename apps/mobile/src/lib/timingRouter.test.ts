import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";

import { flightStubs } from "../perf/flightPhoneStub.ts";
import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";

// A tap made while the page before it is still unseen opens nothing, whatever it opens (#3358):
// Android would let go of the list under both.

const pushes: unknown[] = [];
const lines: string[] = [];
Object.assign(globalThis, { __pushes: pushes, __lines: lines });
const at = (path: string) => import.meta.resolve(path);
const [
  { router },
  { startPageFlight, withFlight },
  { endFlight, flightDrawn, flights, landFlight, leaveFlight },
] = await loadWithStubs<
  [
    typeof import("./timingRouter.ts"),
    typeof import("../motion/pageFlight.ts"),
    typeof import("../motion/flight.ts"),
  ]
>([at("./timingRouter.ts"), at("../motion/pageFlight.ts"), at("../motion/flight.ts")], {
  ...flightStubs,
  "expo-router": stubModule(`
    export const useLocalSearchParams = () => ({});
    export const router = { push: href => globalThis.__pushes.push(href) };
  `),
  "@/log/appLog": stubModule(
    "export const appLog = (level, tag, line) => void globalThis.__lines.push(line);",
  ),
  "./prefetchOnRest": stubModule(
    "export const abandonRest = () => {}, navigateAdopting = (_, go) => go();",
  ),
  "./timing": stubModule(`
    export const activeTiming = () => null, beginTiming = () => {}, hasTimingTouch = () => false,
      timingLinkNavigated = () => {};
  `),
});

const PLACE = { left: 24, top: 200, right: 72, bottom: 248 };
const PAGE = { left: 0, top: 0, right: 384, bottom: 384 };
/** Taps a row whose page opens with a flight: its key. */
const tapRow = (): string => {
  const parts = { cover: { draw: { image: "file:///a" }, from: { at: PLACE } } };
  const key = startPageFlight("artist:1", { ms: 600, parts }, "cover")!;
  router.push(`/library/artist/1${withFlight("", "artist:1")}` as never);
  assert.equal(pushes.length, 1, "its own page opens");
  return key;
};
const opens = (href: unknown): boolean => {
  const before = pushes.length;
  router.push(href as never);
  return pushes.length > before;
};
const STATS = "/library/stats";
const settle = async (ms: number) => {
  await Promise.resolve();
  mock.timers.tick(ms);
  await Promise.resolve();
};

beforeEach(() => {
  mock.timers.enable({ apis: ["setTimeout"] });
  pushes.length = 0;
  lines.length = 0;
});
afterEach(() => {
  for (const key of flights.get().keys()) endFlight(key);
  mock.timers.reset();
});

test("a tap ignored writes one line with the reason and the kind of page, and one that opens writes none", () => {
  const key = tapRow();
  assert.deepEqual(lines, [], "the tap that opened");
  const why = "a page is still opening";
  for (const [href, on] of [
    ["/library/album/4217?flight=page%3A9", "a link to album"],
    ["/library/stats/genre/Cumbia%20Rebajada", "a link to genre"],
    ["/library/yt-artist/UCsecret?name=Somebody", "a link to yt-artist"],
    [{ pathname: "/library/stats/song", params: { song: "Secret" } }, "a link to stats"],
    ["/Somebody", "a link to another page"],
  ] as const) {
    lines.length = 0;
    assert.equal(opens(href), false);
    assert.deepEqual(lines, [`Tap ignored on ${on}: ${why}`]);
  }
  endFlight(key);
  lines.length = 0;
  assert.equal(opens(STATS), true);
  assert.deepEqual(lines, []);
});

test("until the page tapped is seen, no other opens over it, by any link", () => {
  const key = tapRow();
  for (const href of [
    "/recap/2026-12",
    STATS,
    { pathname: "/library/stats/song", params: { song: "{}" } },
  ])
    assert.equal(opens(href), false, JSON.stringify(href));
  landFlight(key, "cover", { at: PAGE });
  assert.equal(opens(STATS), false, "mounted, its picture isn't drawn yet");
  flightDrawn(key, "cover");
  assert.equal(opens(STATS), true, "on its way");
});

for (const [why, after] of [
  ["never mounts", () => settle(1500)],
  [
    "mounts, but its picture never draws",
    async (key: string) => {
      landFlight(key, "cover", { at: PAGE });
      await settle(0);
      // One timer has the next wait for what a busy thread still owes it.
      for (let i = 0; i < 4; i++) await settle(500);
    },
  ],
  [
    "closes before its flight has left",
    async (key: string) => {
      landFlight(key, "cover", { at: PAGE });
      leaveFlight(key);
      await settle(0);
    },
  ],
  [
    "closes before the flight found it",
    async (key: string) => {
      leaveFlight(key);
      await settle(0);
    },
  ],
] as const)
  test(`the next tap opens again when the page ${why}`, async () => {
    const key = tapRow();
    assert.equal(opens(STATS), false);
    await after(key);
    assert.equal(opens(STATS), true);
  });
