import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";

import { nextStep, queued, REUSE_MINUTES, type Ticket } from "./measureQueue.ts";

const ticket = (id: string, at: number, key = "k"): Ticket => ({
  id,
  key,
  pid: 1,
  at,
  what: id,
});

describe("nextStep", () => {
  const me = ticket("me", 100, "mine");

  it("runs when nothing is ahead", () => {
    assert.deepEqual(nextStep([me, ticket("later", 200)], me, undefined, 0, false), {
      kind: "run",
    });
  });

  it("waits for the measurements queued before it", () => {
    const step = nextStep([ticket("first", 50), me], me, undefined, 0, false);
    assert.equal(step.kind, "wait");
  });

  it("waits for the same measurement queued before it, to show its result", () => {
    const same = ticket("same", 50, "mine");
    assert.deepEqual(nextStep([same, me], me, undefined, 0, false), {
      kind: "wait same",
      ahead: same,
    });
  });

  it("shows a recent result instead of measuring again, unless --again", () => {
    const done = { key: "mine", at: 0, out: "o", report: "r" };
    assert.equal(nextStep([me], me, done, 60_000, false).kind, "reuse");
    assert.equal(nextStep([me], me, done, 60_000, true).kind, "run");
    assert.equal(nextStep([me], me, done, (REUSE_MINUTES + 1) * 60_000, false).kind, "run");
  });
});

describe("queued", () => {
  it("measures once, then shows that result to the same command", async () => {
    const dir = mkdtempSync(join(tmpdir(), "perf-queue-"));
    let measured = 0;
    const measure = async () => {
      measured += 1;
      return { out: "results", report: "table" };
    };
    const options = { key: "k1", what: "perf.ts ab", again: false, dir, log: () => {} };
    const first = await queued(options, measure);
    const second = await queued(options, measure);
    assert.equal(measured, 1);
    assert.equal(first.reused, false);
    assert.deepEqual([second.reused, second.report], [true, "table"]);
    await queued({ ...options, again: true }, measure);
    assert.equal(measured, 2);
  });

  it("runs one measurement at a time", async () => {
    const dir = mkdtempSync(join(tmpdir(), "perf-queue-"));
    let running = 0;
    let most = 0;
    const measure = async () => {
      running += 1;
      most = Math.max(most, running);
      await new Promise((resolve) => setTimeout(resolve, 50));
      running -= 1;
      return { out: "", report: "" };
    };
    const base = { what: "x", again: false, dir, pollMs: 10, log: () => {} };
    await Promise.all([
      queued({ ...base, key: "a" }, measure),
      new Promise((resolve) => setTimeout(resolve, 5)).then(() =>
        queued({ ...base, key: "b" }, measure),
      ),
    ]);
    assert.equal(most, 1);
  });
});
