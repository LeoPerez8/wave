import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, stat, utimes, writeFile } from "node:fs/promises";
import test from "node:test";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync, spawnSync } from "node:child_process";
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

test("restarting an attempted event does not replace its first observed timestamp", async () => {
  const dir = await mkdtemp(join(tmpdir(), "wave-delivery-restart-"));
  const path = join(dir, "events.jsonl");
  const started = { ...event(), kind: "started" as const, identity: "candidate:job", attempt: 4 };
  try {
    assert.equal(await recordDeliveryEvent(path, started), true);
    assert.equal(
      await recordDeliveryEvent(path, { ...started, at: "2026-12-15T10:05:00Z" }),
      false,
    );
    assert.equal((await readFile(path, "utf8")).trim().split("\n").length, 1);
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

test("delivery event CLI binds a later shell to intake and ignores unauthorized branches", async () => {
  const dir = await mkdtemp(join(tmpdir(), "wave-delivery-binding-"));
  const path = join(dir, "events.jsonl");
  const script = fileURLToPath(new URL("./delivery-event.ts", import.meta.url));
  try {
    const unauthorized = spawnSync(process.execPath, [script, "started", "branch"], {
      windowsHide: true,
      env: { ...process.env, WAVE_DELIVERY_STORE: path },
    });
    assert.equal(unauthorized.status, 0);
    await assert.rejects(readFile(path, "utf8"), { code: "ENOENT" });
    await writeFile(join(dir, "active-scope.json"), JSON.stringify({ scope: "approved-scope" }));
    await writeFile(
      join(dir, "intakes.jsonl"),
      JSON.stringify({ scope: "approved-scope", requiredTickets: ["#2291"] }),
    );
    execFileSync(process.execPath, [script, "started", "implementation", "approved-scope"], {
      windowsHide: true,
      env: { ...process.env, WAVE_DELIVERY_STORE: path, WAVE_DELIVERY_TICKET: "2291" },
    });
    const recorded = JSON.parse((await readFile(path, "utf8")).trim());
    assert.equal(recorded.scope, "approved-scope");
    const unauthorizedTicket = spawnSync(
      process.execPath,
      [script, "started", "branch", "approved-scope"],
      {
        windowsHide: true,
        env: { ...process.env, WAVE_DELIVERY_STORE: path, WAVE_DELIVERY_TICKET: "9999" },
      },
    );
    assert.equal(unauthorizedTicket.status, 0);
    assert.equal((await readFile(path, "utf8")).trim().split("\n").length, 1);
    const mismatch = spawnSync(process.execPath, [script, "started", "branch", "other-scope"], {
      windowsHide: true,
      env: { ...process.env, WAVE_DELIVERY_STORE: path },
    });
    assert.notEqual(mismatch.status, 0);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
