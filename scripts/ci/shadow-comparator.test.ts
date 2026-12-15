import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { compareShadowEvidence, type ShadowEvidence } from "./shadow-comparator.ts";

const passing: ShadowEvidence = {
  candidateSha: "a".repeat(40),
  observedHead: "a".repeat(40),
  expectedMainSha: "b".repeat(40),
  observedMainSha: "b".repeat(40),
  conclusion: "success",
  cancelled: false,
  jobs: { source: "success", linux: "success", windows: "success" },
};

describe("shadow gate evidence comparison", () => {
  it("accepts complete evidence for the unchanged candidate and base", () => {
    assert.deepEqual(compareShadowEvidence(passing), []);
  });
  it("rejects a stale main base and changed candidate head", () => {
    assert.deepEqual(
      compareShadowEvidence({
        ...passing,
        observedMainSha: "c".repeat(40),
        observedHead: "d".repeat(40),
      }),
      ["candidate head changed", "main base changed"],
    );
  });
  it("rejects a Windows run against another candidate or base", () => {
    assert.deepEqual(
      compareShadowEvidence({
        ...passing,
        windowsObservedHead: "d".repeat(40),
        windowsObservedMainSha: "c".repeat(40),
      }),
      ["Windows candidate head changed", "Windows main base changed"],
    );
  });
  it("retains failures and cancellation as disagreements", () => {
    assert.deepEqual(
      compareShadowEvidence({
        ...passing,
        conclusion: "failure",
        cancelled: true,
        jobs: { source: "success", linux: "failure", windows: "cancelled" },
      }),
      [
        "cancelled run",
        "workflow conclusion: failure",
        "linux result: failure",
        "windows result: cancelled",
      ],
    );
  });
  it("rejects missing evidence and malformed candidate identity", () => {
    assert.deepEqual(
      compareShadowEvidence({ ...passing, candidateSha: "bad", jobs: { linux: "success" } }),
      [
        "invalid candidate SHA",
        "candidate head changed",
        "missing source evidence",
        "missing windows evidence",
      ],
    );
  });
});
