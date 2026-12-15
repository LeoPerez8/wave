import assert from "node:assert/strict";
import test from "node:test";
import {
  buildDeliveryReport,
  buildDeliveryCohortReport,
  encodeDeliveryEvent,
  formatDeliveryReport,
  parseDeliveryEvents,
  parseDeliveryScopeIntakes,
  type DeliveryEvent,
} from "./delivery-report.ts";

test("a frozen cohort includes consecutive eligible scope intakes and reports exclusions", () => {
  const intakes = [
    {
      scope: "docs",
      authorizedAt: "2026-01-01T00:00:00Z",
      category: "documentation-only" as const,
      exclusionReason: "No phone release planned.",
    },
    ...Array.from({ length: 20 }, (_, index) => ({
      scope: `scope-${index + 1}`,
      authorizedAt: new Date(Date.parse("2026-01-01T01:00:00Z") + index * 60_000).toISOString(),
      category: "phone-release" as const,
      requiredTickets: ["#1"],
    })),
    {
      scope: "scope-21",
      authorizedAt: "2026-01-01T02:00:00Z",
      category: "phone-release" as const,
      requiredTickets: ["#1"],
    },
  ];
  const report = buildDeliveryCohortReport(intakes, [], "2026-01-03T00:00:00Z");
  assert.equal(report.scopes.length, 20);
  assert.equal(report.scopes[0]?.scope, "scope-1");
  assert.equal(report.scopes[19]?.scope, "scope-20");
  assert.equal(report.excluded[0]?.scope, "docs");
  assert.equal(report.frozenAt, intakes[20]?.authorizedAt);
  assert.equal(
    report.snapshotAt,
    new Date(Date.parse(intakes[20]!.authorizedAt) + 24 * 60 * 60_000).toISOString(),
  );
});

test("future authorizations do not enroll early and percentiles wait for the fixed snapshot", () => {
  const intakes = Array.from({ length: 20 }, (_, index) => ({
    scope: `scope-${index + 1}`,
    authorizedAt: new Date(Date.parse("2026-01-01T00:00:00Z") + index * 60_000).toISOString(),
    category: "phone-release" as const,
    requiredTickets: ["#1"],
  }));
  const beforeTwentieth = buildDeliveryCohortReport(intakes, [], "2026-01-01T00:18:30Z");
  assert.equal(beforeTwentieth.scopes.length, 19);
  assert.equal(beforeTwentieth.frozenAt, null);
  assert.equal(beforeTwentieth.targetMet, null);

  const beforeCutoff = buildDeliveryCohortReport(intakes, [], "2026-01-02T00:18:59Z");
  assert.equal(beforeCutoff.scopes.length, 20);
  assert.equal(beforeCutoff.frozenAt, "2026-01-01T00:19:00.000Z");
  assert.equal(beforeCutoff.targetMet, null);
  assert.equal(beforeCutoff.misses.length, 20);
  assert.equal(beforeCutoff.percentiles.p75Ms, null);
});

test("a verified on-time delivery is measured only after the twentieth enrollment", () => {
  const start = Date.parse("2026-01-01T00:00:00Z");
  const intakes = Array.from({ length: 20 }, (_, index) => ({
    scope: `scope-${index + 1}`,
    authorizedAt: new Date(start + index * 60_000).toISOString(),
    category: "phone-release" as const,
    requiredTickets: ["#2261", "#2262"],
  }));
  const mergeCommit = "a".repeat(40);
  const sourceCommit = "b".repeat(40);
  const delivery = [
    event("merged", "2026-01-01T00:01:00Z", { scope: "scope-1", commit: mergeCommit }),
    event("release-public", "2026-01-01T00:10:00Z", {
      scope: "scope-1",
      identity: "v1-ti",
      outcome: "success",
      commit: sourceCommit,
      mergeCommit,
    }),
    event("apk-uploaded", "2026-01-01T00:11:00Z", {
      scope: "scope-1",
      identity: "v1-ti",
      outcome: "success",
      signed: true,
      commit: sourceCommit,
      mergeCommit,
      apkSha256: "c".repeat(64),
      apkSize: 100,
      signerSha256: "80cee0c33afc558f4b130433c78035bba0f966f1c8f0fce422f587e245fcde65",
      publicUrl: "https://github.com/LeoPerez8/wave/releases/download/v1-ti/wave.apk",
      approvedTickets: ["#2262", "#2261"],
    }),
  ];
  const beforeEnrollment20 = buildDeliveryCohortReport(intakes, delivery, "2026-01-01T00:18:59Z");
  assert.equal(beforeEnrollment20.scopes.length, 19);
  assert.equal(beforeEnrollment20.scopes[0]?.deliveredAt, null);
  const frozen = buildDeliveryCohortReport(intakes, delivery, "2026-01-02T00:19:00Z");
  assert.equal(frozen.scopes.length, 20);
  assert.equal(frozen.scopes[0]?.deliveredAt, "2026-01-01T00:11:00.000Z");
  assert.equal(frozen.scopes[0]?.snapshotElapsedMs, 11 * 60_000);
  assert.equal(frozen.scopes[0]?.snapshotStatus, "delivered");
});

test("nearest-rank p75 distinguishes 15 of 20 from 14 of 20 and keeps later completions separate", () => {
  const start = Date.parse("2026-01-01T00:00:00Z");
  const intakes = Array.from({ length: 20 }, (_, index) => ({
    scope: `scope-${index + 1}`,
    authorizedAt: new Date(start + index * 60_000).toISOString(),
    category: "phone-release" as const,
    requiredTickets: ["#1"],
  }));
  const deliveryEvents = (fastCount: number, minutes = 10) =>
    intakes.flatMap((intake, index) => {
      if (index >= fastCount) return [];
      const deliveredAt = new Date(
        Date.parse(intake.authorizedAt) + minutes * 60_000,
      ).toISOString();
      return [
        event("release-public", deliveredAt, {
          scope: intake.scope,
          identity: `v${index}`,
          outcome: "success",
        }),
        event("apk-uploaded", deliveredAt, {
          scope: intake.scope,
          identity: `v${index}`,
          outcome: "success",
          signed: true,
        }),
      ];
    });
  const slow = buildDeliveryCohortReport(intakes, deliveryEvents(20, 25), "2026-01-03T00:00:00Z");
  assert.equal(slow.percentiles.p75Ms, 25 * 60_000);
  assert.equal(slow.percentiles.p90Ms, 25 * 60_000);
  assert.equal(slow.misses.length, 20);
  assert.doesNotMatch(slow.markdown, /ranked unbounded/);
  const report15 = buildDeliveryCohortReport(intakes, deliveryEvents(15), "2026-01-03T00:00:00Z");
  const snapshot = new Date(Date.parse(intakes[19]!.authorizedAt) + 24 * 60 * 60_000).toISOString();
  const lateAt = new Date(Date.parse(snapshot) + 60_000).toISOString();
  const report14 = buildDeliveryCohortReport(
    intakes,
    [
      ...deliveryEvents(14),
      event("release-public", lateAt, {
        scope: "scope-15",
        identity: "late-v15",
        outcome: "success",
      }),
      event("apk-uploaded", lateAt, {
        scope: "scope-15",
        identity: "late-v15",
        outcome: "success",
        signed: true,
      }),
    ],
    "2026-01-03T00:00:00Z",
  );
  assert.equal(report15.percentiles.p75Ms, 10 * 60_000);
  assert.equal(report15.targetMet, true);
  assert.equal(report14.percentiles.p75Ms, null);
  assert.equal(report14.targetMet, false);
  assert.equal(report14.misses.length, 6);
  assert.equal(report14.updates.length, 1);
  assert.equal(report14.scopes[14]?.snapshotStatus, "missed");
  assert.equal(report14.scopes[14]?.snapshotElapsedMs, null);
  assert.equal(report14.scopes[14]?.laterDeliveredAt, lateAt);
  assert.match(report14.markdown, /15 of 20/);
});

test("later deliveries must still prove the complete approved intake ticket set", () => {
  const start = Date.parse("2026-01-01T00:00:00Z");
  const intakes = Array.from({ length: 20 }, (_, index) => ({
    scope: `scope-${index + 1}`,
    authorizedAt: new Date(start + index * 60_000).toISOString(),
    category: "phone-release" as const,
    requiredTickets: ["#2261", "#2262"],
  }));
  const snapshot = new Date(start + 19 * 60_000 + 24 * 60 * 60_000);
  const late = new Date(snapshot.getTime() + 60_000).toISOString();
  const events = [
    event("release-public", late, {
      scope: "scope-1",
      identity: "later",
      outcome: "success",
      commit: "a".repeat(40),
      mergeCommit: "b".repeat(40),
    }),
    event("apk-uploaded", late, {
      scope: "scope-1",
      identity: "later",
      outcome: "success",
      signed: true,
      commit: "a".repeat(40),
      mergeCommit: "b".repeat(40),
      apkSha256: "c".repeat(64),
      apkSize: 100,
      signerSha256: "80cee0c33afc558f4b130433c78035bba0f966f1c8f0fce422f587e245fcde65",
      publicUrl: "https://github.com/LeoPerez8/wave/releases/download/v1/wave.apk",
      approvedTickets: ["#2261"],
    }),
  ];
  assert.throws(
    () =>
      buildDeliveryCohortReport(
        intakes,
        events,
        new Date(snapshot.getTime() + 120_000).toISOString(),
      ),
    /does not prove every approved intake ticket/,
  );
});

test("cancelled and overdue missing deliveries are unbounded at the frozen snapshot", () => {
  const start = Date.parse("2026-01-01T00:00:00Z");
  const intakes = Array.from({ length: 20 }, (_, index) => ({
    scope: `scope-${index + 1}`,
    authorizedAt: new Date(start + index * 60_000).toISOString(),
    category: "phone-release" as const,
    requiredTickets: ["#1"],
  }));
  const events = [
    event("completed", "2026-01-01T00:10:00Z", { scope: "scope-1", outcome: "cancelled" }),
  ];
  const report = buildDeliveryCohortReport(intakes, events, "2026-01-03T00:00:00Z");
  assert.equal(report.misses.length, 20);
  assert.equal(report.scopes[0]?.snapshotOutcome, "cancelled");
  assert.equal(report.percentiles.p75Ms, null);
  assert.ok(report.scopes.every((scope) => scope.snapshotElapsedMs === null));
});

test("live deliveries over 20 minutes and overdue undelivered scopes are visible without changing the cohort cutoff", () => {
  const start = Date.parse("2026-01-01T00:00:00Z");
  const intakes = Array.from({ length: 20 }, (_, index) => ({
    scope: `scope-${index + 1}`,
    authorizedAt: new Date(start + index * 60_000).toISOString(),
    category: "phone-release" as const,
    requiredTickets: ["#1"],
  }));
  const report = buildDeliveryCohortReport(
    intakes,
    [
      event("release-public", "2026-01-01T00:25:00Z", {
        scope: "scope-1",
        identity: "v1",
        outcome: "success",
      }),
      event("apk-uploaded", "2026-01-01T00:25:00Z", {
        scope: "scope-1",
        identity: "v1",
        outcome: "success",
        signed: true,
      }),
    ],
    "2026-01-01T00:41:00Z",
  );
  assert.equal(report.scopes[0]?.snapshotStatus, "missed");
  assert.equal(report.scopes[0]?.snapshotElapsedMs, 25 * 60_000);
  assert.ok(report.misses.some((scope) => scope.scope === "scope-1"));
  assert.ok(report.misses.some((scope) => scope.scope === "scope-2"));
  assert.equal(report.scopes[1]?.snapshotElapsedMs, 40 * 60_000);
  assert.equal(report.percentiles.p75Ms, null);
});

test("cohort report freezes all observations at the evaluated snapshot and ignores future events", () => {
  const start = Date.parse("2026-01-01T00:00:00Z");
  const intakes = Array.from({ length: 20 }, (_, index) => ({
    scope: `scope-${index + 1}`,
    authorizedAt: new Date(start + index * 60_000).toISOString(),
    category: "phone-release" as const,
    requiredTickets: ["#1"],
  }));
  const snapshot = new Date(start + 19 * 60_000 + 24 * 60 * 60_000).toISOString();
  const cutoff = new Date(Date.parse(snapshot) + 1).toISOString();
  const events = [
    event("queued", "2026-01-01T00:01:00Z", { scope: "scope-1", identity: "run", attempt: 1 }),
    event("started", "2026-01-01T00:02:00Z", { scope: "scope-1", identity: "run", attempt: 1 }),
    event("completed", "2026-01-01T00:03:00Z", {
      scope: "scope-1",
      identity: "run",
      attempt: 1,
      outcome: "failure",
    }),
    event("completed", "2026-01-01T00:05:00Z", {
      scope: "scope-3",
      identity: "run",
      attempt: 2,
      outcome: "cancelled",
    }),
    event("completed", "2026-01-01T00:04:00Z", {
      scope: "scope-3",
      identity: "run",
      attempt: 1,
      outcome: "failure",
    }),
    event("release-public", "2026-01-01T00:10:00Z", {
      scope: "scope-1",
      identity: "v1",
      outcome: "success",
      build: "full",
    }),
    event("apk-uploaded", "2026-01-01T00:10:00Z", {
      scope: "scope-1",
      identity: "v1",
      outcome: "success",
      signed: true,
      build: "full",
    }),
    event("completed", cutoff, {
      scope: "scope-1",
      identity: "later",
      attempt: 2,
      outcome: "success",
    }),
    event("release-public", cutoff, { scope: "scope-2", identity: "v2", outcome: "success" }),
    event("apk-uploaded", cutoff, {
      scope: "scope-2",
      identity: "v2",
      outcome: "success",
      signed: true,
      build: "repack",
    }),
  ];
  const report = buildDeliveryCohortReport(intakes, events, snapshot);
  assert.equal(report.scopes[0]?.snapshotStatus, "delivered");
  assert.equal(report.scopes[0]?.attemptCount, 1);
  assert.equal(report.scopes[0]?.snapshotOutcome, "success");
  assert.equal(report.scopes[0]?.executionComputeMs, 60_000);
  assert.equal(report.scopes[0]?.build, "full");
  assert.equal(report.scopes[1]?.snapshotStatus, "missed");
  assert.equal(report.scopes[1]?.laterDeliveredAt, null);
  assert.equal(report.scopes[2]?.snapshotOutcome, "cancelled");
  assert.ok(report.misses.every((scope) => scope.scope !== "scope-1"));
});

test("intake parsing requires the eligibility reason to be recorded when excluding a scope", () => {
  assert.deepEqual(
    parseDeliveryScopeIntakes(
      '{"scope":"#1","authorizedAt":"2026-01-01T00:00:00Z","category":"phone-release","requiredTickets":["#1"]}',
    ),
    [
      {
        scope: "#1",
        authorizedAt: "2026-01-01T00:00:00Z",
        category: "phone-release",
        requiredTickets: ["#1"],
      },
    ],
  );
  assert.throws(
    () =>
      parseDeliveryScopeIntakes(
        '{"scope":"#2","authorizedAt":"2026-01-01T00:00:00Z","category":"desktop-only"}',
      ),
    /line 1.*reason/,
  );
});

test("intake preserves the owner-provided authorization timestamp and binds it for later shells", async () => {
  const { main } = await import("./delivery-report.ts");
  const { mkdtemp, readFile, rm, unlink } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const dir = await mkdtemp(join(tmpdir(), "wave-intake-"));
  const previous = process.env.WAVE_DELIVERY_STORE;
  process.env.WAVE_DELIVERY_STORE = join(dir, "events.jsonl");
  try {
    await main([
      "intake",
      "scope-original-time",
      "phone-release",
      "#2291",
      "",
      "2026-12-14T23:59:58Z",
    ]);
    assert.match(await readFile(join(dir, "active-scope.json"), "utf8"), /2026-12-14T23:59:58Z/);
    assert.match(await readFile(join(dir, "events.jsonl"), "utf8"), /2026-12-14T23:59:58Z/);
    await unlink(join(dir, "active-scope.json"));
    await main([
      "intake",
      "scope-original-time",
      "phone-release",
      "#2291",
      "",
      "2026-12-14T23:59:58Z",
    ]);
    assert.match(await readFile(join(dir, "active-scope.json"), "utf8"), /2026-12-14T23:59:58Z/);
    await main([
      "intake",
      "excluded-docs",
      "documentation-only",
      "#2291",
      "No phone release",
      "2026-12-15T00:01:00Z",
    ]);
    await assert.rejects(readFile(join(dir, "active-scope.json")), { code: "ENOENT" });
  } finally {
    if (previous === undefined) delete process.env.WAVE_DELIVERY_STORE;
    else process.env.WAVE_DELIVERY_STORE = previous;
    await rm(dir, { recursive: true, force: true });
  }
});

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
  ...(kind === "release-public" || kind === "apk-uploaded"
    ? {
        commit: "a".repeat(40),
        mergeCommit: "a".repeat(40),
        ...(kind === "apk-uploaded"
          ? {
              apkSha256: "b".repeat(64),
              apkSize: 100,
              signerSha256: "80cee0c33afc558f4b130433c78035bba0f966f1c8f0fce422f587e245fcde65",
              publicUrl: "https://github.com/LeoPerez8/wave/releases/download/v/test.apk",
              approvedTickets: ["#1"],
            }
          : {}),
      }
    : {}),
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
