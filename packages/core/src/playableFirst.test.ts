import assert from "node:assert/strict";
import { test } from "node:test";

import { playableFirst, raisesPlayable, raiseWait, smartPlayContext } from "./index.ts";

const chart = smartPlayContext("global-top");
const own = { kind: "playlist", id: "12" } as const;
const mix = { kind: "discoverMix", id: "new" } as const;

test("only a list Wave builds is raised", () => {
  assert.equal(raisesPlayable(chart), true);
  assert.equal(raisesPlayable(mix), true);
  for (const kind of ["playlist", "album", "favorites", "artist"] as const)
    assert.equal(raisesPlayable({ kind, id: "12" }), false, kind);
});

test("a list waits out a short drop, and a short return", () => {
  const dropped = raiseWait({ context: chart, raised: false, offline: true, held: false });
  const back = raiseWait({ context: chart, raised: true, offline: false, held: false });
  assert.ok(dropped !== null && dropped >= 3000);
  assert.equal(back, dropped);
});

test("a list already as the connection asks stays", () => {
  assert.equal(raiseWait({ context: chart, raised: false, offline: false, held: false }), null);
  assert.equal(raiseWait({ context: chart, raised: true, offline: true, held: false }), null);
});

test("a held list and one the owner ordered never move", () => {
  assert.equal(raiseWait({ context: chart, raised: false, offline: true, held: true }), null);
  assert.equal(raiseWait({ context: own, raised: false, offline: true, held: false }), null);
});

const chartRows = [1, 2, 3, 4, 5, 6].map((place) => ({ place, here: place === 2 || place === 5 }));
const here = (row: { here: boolean }) => row.here;

test("what plays gathers at the top, each part in the list's order and with its own place", () => {
  const { rows, playing } = playableFirst(chartRows, here);
  assert.deepEqual(
    rows.map(({ place }) => place),
    [2, 5, 1, 3, 4, 6],
  );
  assert.equal(playing, 2);
});

test("a list with nothing to gather is the same list", () => {
  const all = chartRows.filter(here);
  const none = chartRows.filter((row) => !row.here);
  const gathered = [...all, ...none];
  for (const rows of [all, none, gathered, []]) assert.equal(playableFirst(rows, here).rows, rows);
});
