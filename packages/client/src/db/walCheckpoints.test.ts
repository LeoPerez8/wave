/// <reference types="node" />
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, test, type TestContext } from "node:test";
import { Worker } from "node:worker_threads";

import {
  DEFAULT_CHECKPOINT_PAGES,
  FELL_BEHIND_PAGES,
  PASSIVE_CHECKPOINT,
  walCheckpoints,
} from "./walCheckpoints.ts";

const settle = () => new Promise((resolve) => setImmediate(resolve));

/** The policy over a connection whose checkpoints the test finishes or fails. */
const harness = (open?: () => Promise<{ execAsync: (sql: string) => Promise<void> }>) => {
  const timers: { ms: number; run: () => void }[] = [];
  const runs: { finish: () => void; fail: (cause: unknown) => void }[] = [];
  const failures: unknown[] = [];
  const thresholds: number[] = [];
  const checkpoints = walCheckpoints({
    open:
      open ??
      (async () => ({
        execAsync: () => new Promise((finish, fail) => runs.push({ finish, fail })),
      })),
    mainThreshold: (pages) => thresholds.push(pages),
    schedule: (ms, run) => timers.push({ ms, run }),
    failed: (cause) => failures.push(cause),
    delayMs: 1000,
  });
  /** A write, and its checkpoint started. */
  const begin = async () => {
    checkpoints.wrote();
    timers.shift()!.run();
    await settle();
  };
  return { checkpoints, timers, runs, failures, thresholds, begin };
};

describe("When checkpoints run off the JS thread (#2467)", () => {
  test("a run of writes shares one, after the delay", async () => {
    const { checkpoints, timers, runs } = harness();
    for (let write = 0; write < 50; write++) checkpoints.wrote();
    assert.deepEqual(
      timers.map((timer) => timer.ms),
      [1000],
    );
    assert.equal(runs.length, 0, "nothing runs on the write itself");
    timers.shift()!.run();
    await settle();
    assert.equal(runs.length, 1);
  });

  test("writes during one get one more after it, and none without them", async () => {
    const { checkpoints, timers, runs, begin } = harness();
    await begin();
    checkpoints.wrote();
    checkpoints.wrote();
    assert.equal(timers.length, 0, "the next one waits for the running one");
    runs[0]!.finish();
    await settle();
    assert.equal(timers.length, 1);
    timers.shift()!.run();
    await settle();
    runs[1]!.finish();
    await settle();
    assert.equal(timers.length, 0, "no write since: no checkpoint");
  });

  test("the main connection keeps SQLite's threshold until one works, and gets it back when one fails", async () => {
    const { runs, thresholds, failures, begin } = harness();
    await begin();
    assert.deepEqual(thresholds, [], "nothing changed while none has worked");
    runs[0]!.finish();
    await settle();
    assert.deepEqual(thresholds, [FELL_BEHIND_PAGES]);
    for (const at of [1, 2]) {
      await begin();
      runs[at]!.fail(new Error("disk I/O error"));
      await settle();
    }
    assert.deepEqual(thresholds, [FELL_BEHIND_PAGES, DEFAULT_CHECKPOINT_PAGES]);
    assert.equal(failures.length, 1, "told once, not after every write");
    await begin();
    runs[3]!.finish();
    await settle();
    assert.equal(thresholds.at(-1), FELL_BEHIND_PAGES, "a later one that works raises it again");
  });

  test("a connection that didn't open is opened again on the next write", async () => {
    let opens = 0;
    const { thresholds, begin } = harness(async () => {
      if (++opens === 1) throw new Error("unable to open database file");
      return { execAsync: async () => {} };
    });
    await begin();
    assert.deepEqual(thresholds, []);
    await begin();
    await begin();
    assert.equal(opens, 2, "and kept once open");
    assert.deepEqual(thresholds, [FELL_BEHIND_PAGES]);
  });
});

describe("What a checkpoint on another connection does to the Library's file", () => {
  /** A WAL database on disk, its connections closed and its folder removed after [t]. */
  const library = (t: TestContext) => {
    const dir = mkdtempSync(join(tmpdir(), "wal-checkpoints-"));
    const file = join(dir, "wave.db");
    const opened: DatabaseSync[] = [];
    const connect = (path = file) => {
      const db = new DatabaseSync(path);
      opened.push(db);
      return db;
    };
    t.after(() => {
      for (const db of opened) if (db.isOpen) db.close();
      rmSync(dir, { recursive: true, force: true });
    });
    const writer = connect();
    writer.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL");
    writer.exec("CREATE TABLE songs (id integer PRIMARY KEY, lyrics text NOT NULL)");
    const insert = writer.prepare("INSERT INTO songs (lyrics) VALUES (?)");
    const write = (rows: number) => {
      for (let row = 0; row < rows; row++) insert.run("la ".repeat(1000));
    };
    return { dir, file, connect, writer, write };
  };
  const count = (db: DatabaseSync) =>
    (db.prepare("SELECT count(*) AS n FROM songs").get() as { n: number }).n;
  const intact = (db: DatabaseSync) =>
    assert.deepEqual({ ...db.prepare("PRAGMA integrity_check").get() }, { integrity_check: "ok" });
  const checkpoint = (db: DatabaseSync) => ({ ...db.prepare(PASSIVE_CHECKPOINT).get() });

  test("during a write transaction it copies what's committed, and the write goes on", (t) => {
    const { connect, writer, write } = library(t);
    write(20);
    writer.exec("BEGIN IMMEDIATE");
    write(20);
    const other = connect();
    const { busy, log, checkpointed } = checkpoint(other);
    assert.equal(busy, 0);
    assert.equal(checkpointed, log);
    assert.equal(count(other), 20, "the open transaction's rows aren't in the file");
    writer.exec("ROLLBACK");
    assert.equal(count(writer), 20);
    write(5);
    assert.equal(count(connect()), 25);
    intact(writer);
  });

  test("an open read keeps its snapshot, and the rest is copied once it ends", (t) => {
    const { connect, write } = library(t);
    write(10);
    const reader = connect();
    reader.exec("BEGIN");
    assert.equal(count(reader), 10);
    write(10);
    const other = connect();
    const held = checkpoint(other);
    assert.ok(Number(held.checkpointed) < Number(held.log), "it stops at the read's snapshot");
    assert.equal(count(reader), 10);
    reader.exec("COMMIT");
    const freed = checkpoint(other);
    assert.equal(freed.checkpointed, freed.log);
  });

  test("the app killed after a checkpoint and more writes loses no committed row", (t) => {
    const { dir, connect, writer, write } = library(t);
    write(20);
    checkpoint(connect());
    write(7);
    // What a killed process leaves: the files as they stand, no connection closed.
    for (const suffix of ["", "-wal"])
      cpSync(join(dir, `wave.db${suffix}`), join(dir, `killed.db${suffix}`));
    const reopened = connect(join(dir, "killed.db"));
    assert.equal(count(reopened), 27);
    intact(reopened);
    assert.equal(count(writer), 27);
  });

  test("its connection closed fails alone: writes go on and the WAL stays bounded", async (t) => {
    const { file, connect, writer, write } = library(t);
    const other = connect();
    const timers: (() => void)[] = [];
    const failures: unknown[] = [];
    const checkpoints = walCheckpoints({
      open: async () => ({ execAsync: async (sql) => other.exec(sql) }),
      mainThreshold: (pages) => writer.exec(`PRAGMA wal_autocheckpoint = ${pages}`),
      schedule: (_ms, run) => timers.push(run),
      failed: (cause) => failures.push(cause),
    });
    const threshold = () =>
      Object.values(writer.prepare("PRAGMA wal_autocheckpoint").get() as object)[0];
    const next = async () => {
      checkpoints.wrote();
      timers.shift()!();
      await settle();
    };
    write(5);
    await next();
    assert.equal(threshold(), FELL_BEHIND_PAGES);
    other.close();
    await next();
    assert.equal(failures.length, 1);
    assert.equal(threshold(), DEFAULT_CHECKPOINT_PAGES);

    write(6000);
    const pages = statSync(`${file}-wal`).size / (4096 + 24);
    assert.ok(pages < DEFAULT_CHECKPOINT_PAGES * 1.1, `the WAL holds ${Math.round(pages)} pages`);
    assert.equal(count(writer), 6005);
    intact(writer);
  });

  test("racing the writer from another thread, no write is refused and the file stays intact", async (t) => {
    const { file, connect, writer, write } = library(t);
    // The main connection checkpoints too, so the two also meet as checkpointers.
    writer.exec("PRAGMA wal_autocheckpoint = 20");
    const stop = new Int32Array(new SharedArrayBuffer(4));
    const worker = new Worker(
      `const { DatabaseSync } = require("node:sqlite");
       const { workerData, parentPort } = require("node:worker_threads");
       const db = new DatabaseSync(workerData.file);
       const checkpoint = db.prepare(workerData.sql);
       checkpoint.get();
       parentPort.postMessage("started");
       let runs = 0;
       while (Atomics.load(workerData.stop, 0) === 0) { checkpoint.get(); runs++; }
       db.close();
       parentPort.postMessage(runs);`,
      { eval: true, workerData: { file, sql: PASSIVE_CHECKPOINT, stop } },
    );
    t.after(() => worker.terminate());
    const message = () =>
      new Promise<unknown>((resolve, reject) => {
        worker.once("message", resolve);
        worker.once("error", reject);
      });
    await message();
    const ended = message();
    try {
      write(2000);
    } finally {
      Atomics.store(stop, 0, 1);
    }
    assert.ok(Number(await ended) > 0, "checkpoints ran during the writes");
    assert.equal(count(writer), 2000);
    intact(writer);
    writer.close();
    const reopened = connect();
    assert.equal(count(reopened), 2000);
    intact(reopened);
  });
});
