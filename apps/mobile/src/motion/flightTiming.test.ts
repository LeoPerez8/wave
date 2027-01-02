import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";

import { flightStubs, phone } from "../perf/flightPhoneStub.ts";
import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";

// What the app log says of a page a flight opened and of its Back (#3449).

const lines: string[] = [];
Object.assign(globalThis, { __flightLines: lines });
const at = (path: string) => import.meta.resolve(path);
const [
  { endFlight, flightDrawn, flights, giveUpFlight, landFlight, onceCovered, returnFlight },
  { startPageFlight },
] = await loadWithStubs<[typeof import("./flight.ts"), typeof import("./pageFlight.ts")]>(
  [at("./flight.ts"), at("./pageFlight.ts")],
  {
    ...flightStubs,
    "expo-router": stubModule("export const useLocalSearchParams = () => ({});"),
    "@/log/appLog": stubModule(
      "export const appLog = (level, tag, line) => void globalThis.__flightLines.push(`${level} ${tag} ${line}`);",
    ),
  },
);

/** The clock JS, the UI thread and native events share. */
let clock = 1000;
const wait = (ms: number) => void (clock += ms);
const pass = (ms: number) => {
  wait(ms);
  for (const tick of Array.from(phone.running.values())) tick(ms);
};
const ROW = { left: 24, top: 200, right: 72, bottom: 248 };
const HERO = { left: 0, top: 0, right: 384, bottom: 384 };
const image = (name: string) => ({
  draw: { image: `file:///${name}` },
  from: { at: () => ROW },
});
const cover = { ...image("a"), window: [0, 0.5] as const, dissolves: true };
const open = (subject: string, parts: object = { cover }) =>
  startPageFlight(subject, { ms: 600, parts: parts as never }, "cover")!;
const land = async (key: string, name = "cover") => {
  landFlight(key, name, { at: HERO });
  await Promise.resolve();
};
/** JS hears [ms] late that native code loaded the image of [name]. */
const loaded = (key: string, name: string, ms: number) => {
  Object.assign(globalThis, {
    event: { type: "load", nativeEvent: { timeStamp: clock - ms } },
  });
  flightDrawn(key, name);
  Object.assign(globalThis, { event: undefined });
};
/** An artist's page, opened and at rest. */
const opened = async (subject = "artist:12") => {
  const key = open(subject);
  await land(key);
  flightDrawn(key, "cover");
  pass(600);
  lines.length = 0;
  return key;
};

beforeEach(() => {
  mock.timers.enable({ apis: ["setTimeout"] });
  mock.method(performance, "now", () => clock);
  phone.scale = 1;
  phone.running.clear();
  lines.length = 0;
});
afterEach(() => {
  for (const key of flights.get().keys()) endFlight(key);
  mock.timers.reset();
  mock.restoreAll();
});

test("a page's flight says when it landed, its last image loaded and was heard, and it left", async () => {
  const key = open("artist:12", { cover, badge: image("b") });
  wait(20);
  loaded(key, "badge", 5);
  wait(100);
  await land(key);
  await land(key, "badge");
  wait(50);
  loaded(key, "cover", 30);
  assert.equal(flights.get().get(key)?.stage, "flying");
  assert.deepEqual(lines, [], "nothing is written while it flies");
  pass(600);
  assert.deepEqual(lines, [
    "info WaveTiming Flight to artist page: left all drawn 170 ms after the tap, landed 120 ms, last image loaded 140 ms, heard 170 ms, moving 170 ms",
  ]);
});

test("one that leaves without an image in time left late, and counts only those it took", async () => {
  const key = open("playlist:5", { cover, badge: image("b") });
  wait(80);
  await land(key);
  await land(key, "badge");
  flightDrawn(key, "cover");
  wait(100);
  mock.timers.tick(100);
  mock.timers.tick(1);
  pass(600);
  assert.deepEqual(lines, [
    "info WaveTiming Flight to playlist page: left late 180 ms after the tap, landed 80 ms, heard 80 ms, moving 180 ms",
  ]);
});

test("one that can't leave gave up, landed or not", async () => {
  const landed = open("recap:2026");
  wait(90);
  await land(landed);
  wait(100);
  giveUpFlight(landed);
  const never = open("Some Name");
  wait(1500);
  mock.timers.tick(1500);
  assert.deepEqual(lines, [
    "info WaveTiming Flight to recap page: gave up 190 ms after the tap, landed 90 ms",
    "info WaveTiming Flight to other page: gave up 1500 ms after the tap",
  ]);
  assert.equal(flights.get().has(never), false);
});

test("a page left before its flight could say how says nothing, nor does a flight that opens none", () => {
  endFlight(open("artist:12"));
  assert.deepEqual(lines, []);
});

test("Back shows the covering's end, the page let go of, and the copies moving on", async () => {
  const key = await opened();
  const released: boolean[] = [];
  returnFlight(key);
  onceCovered(key, (covers) => {
    released.push(covers);
    // JS is busy before the UI thread hears back.
    wait(7);
  });
  wait(10);
  flightDrawn(key, "cover");
  await Promise.resolve();
  for (let spent = 0; spent < 2000 && released.length === 0; spent += 10) pass(10);
  assert.deepEqual(released, [true]);
  assert.deepEqual(lines, [], "nothing is written while it flies");
  pass(600);
  assert.equal(lines.length, 1);
  const [, covered, let_go, moving] =
    /^info WaveTiming Flight home from artist page: covered (\d+) ms after it left, released (\d+) ms, moving (\d+) ms$/
      .exec(lines[0]!)!
      .map(Number);
  assert.equal(let_go, covered);
  assert.equal(moving, covered! + 7);
});

test("Back with nothing left to cover says so", async () => {
  const key = open("playingAlbum", { cover: image("a") });
  await land(key);
  flightDrawn(key, "cover");
  pass(600);
  lines.length = 0;
  returnFlight(key);
  onceCovered(key, () => {});
  wait(12);
  flightDrawn(key, "cover");
  await Promise.resolve();
  pass(600);
  assert.deepEqual(lines, [
    "info WaveTiming Flight home from album page: already covered 12 ms after it left, released 12 ms",
  ]);
});

test("a Back whose page closed without its flight says nothing", async () => {
  const key = await opened();
  returnFlight(key);
  onceCovered(key, () => {});
  endFlight(key);
  assert.deepEqual(lines, []);
});
