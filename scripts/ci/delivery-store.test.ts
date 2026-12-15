import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, stat, utimes, writeFile } from "node:fs/promises";
import test from "node:test";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { recordDeliveryEvent, deliveryStorePath } from "./delivery-store.ts";

const event = (at = "2026-12-15T10:00:00Z") => ({
  scope: "#2291",
  kind: "authorization" as const,
  at,
  source: "ticket intake",
});

test("delivery journal is durable, private on POSIX, and idempotent across retries", async () => {
  const dir = await mkdtemp(join(tmpdir(), "wave-delivery-"));
  const path = join(dir, "state", "events.jsonl");
  try {
    assert.equal(await recordDeliveryEvent(path, event()), true);
    assert.equal(await recordDeliveryEvent(path, event()), false);
    assert.equal((await readFile(path, "utf8")).trim().split("\n").length, 1);
    if (process.platform !== "win32") assert.equal((await stat(path)).mode & 0o777, 0o600);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("delivery journal serializes concurrent writers and keeps distinct timestamps", async () => {
  const dir = await mkdtemp(join(tmpdir(), "wave-delivery-"));
  const path = join(dir, "events.jsonl");
  try {
    const results = await Promise.all(
      Array.from({ length: 8 }, () => recordDeliveryEvent(path, event())),
    );
    assert.equal(results.filter(Boolean).length, 1);
    await recordDeliveryEvent(path, event("2026-12-15T10:01:00Z"));
    assert.equal((await readFile(path, "utf8")).trim().split("\n").length, 2);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("default journal lives outside the repository and supports an explicit private location", () => {
  assert.equal(
    deliveryStorePath({ WAVE_DELIVERY_STORE: "C:/private/events.jsonl" }),
    "C:/private/events.jsonl",
  );
  assert.match(
    deliveryStorePath({ LOCALAPPDATA: "C:/Users/a/AppData/Local" }),
    /Wave[\\/]delivery-events\.jsonl$/,
  );
});

test("a stale writer lock left by a terminated process is recovered after restart", async () => {
  const dir = await mkdtemp(join(tmpdir(), "wave-delivery-"));
  const path = join(dir, "events.jsonl");
  const lock = `${path}.lock`;
  try {
    await writeFile(lock, "", { mode: 0o600 });
    const old = new Date(Date.now() - 6 * 60_000);
    await utimes(lock, old, old);
    assert.equal(await recordDeliveryEvent(path, event()), true);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
