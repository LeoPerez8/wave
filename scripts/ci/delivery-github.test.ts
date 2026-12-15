import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { flattenGitHubPages } from "./delivery-github.ts";

test("GitHub collection combines every API page, including rerun job pages", () => {
  assert.deepEqual(flattenGitHubPages<{ id: number }>([[{ id: 1 }], [{ id: 2 }]]), [
    { id: 1 },
    { id: 2 },
  ]);
  assert.deepEqual(
    flattenGitHubPages<{ id: number }>(
      [{ jobs: [{ id: 10 }] }, { jobs: [{ id: 20 }, { id: 21 }] }],
      "jobs",
    ),
    [{ id: 10 }, { id: 20 }, { id: 21 }],
  );
  assert.throws(() => flattenGitHubPages([{}], "jobs"), /Unexpected paginated/);
});

test("local gate hooks observe queue, job start, successful completion, and reuse without log capture", async () => {
  const gate = await readFile(new URL("../gate.sh", import.meta.url), "utf8");
  const checks = await readFile(new URL("./check.sh", import.meta.url), "utf8");
  assert.match(gate, /delivery-event\.ts" queued local-gate-queue/);
  assert.match(gate, /delivery-event\.ts" started local-gate-queue/);
  assert.match(gate, /delivery-event\.ts" reused local-gate-result/);
  assert.match(checks, /delivery_event reused/);
  assert.match(checks, /delivery_event started/);
  assert.match(checks, /WAVE_DELIVERY_OUTCOME=success delivery_event completed/);
  assert.match(checks, /WAVE_DELIVERY_OUTCOME=failure delivery_event completed/);
  assert.doesNotMatch(checks, /delivery-event\.ts .*log/);
});
