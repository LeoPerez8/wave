import assert from "node:assert/strict";
import test from "node:test";
import {
  buildDeliveryReport,
  encodeDeliveryEvent,
  formatDeliveryReport,
  parseDeliveryEvents,
  type DeliveryEvent,
} from "./delivery-report.ts";

const event = (
  kind: DeliveryEvent["kind"],
  at: string,
  extra: Partial<DeliveryEvent> = {},
): DeliveryEvent => ({
  scope: "#2261",
  identity: "v1.74.0-ti",
  kind,
  at,
  source: "fixture",
  ...extra,
});

test("a public full APK after midnight ends delivery, not the workflow or an intermediate build", () => {
  const events = [
    event("authorization", "2026-12-15T02:35:17Z"),
    event("release-public", "2026-12-15T05:00:00Z", {
      outcome: "success",
      build: "full",
      identity: "intermediate",
    }),
    event("merged", "2026-12-15T06:10:01Z"),
    event("release-public", "2026-12-15T06:26:17Z", { outcome: "success" }),
    event("apk-uploaded", "2026-12-15T06:26:18Z", {
      outcome: "success",
      build: "full",
      signed: true,
      identity: "v1.74.0-ti",
    }),
    event("workflow-ended", "2026-12-15T06:27:49Z", { outcome: "success" }),
  ];
  const report = buildDeliveryReport("#2261", events);
  assert.equal(report.elapsedMs, 3 * 60 * 60 * 1000 + 51 * 60 * 1000 + 1000);
  assert.equal(report.delivery?.identity, "v1.74.0-ti");
  assert.match(formatDeliveryReport(report), /3h 51m 01s/);
});

test("delivery chooses the later successful publication or completed APK upload", () => {
  const report = buildDeliveryReport("scope", [
    event("authorization", "2026-01-01T23:59:00Z", { scope: "scope" }),
    event("release-public", "2026-01-02T00:02:00Z", { scope: "scope", outcome: "success" }),
    event("apk-uploaded", "2026-01-02T00:03:00Z", {
      scope: "scope",
      outcome: "success",
      signed: true,
    }),
    event("release-public", "2026-01-02T00:04:00Z", { scope: "scope", outcome: "failure" }),
  ]);
  assert.equal(report.delivery?.kind, "apk-uploaded");
  assert.equal(report.elapsedMs, 4 * 60_000);
});

test("failed or unpublished work remains undelivered and missing observations are reported", () => {
  const report = buildDeliveryReport("scope", [
    event("authorization", "2026-01-01T00:00:00Z", { scope: "scope" }),
    event("queued", "2026-01-01T00:01:00Z", { scope: "scope", identity: "run 1" }),
    event("completed", "2026-01-01T00:04:00Z", { scope: "scope", outcome: "failure" }),
  ]);
  assert.equal(report.elapsedMs, null);
  assert.equal(report.delivery, null);
  assert.ok(report.unknowns.some((item) => item.includes("No successful public")));
  assert.ok(report.unknowns.some((item) => item.includes("Execution intervals")));
  assert.match(
    formatDeliveryReport(report),
    /execution durations \(compute proxy\): \*\*unknown\*\*/,
  );
});

test("reruns retain distinct queue and execution intervals while wall time counts overlap once", () => {
  const report = buildDeliveryReport("scope", [
    event("authorization", "2026-01-01T23:58:00Z", { scope: "scope" }),
    event("queued", "2026-01-01T23:59:00Z", { scope: "scope", identity: "gate-a", attempt: 1 }),
    event("started", "2026-01-02T00:00:00Z", { scope: "scope", identity: "gate-a", attempt: 1 }),
    event("queued", "2026-01-02T00:00:30Z", { scope: "scope", identity: "gate-b", attempt: 1 }),
    event("started", "2026-01-02T00:01:00Z", { scope: "scope", identity: "gate-b", attempt: 1 }),
    event("completed", "2026-01-02T00:02:00Z", {
      scope: "scope",
      identity: "gate-a",
      attempt: 1,
      outcome: "failure",
    }),
    event("queued", "2026-01-02T00:02:30Z", { scope: "scope", identity: "gate-a", attempt: 2 }),
    event("completed", "2026-01-02T00:03:00Z", {
      scope: "scope",
      identity: "gate-b",
      attempt: 1,
      outcome: "success",
    }),
    event("started", "2026-01-02T00:04:00Z", { scope: "scope", identity: "gate-a", attempt: 2 }),
    event("completed", "2026-01-02T00:05:00Z", {
      scope: "scope",
      identity: "gate-a",
      attempt: 2,
      outcome: "success",
    }),
    event("release-public", "2026-01-02T00:05:59Z", { scope: "scope", outcome: "success" }),
    event("apk-uploaded", "2026-01-02T00:06:00Z", {
      scope: "scope",
      outcome: "success",
      signed: true,
    }),
  ]);
  assert.deepEqual(
    report.attempts.map(({ identity, attempt, queuedMs, executionMs }) => [
      identity,
      attempt,
      queuedMs,
      executionMs,
    ]),
    [
      ["gate-a", 1, 60_000, 120_000],
      ["gate-b", 1, 30_000, 120_000],
      ["gate-a", 2, 90_000, 60_000],
    ],
  );
  assert.equal(report.executionComputeMs, 300_000);
  assert.equal(report.elapsedMs, 8 * 60_000);
});

test("JSONL capture round-trips without accepting private conversation fields", () => {
  const serialized = encodeDeliveryEvent({
    ...event("reviewed", "2026-01-01T00:00:00Z"),
    privateConversation: "must be dropped",
  } as DeliveryEvent);
  assert.deepEqual(parseDeliveryEvents(serialized), [event("reviewed", "2026-01-01T00:00:00Z")]);
  assert.doesNotMatch(serialized, /privateConversation|must be dropped/);
  assert.throws(() => parseDeliveryEvents('{"scope":"x","kind":"reviewed"}'), /line 1/);
});

test("delivery requires both observations for the same complete release and ignores later uploads", () => {
  const approval = event("authorization", "2026-01-01T00:00:00Z");
  const published = event("release-public", "2026-01-01T00:02:00Z", { outcome: "success" });
  const upload = event("apk-uploaded", "2026-01-01T00:01:00Z", {
    signed: true,
    outcome: "success",
  });
  for (const input of [
    [
      event("merged", "2026-01-01T00:00:30Z", { commit: "final" }),
      { ...published, mergeCommit: "early" },
      { ...upload, mergeCommit: "early" },
    ],
    [published],
    [upload],
    [published, { ...upload, identity: "different" }],
    [published, { ...upload, signed: false }],
    [published, upload, event("merged", "2026-01-01T00:03:00Z")],
  ]) {
    assert.equal(buildDeliveryReport("#2261", [approval, ...input]).deliveredAt, null);
  }
  const result = buildDeliveryReport("#2261", [
    approval,
    published,
    upload,
    { ...upload, at: "2026-01-01T00:09:00Z" },
  ]);
  assert.equal(result.elapsedMs, 120000);
});
test("the checked-in replay measures the complete change through public availability", async () => {
  const { readFile } = await import("node:fs/promises");
  const input = parseDeliveryEvents(
    await readFile(
      new URL("../../docs/performance/results/2269-field-replay.jsonl", import.meta.url),
      "utf8",
    ),
  );
  const result = buildDeliveryReport("#2261", input);
  assert.equal(result.elapsedMs, 13861000);
  assert.equal(result.delivery?.identity, "v1.74.0-ti");
  assert.match(formatDeliveryReport(result), /0h 16m 17s/);
});

test("missing or reversed attempt times never turn into measured compute", () => {
  const events = [
    event("completed", "2026-01-01T00:00:00Z"),
    event("started", "2026-01-01T00:01:00Z"),
  ];
  const report = buildDeliveryReport("#2261", events);
  assert.equal(report.attempts[0]?.executionMs, null);
  assert.equal(report.executionComputeMs, null);
});
test("a controlled run cannot complete a field delivery", () => {
  const observations = [
    event("authorization", "2026-01-01T00:00:00Z"),
    event("release-public", "2026-01-01T00:03:00Z", { outcome: "success", sample: "controlled" }),
    event("apk-uploaded", "2026-01-01T00:04:00Z", {
      outcome: "success",
      signed: true,
      sample: "controlled",
    }),
  ];
  assert.equal(buildDeliveryReport("#2261", observations).deliveredAt, null);
  assert.equal(buildDeliveryReport("#2261", observations, "controlled").elapsedMs, null);
});
