/// <reference types="node" />
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";

import { READ_CONNECTION_SETTINGS } from "./offThreadReads.ts";
import { PASSIVE_CHECKPOINT, walCheckpoints } from "./walCheckpoints.ts";

const harness = () => {
  const timers: { ms: number; run: () => void }[] = [];
  const runs: { finish: () => void; fail: (cause: unknown) => void }[] = [];
  const failures: unknown[] = [];
  const checkpoints = walCheckpoints({
    checkpoint: () => new Promise((finish, fail) => runs.push({ finish, fail })),
    schedule: (ms, run) => timers.push({ ms, run }),
    failed: (cause) => failures.push(cause),
    delayMs: 1000,
  });
  const fire = () => timers.shift()!.run();
  const settle = () => new Promise((resolve) => setImmediate(resolve));
  return { checkpoints, timers, runs, failures, fire, settle };
};

test("a run of writes shares one checkpoint, after the delay", () => {
  const { checkpoints, timers, runs, fire } = harness();
  for (let write = 0; write < 50; write++) checkpoints.wrote();
  assert.deepEqual(
    timers.map((timer) => timer.ms),
    [1000],
  );
  assert.equal(runs.length, 0, "nothing runs on the write itself");
  fire();
  assert.equal(runs.length, 1);
});

test("writes during a checkpoint get one more after it, and none without them", async () => {
  const { checkpoints, timers, runs, fire, settle } = harness();
  checkpoints.wrote();
  fire();
  checkpoints.wrote();
  checkpoints.wrote();
  assert.equal(timers.length, 0, "the next one waits for the running one");
  runs[0]!.finish();
  await settle();
  assert.equal(timers.length, 1);
  fire();
  assert.equal(runs.length, 2);
  runs[1]!.finish();
  await settle();
  assert.equal(timers.length, 0, "no write since: no checkpoint");
});

test("a failed checkpoint is reported, and the next write asks again", async () => {
  const { checkpoints, timers, runs, failures, fire, settle } = harness();
  checkpoints.wrote();
  fire();
  runs[0]!.fail(new Error("busy"));
  await settle();
  assert.equal(failures.length, 1);
  checkpoints.wrote();
  assert.equal(timers.length, 1);
});

test("a read connection's passive checkpoint copies the writer's WAL into the database", () => {
  const dir = mkdtempSync(join(tmpdir(), "wal-checkpoints-"));
  const writer = new DatabaseSync(join(dir, "wave.db"));
  const reader = new DatabaseSync(join(dir, "wave.db"));
  try {
    writer.exec("PRAGMA journal_mode = WAL; PRAGMA wal_autocheckpoint = 0");
    writer.exec("CREATE TABLE lyrics (id integer PRIMARY KEY, text text NOT NULL)");
    const insert = writer.prepare("INSERT INTO lyrics (text) VALUES (?)");
    for (let row = 0; row < 200; row++) insert.run("la ".repeat(1000));
    reader.exec(READ_CONNECTION_SETTINGS);
    const done = reader.prepare(PASSIVE_CHECKPOINT).get() as Record<string, number>;
    assert.equal(done.busy, 0);
    assert.ok(done.log! > 100, "the writer's pages were in the WAL");
    assert.equal(done.checkpointed, done.log, "all of them are in the database now");
    assert.ok(statSync(join(dir, "wave.db")).size > 200 * 3000);
    const count = writer.prepare("SELECT count(*) AS n FROM lyrics").get() as { n: number };
    assert.equal(count.n, 200);
  } finally {
    reader.close();
    writer.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
