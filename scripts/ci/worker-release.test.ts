import assert from "node:assert/strict";
import { it } from "node:test";
import { checkWorker } from "./worker-release.ts";

const sha = "a".repeat(40);
const live = { versions: [{ version_id: "live", percentage: 100 }] };
const keys = { name: "UPDATE_PASS_PUBLIC_KEYS", type: "secret_text" };
const flag = { name: "REQUIRE_UPDATE_PASS", type: "plain_text", text: "true" };
const read = (id: string) => ({
  id,
  annotations: { "workers/tag": sha },
  resources: { bindings: [keys] },
});

it("requires a single fully deployed version for the reviewed commit", () => {
  assert.deepEqual(checkWorker(live, read, sha), []);
  assert.ok(checkWorker(live, read, "b".repeat(40)).length);
  assert.ok(checkWorker(live, () => read("other"), sha).length);
  assert.ok(
    checkWorker(
      {
        versions: [
          { version_id: "old", percentage: 40 },
          { version_id: "live", percentage: 60 },
        ],
      },
      read,
      sha,
    ).length,
  );
});

it("distinguishes staged and enforced passes and requires key metadata", () => {
  const required = (id: string) => ({ ...read(id), resources: { bindings: [keys, flag] } });
  assert.deepEqual(checkWorker(live, read, sha, "optional"), []);
  assert.deepEqual(checkWorker(live, required, sha, "required"), []);
  assert.ok(checkWorker(live, read, sha, "required").length);
  assert.ok(checkWorker(live, required, sha, "optional").length);
  assert.ok(
    checkWorker(live, (id) => ({ ...read(id), resources: { bindings: [] } }), sha, "optional")
      .length,
  );
});

it("reports all policy mismatches without printing provider values", () => {
  const errors = checkWorker(
    live,
    (id) => ({
      ...read(id),
      annotations: {},
      resources: { bindings: [{ ...flag, text: "private-marker" }] },
    }),
    sha,
    "optional",
  );
  assert.equal(errors.length, 3);
  assert.doesNotMatch(errors.join(" "), /private-marker/);
});
