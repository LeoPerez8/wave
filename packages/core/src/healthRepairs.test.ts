import assert from "node:assert/strict";
import { test } from "node:test";

import { catalogueOf, createHealthRepairs, healthRepairLabel } from "./index.ts";

const { libraryHealth: libraryHealthEn } = catalogueOf("en");

const setup = () => {
  const clock = { now: 1000 };
  return { clock, repairs: createHealthRepairs(() => clock.now) };
};
type Repairs = ReturnType<typeof createHealthRepairs>;
const label = (
  repairs: Repairs,
  problem: "lyrics" | "cover" | "place",
  now: number,
  first = false,
) => healthRepairLabel(repairs.now()[problem], { now, first, running: true }, libraryHealthEn);

test("each problem counts its own songs as the run looks them up, with the time", () => {
  const { clock, repairs } = setup();
  repairs.send({ lyrics: ["a", "b", "c"], cover: ["c", "d"] });
  assert.deepEqual(label(repairs, "lyrics", 1000, true), {
    kind: "fixing",
    text: "Fixing · 0 of 3 · 0:00",
    fraction: 0,
  });
  assert.deepEqual(label(repairs, "cover", 1000), { kind: "queued", text: "Queued", fraction: 0 });
  repairs.looked("a", []);
  repairs.looked("c", []);
  repairs.looked("unknown", []);
  clock.now = 20_000;
  assert.deepEqual(label(repairs, "lyrics", 20_000), {
    kind: "fixing",
    text: "Fixing · 2 of 3 · 0:19",
    fraction: 2 / 3,
  });
  assert.equal(label(repairs, "cover", 20_000)?.text, "Fixing · 1 of 2 · 0:19");
});

test("a song looked up twice counts once, and songs sent meanwhile join the count", () => {
  const { repairs } = setup();
  repairs.send({ lyrics: ["a", "b"] });
  repairs.looked("a", []);
  repairs.looked("a", []);
  repairs.send({ lyrics: ["b", "c"] });
  assert.equal(label(repairs, "lyrics", 1000)?.text, "Fixing · 1 of 3 · 0:00");
});

test("with nothing left it is done, in the time it took", () => {
  const { clock, repairs } = setup();
  repairs.send({ lyrics: ["a", "b"] });
  for (const song of ["a", "b"]) repairs.looked(song, []);
  clock.now = 31_000;
  repairs.end("done");
  clock.now = 90_000;
  assert.equal(label(repairs, "lyrics", 90_000)?.text, "Fixing · 2 of 2 · 0:30");
  repairs.settle({ lyrics: [] });
  assert.deepEqual(label(repairs, "lyrics", 90_000), {
    kind: "done",
    text: "2 done · 0:30",
    fraction: 1,
  });
});

test("songs nothing was found for are no failure", () => {
  const { repairs } = setup();
  repairs.send({ lyrics: ["a", "b", "c"] });
  for (const song of ["a", "b", "c"]) repairs.looked(song, []);
  repairs.end("done");
  repairs.settle({ lyrics: ["b"] });
  assert.deepEqual(label(repairs, "lyrics", 1000), {
    kind: "left",
    text: "2 of 3 · 1 not found",
    fraction: 1,
  });
});

test("a song that couldn't be fixed is a failure, unless it no longer lacks anything", () => {
  const { repairs } = setup();
  repairs.send({ lyrics: ["a", "b"], cover: ["a"] });
  repairs.looked("a", ["lyrics", "cover"]);
  repairs.looked("b", []);
  repairs.end("done");
  repairs.settle({ lyrics: ["a", "b"], cover: [] });
  assert.equal(label(repairs, "lyrics", 1000)?.kind, "failed");
  assert.equal(label(repairs, "lyrics", 1000)?.text, "0 of 2 · 1 failed");
  assert.equal(label(repairs, "cover", 1000)?.kind, "done");
});

test("a run that stopped by itself fails the rows it didn't finish", () => {
  for (const end of ["failed", { unreachable: ["Deezer"] }] as const) {
    const { repairs } = setup();
    repairs.send({ lyrics: ["a"], cover: ["a", "b"] });
    repairs.looked("a", []);
    repairs.end(end);
    repairs.settle({ lyrics: ["a"], cover: ["b"] });
    assert.equal(label(repairs, "lyrics", 1000)?.kind, "left");
    assert.deepEqual(label(repairs, "cover", 1000), {
      kind: "failed",
      text: "Stopped at 1 of 2",
      fraction: 0.5,
    });
  }
});

test("a cancelled run leaves no label, and neither does one that never started", () => {
  const { repairs } = setup();
  repairs.send({ lyrics: ["a"] });
  const idle = { now: 1000, first: true, running: false };
  assert.equal(healthRepairLabel(repairs.now().lyrics, idle, libraryHealthEn), null);
  repairs.end("cancelled");
  assert.deepEqual(repairs.now(), {});
  assert.equal(label(repairs, "lyrics", 1000), null);
});

test("a problem the stopped run never got to has no label, and a row read aloud has no clock", () => {
  const { repairs } = setup();
  repairs.send({ lyrics: ["a"], cover: ["b"] });
  const read = { now: null, first: true, running: true };
  assert.equal(
    healthRepairLabel(repairs.now().lyrics, read, libraryHealthEn)?.text,
    "Fixing · 0 of 1",
  );
  repairs.looked("a", ["lyrics", "cover"]);
  repairs.end({ unreachable: [] });
  repairs.settle({ lyrics: ["a"], cover: ["b"] });
  assert.equal(label(repairs, "cover", 1000), null);
  assert.equal(label(repairs, "lyrics", 1000)?.kind, "failed");
});

test("a song fails only for what its services didn't answer", () => {
  const { repairs } = setup();
  repairs.send({ lyrics: ["a", "b"], place: ["a", "b"] });
  for (const song of ["a", "b"]) repairs.looked(song, ["lyrics"]);
  repairs.end("done");
  repairs.settle({ lyrics: ["a", "b"], place: ["a"] });
  assert.equal(label(repairs, "lyrics", 1000)?.text, "0 of 2 · 2 failed");
  assert.equal(label(repairs, "place", 1000)?.text, "1 of 2 · 1 not found");
});

test("an ended label follows the counts, and goes once other songs lack the same", () => {
  const { repairs } = setup();
  repairs.send({ lyrics: ["a", "b", "c", "d"], cover: ["a"] });
  for (const song of ["a", "b", "c"]) repairs.looked(song, song === "a" ? ["lyrics"] : []);
  repairs.looked("d", []);
  repairs.recount({ lyrics: ["a"] });
  assert.equal(repairs.now().lyrics?.left, null, "a repair going on isn't counted yet");
  repairs.end("done");
  repairs.settle({ lyrics: ["a", "b", "c"], cover: [] });
  assert.equal(label(repairs, "lyrics", 1000)?.text, "1 of 4 · 1 failed");
  // Two left as they are, the failed one among them: nothing was written in them.
  repairs.recount({ lyrics: ["c"], cover: [] }, { lyrics: ["a", "b"] });
  assert.equal(label(repairs, "lyrics", 1000)?.text, "1 of 2 · 1 not found");
  // Undone, they are in it again.
  repairs.recount({ lyrics: ["a", "b", "c"], cover: [] }, {});
  assert.equal(label(repairs, "lyrics", 1000)?.text, "1 of 4 · 1 failed");
  repairs.recount({ lyrics: ["c"], cover: [] });
  repairs.recount({ lyrics: ["c"], cover: ["new"] });
  assert.deepEqual(Object.keys(repairs.now()), ["lyrics"]);
});

test("songs left as they are are never done, and a repair of only those has no label", () => {
  const { repairs } = setup();
  repairs.send({ lyrics: ["a", "b"], cover: ["a", "b", "c"] });
  repairs.looked("a", []);
  repairs.looked("b", []);
  repairs.end("failed");
  // An instrumental the run found is left as is before the count.
  repairs.settle({ lyrics: ["b"], cover: ["b", "c"] }, { lyrics: ["a"], cover: ["a"] });
  assert.equal(label(repairs, "lyrics", 1000)?.text, "0 of 1 · 1 not found");
  assert.equal(label(repairs, "cover", 1000)?.text, "Stopped at 1 of 2");
  repairs.recount({ lyrics: [], cover: ["c"] }, { lyrics: ["a", "b"], cover: ["a", "b"] });
  assert.equal(repairs.now().lyrics, undefined);
});

test("a genre to replace waits, though its song was looked up without it", () => {
  const { repairs } = setup();
  repairs.send({ lyrics: ["a", "b"] });
  repairs.looked("a", []);
  repairs.send({ genre: ["a", "b"] }, ["a", "b"]);
  assert.equal(repairs.now().genre?.done, 0);
  // The one the run was on goes again for its genre alone.
  repairs.looked("b", ["lyrics"], ["cover", "lyrics", "place"]);
  assert.equal(repairs.now().lyrics?.done, 2);
  assert.equal(repairs.now().genre?.done, 0);
  repairs.looked("a", [], ["genre"]);
  repairs.looked("b", ["cover", "genre", "lyrics", "place"], ["genre"]);
  assert.equal(repairs.now().genre?.done, 2);
  assert.deepEqual(repairs.end("done"), { lyrics: ["b"], genre: ["b"] });
});

test("a row sent during the run counts the songs it already looked up, for whatever row", () => {
  const { repairs } = setup();
  repairs.looked("menu", ["cover"]);
  repairs.send({ lyrics: ["a", "b"] });
  repairs.looked("a", ["cover"]);
  repairs.send({ cover: ["menu", "a", "c"] });
  assert.equal(label(repairs, "cover", 1000)?.text, "Fixing · 2 of 3 · 0:00");
  for (const song of ["b", "c"]) repairs.looked(song, []);
  repairs.end("done");
  repairs.settle({ lyrics: [], cover: ["a", "c"] });
  assert.equal(repairs.now().cover?.failed, 1);
  // Another run looks everything up again.
  repairs.send({ cover: ["a"] });
  assert.equal(repairs.now().cover?.done, 0);
});

test("another try starts over, and leaving the page forgets what is done", () => {
  const { clock, repairs } = setup();
  repairs.send({ lyrics: ["a", "b"], cover: ["a"] });
  for (const song of ["a", "b"]) repairs.looked(song, []);
  repairs.end("done");
  repairs.settle({ lyrics: ["b"], cover: [] });
  repairs.forgetDone();
  assert.deepEqual(Object.keys(repairs.now()), ["lyrics"]);
  clock.now = 5000;
  repairs.send({ lyrics: ["b"] });
  assert.equal(label(repairs, "lyrics", 7000, true)?.text, "Fixing · 0 of 1 · 0:02");
});

test("the labels in Portuguese", () => {
  const say = catalogueOf("pt-BR").libraryHealth.repair;
  assert.equal(say.fixing(12, 1350, "0:19"), "Corrigindo · 12 de 1.350 · 0:19");
  assert.equal(say.done(1, "0:02"), "1 pronta · 0:02");
  assert.equal(say.done(135, "0:30"), "135 prontas · 0:30");
  assert.equal(say.notFound(79, 86, 7), "79 de 86 · 7 não encontradas");
  assert.equal(say.failed(79, 86, 1), "79 de 86 · 1 falhou");
});
