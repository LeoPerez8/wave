import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

import { homePullable, offerHomeRefresh, pullHome, subscribeHomePullable } from "./homePull.ts";

let withdraws: (() => void)[] = [];
const offer = (...args: Parameters<typeof offerHomeRefresh>) => {
  const withdraw = offerHomeRefresh(...args);
  withdraws.push(withdraw);
  return withdraw;
};

beforeEach(() => {
  for (const withdraw of withdraws) withdraw();
  withdraws = [];
});

test("Home can't be pulled while no row offers a refresh", () => {
  assert.equal(homePullable(), false);
  pullHome();
});

test("a pull refreshes every row Home shows, once each", () => {
  const runs: string[] = [];
  offer("magic-queue", { run: () => runs.push("magic-queue"), busy: false });
  offer("artist-mixes", { run: () => runs.push("artist-mixes"), busy: false });
  assert.equal(homePullable(), true);
  pullHome();
  assert.deepEqual(runs.toSorted(), ["artist-mixes", "magic-queue"]);
});

test("a row already refreshing finishes its run; the pull starts only the others", () => {
  const runs: string[] = [];
  offer("magic-queue", { run: () => runs.push("magic-queue"), busy: true });
  offer("artist-mixes", { run: () => runs.push("artist-mixes"), busy: false });
  pullHome();
  assert.deepEqual(runs, ["artist-mixes"]);
});

test("a row drawn from another row's picks leaves the redraw to that row's refresh", () => {
  const runs: string[] = [];
  offer("magic-queue", {
    run: () => runs.push("magic-queue"),
    busy: false,
    follows: "artist-mixes",
  });
  offer("artist-mixes", { run: () => runs.push("artist-mixes"), busy: false });
  pullHome();
  assert.deepEqual(runs, ["artist-mixes"]);
});

test("a row drawn from another row's picks waits for that row's build, or refreshes alone", () => {
  const runs: string[] = [];
  offer("magic-queue", {
    run: () => runs.push("magic-queue"),
    busy: false,
    follows: "artist-mixes",
  });
  const mixes = offer("artist-mixes", { run: () => runs.push("artist-mixes"), busy: true });
  // The build running redraws it once it saves.
  pullHome();
  assert.deepEqual(runs, []);
  // Artist mixes hidden from Home: the row draws again by itself.
  mixes();
  pullHome();
  assert.deepEqual(runs, ["magic-queue"]);
});

test("a row offers what it last drew: its latest refresh and whether it's busy", () => {
  const runs: string[] = [];
  offer("artist-mixes", { run: () => runs.push("first"), busy: false });
  offer("artist-mixes", { run: () => runs.push("second"), busy: false });
  pullHome();
  assert.deepEqual(runs, ["second"]);
});

test("a row that leaves Home, or stops offering, is no longer refreshed", () => {
  const runs: string[] = [];
  const withdraw = offer("artist-mixes", { run: () => runs.push("artist-mixes"), busy: false });
  withdraw();
  assert.equal(homePullable(), false);
  pullHome();
  assert.deepEqual(runs, []);
});

test("an old offer withdrawn after a newer one leaves the newer in place", () => {
  const runs: string[] = [];
  const old = offer("magic-queue", { run: () => runs.push("old"), busy: false });
  offer("magic-queue", { run: () => runs.push("new"), busy: false });
  old();
  pullHome();
  assert.deepEqual(runs, ["new"]);
});

test("listeners hear only when Home turns pullable or stops being", () => {
  let heard = 0;
  const stop = subscribeHomePullable(() => heard++);
  const withdraw = offer("magic-queue", { run: () => {}, busy: false });
  const other = offer("artist-mixes", { run: () => {}, busy: true });
  assert.equal(heard, 1);
  other();
  withdraw();
  assert.equal(heard, 2);
  stop();
});

test("a pull says what it did with each row", () => {
  offer("magic-queue", { run: () => {}, busy: false, follows: "artist-mixes" });
  offer("artist-mixes", { run: () => {}, busy: false });
  offer("genre-mixes", { run: () => {}, busy: true });
  assert.deepEqual(pullHome(), [
    { id: "magic-queue", outcome: "follows", copies: 1 },
    { id: "artist-mixes", outcome: "ran", copies: 1 },
    { id: "genre-mixes", outcome: "busy", copies: 1 },
  ]);
});

test("a row whose refresh throws is reported, and the rows after it still refresh", () => {
  const runs: string[] = [];
  offer("magic-queue", {
    run: () => {
      throw new Error("boom");
    },
    busy: false,
  });
  offer("artist-mixes", { run: () => runs.push("artist-mixes"), busy: false });
  assert.deepEqual(pullHome(), [
    { id: "magic-queue", outcome: "failed", copies: 1, error: "Error: boom" },
    { id: "artist-mixes", outcome: "ran", copies: 1 },
  ]);
  assert.deepEqual(runs, ["artist-mixes"]);
});

test("a pull counts the drawn copies of a row offering under one id", () => {
  const first = offer("magic-queue", { run: () => {}, busy: false });
  offer("magic-queue", { run: () => {}, busy: false });
  assert.deepEqual(pullHome(), [{ id: "magic-queue", outcome: "ran", copies: 2 }]);
  first();
  first();
  assert.deepEqual(pullHome(), [{ id: "magic-queue", outcome: "ran", copies: 1 }]);
});
