import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  flattenGitHubPages,
  isVerifiedClosingPull,
  validatePublicApkEvidence,
} from "./delivery-github.ts";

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

test("public APK evidence requires complete provenance, byte identity, size and pinned v3 signer", () => {
  const signerOutput = [
    "Verified using v3 scheme (APK Signature Scheme v3): true",
    "Number of signers: 1",
    "V3.0 Signer: certificate SHA-256 digest: 80cee0c33afc558f4b130433c78035bba0f966f1c8f0fce422f587e245fcde65",
  ].join("\n");
  const evidence = {
    provenance: {
      schema: "wave-release-provenance/1",
      source: "a".repeat(40),
      releaseTag: "v1.74.0-ti",
      run: { repository: "LeoPerez8/wave", event: "push", ref: "refs/heads/main" },
      artifact: { signedSha256: "b".repeat(64), build: "full", updateChannel: "ti" },
    },
    repository: "LeoPerez8/wave",
    commit: "a".repeat(40),
    tag: "v1.74.0-ti",
    actualSha256: "b".repeat(64),
    publicDigest: `sha256:${"b".repeat(64)}`,
    actualSize: 79910888,
    publicSize: 79910888,
    signerOutput,
  };
  assert.equal(validatePublicApkEvidence(evidence), true);
  assert.equal(validatePublicApkEvidence({ ...evidence, actualSize: 1 }), false);
  assert.equal(validatePublicApkEvidence({ ...evidence, tag: "v1.73.0-ti" }), false);
  assert.equal(validatePublicApkEvidence({ ...evidence, actualSha256: "c".repeat(64) }), false);
  assert.equal(
    validatePublicApkEvidence({
      ...evidence,
      signerOutput: signerOutput.replace("80cee0", "00cee0"),
    }),
    false,
  );
  assert.equal(
    validatePublicApkEvidence({
      ...evidence,
      provenance: {
        ...evidence.provenance,
        artifact: { ...evidence.provenance.artifact, build: "repack" },
      },
    }),
    false,
  );
});

test("ticket verification requires a merged closing PR whose merge is in the release source", () => {
  const evidence = {
    ticketNumber: 2262,
    mergedAt: "2026-12-15T05:17:39Z",
    mergeCommit: "c".repeat(40),
    closingIssueNumbers: [2262],
    ancestorStatus: "ahead" as const,
  };
  assert.equal(isVerifiedClosingPull(evidence), true);
  assert.equal(isVerifiedClosingPull({ ...evidence, closingIssueNumbers: [2261] }), false);
  assert.equal(isVerifiedClosingPull({ ...evidence, mergedAt: null }), false);
  assert.equal(isVerifiedClosingPull({ ...evidence, mergedAt: "not a timestamp" }), false);
  assert.equal(isVerifiedClosingPull({ ...evidence, mergeCommit: "short" }), false);
  assert.equal(isVerifiedClosingPull({ ...evidence, ancestorStatus: "behind" }), false);
  // The integration branch can carry a parent number that is not an approved deliverable.
  const branchTicket = "#2261";
  const approvedTickets = ["#2262", "#2263"];
  assert.equal(approvedTickets.includes(branchTicket), false);
  assert.equal(isVerifiedClosingPull(evidence), true);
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
