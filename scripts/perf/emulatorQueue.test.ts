import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it, type TestContext } from "node:test";
import { queue } from "./emulatorQueue.ts";

function fixture(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), "wave-turn-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return (owner: string, command: string, now = 1, serial?: string) =>
    queue(command, owner, join(dir, "queue.db"), now, serial);
}

it("hands off in arrival order and keeps ownership through shutdown", (t) => {
  const run = fixture(t);
  assert.match(run("a", "take"), /^ready/);
  assert.equal(run("b", "take"), "waiting");
  assert.equal(run("c", "scratch"), "waiting");
  assert.throws(() => run("b", "release"));
  assert.equal(run("a", "finish"), "handoff");
  assert.equal(run("b", "take"), "waiting");
  run("a", "release");
  assert.equal(run("c", "scratch"), "waiting");
  assert.match(run("b", "take"), /^ready/);
  assert.equal(run("b", "finish"), "shutdown");
  run("b", "release");
  assert.match(run("c", "scratch"), /^ready/);
  assert.equal(run("c", "finish"), "shutdown");
});

it("drops abandoned waiters and expired holders without letting stale owners release", (t) => {
  const run = fixture(t);
  run("a", "take");
  run("b", "take");
  assert.equal(run("a", "finish", 31000), "shutdown");
  assert.match(run("c", "take", 1900000), /^ready/);
  assert.throws(() => run("a", "release", 1900001));
});

it("allows destructive jobs only on the scratch process registered by this owner", (t) => {
  const run = fixture(t);
  run("a", "take");
  assert.throws(() => run("a", "boot", 1, "emu/1"));
  assert.throws(() => run("a", "scratch"));
  run("a", "release");
  run("b", "scratch");
  run("b", "boot", 1, "emu/2");
  assert.throws(() => run("b", "check", 1, "emu/1"));
  assert.equal(run("b", "check", 1, "emu/2"), "emu/2");
});
