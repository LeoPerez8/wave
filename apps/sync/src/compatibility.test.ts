import assert from "node:assert/strict";
import { test } from "node:test";
import { compatibilityPreflight } from "./compatibility.ts";
import { favorite, harness, pull, push } from "./testing.ts";

const revision = "a".repeat(40);
const at = Date.UTC(2026, 10, 17, 21);

test("unavailable live inventory is dated insufficient evidence, never a pass", async () => {
  const report = await compatibilityPreflight({
    environmentAlias: "production-sync",
    source: "live",
    sourceRevision: revision,
    now: () => at,
  });
  assert.equal(report.result, "insufficient-evidence");
  assert.equal(report.liveEvidencePending, true);
  assert.equal(report.environmentAlias, "production-sync");
  assert.equal(report.sourceRevision, revision);
  assert.equal(report.observedAt, "2026-11-17T21:00:00.000Z");
  assert.ok(report.reasons.includes("inventory-unavailable"));
  assert.equal(report.inventory, null);
});

test("inventory counts retained tombstones and valid sessions without exposing or changing client data", async () => {
  const service = await harness();
  const first = await service.signIn();
  const second = await service.signIn();
  await push(service, first, {
    favorites: [favorite("private-library-key", 1), favorite("removed-key", 2, { deleted: true })],
  });
  const before = await pull(service, first);
  const report = await compatibilityPreflight({
    db: service.db,
    environmentAlias: "local-sync",
    source: "fixture",
    sourceRevision: revision,
    now: () => service.now,
  });
  assert.deepEqual(report.inventory?.accounts, { count: 1, limit: 10, headroom: 9 });
  const account = report.inventory?.perAccount[0];
  assert.equal(account?.label, "account-1");
  assert.deepEqual(account?.sessions, { count: 2, limit: 10, headroom: 8 });
  assert.deepEqual(account?.retained.favorites, {
    count: 2, live: 1, tombstones: 1, limit: 100000, headroom: 99998,
  });
  assert.equal(Object.keys(account!.retained).length, 10);
  assert.equal(report.result, "insufficient-evidence");
  assert.equal(report.liveEvidencePending, true);
  const serialized = JSON.stringify(report);
  for (const privateValue of [first, second, "ana@example.com", "google-sub-1", "private-library-key", "removed-key"]) {
    assert.ok(!serialized.includes(privateValue));
  }
  assert.deepEqual(await pull(service, first), before);
  assert.deepEqual(await pull(service, second), before);
});
