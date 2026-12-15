import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { compareShadowEvidence, type ShadowEvidence } from "./shadow-comparator.ts";

const passing: ShadowEvidence = {
  candidateSha: "a".repeat(40),
  observedHead: "a".repeat(40),
  expectedMainSha: "b".repeat(40),
  observedMainSha: "b".repeat(40),
  windowsObservedHead: "a".repeat(40),
  windowsObservedMainSha: "b".repeat(40),
  linuxMergedTree: "c".repeat(40),
  windowsMergedTree: "c".repeat(40),
  candidateRecheckedSha: "a".repeat(40),
  mainRecheckedSha: "b".repeat(40),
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
        "Windows candidate head changed",
        "candidate changed after platform checks",
        "missing source evidence",
        "missing windows evidence",
      ],
    );
  });
});

it("rejects absent Windows evidence and an empty base even if the overall result is green", () => {
  const incomplete = { ...passing };
  delete incomplete.windowsObservedHead;
  delete incomplete.windowsObservedMainSha;
  assert.ok(
    compareShadowEvidence({ ...incomplete, expectedMainSha: "", observedMainSha: "" }).length >= 3,
  );
});

it("compares the local verdict only for matching inputs", () => {
  const local = {
    candidateSha: passing.candidateSha,
    mainSha: passing.expectedMainSha,
    mergedTree: passing.linuxMergedTree!,
    exitCode: 0,
  };
  assert.deepEqual(compareShadowEvidence(passing, local), []);
  assert.deepEqual(compareShadowEvidence(passing, { ...local, exitCode: 1 }), [
    "local gate failed or incomplete",
  ]);
  assert.deepEqual(compareShadowEvidence(passing, { ...local, mainSha: "c".repeat(40) }), [
    "local base differs",
  ]);
  assert.deepEqual(compareShadowEvidence(passing, { ...local, candidateSha: "d".repeat(40) }), [
    "local candidate differs",
  ]);
  assert.deepEqual(compareShadowEvidence(passing, { ...local, mergedTree: "d".repeat(40) }), [
    "local merged tree differs",
  ]);
});

it("rejects a main advance after the Windows run and a candidate update before merge", () => {
  assert.deepEqual(
    compareShadowEvidence({
      ...passing,
      candidateRecheckedSha: "d".repeat(40),
      mainRecheckedSha: "e".repeat(40),
    }),
    ["candidate changed after platform checks", "main changed after platform checks"],
  );
});

it("rejects platform merges that produce different trees", () => {
  assert.deepEqual(compareShadowEvidence({ ...passing, windowsMergedTree: "d".repeat(40) }), [
    "merged trees differ",
  ]);
});
