import assert from "node:assert/strict";
import { test } from "node:test";

import { formatStepDurations, parseCheckSteps, reachedStep } from "./step-durations.ts";

const now = new Date("2026-10-14T12:20:00Z");

test("lists each completed step with how long it took", () => {
  const job = {
    started_at: "2026-10-14T12:00:00Z",
    steps: [
      {
        name: "Install",
        status: "completed",
        conclusion: "success",
        started_at: "2026-10-14T12:00:00Z",
        completed_at: "2026-10-14T12:00:42Z",
      },
      {
        name: "Gradle assembleRelease",
        status: "completed",
        conclusion: "success",
        started_at: "2026-10-14T12:01:00Z",
        completed_at: "2026-10-14T12:14:05Z",
      },
    ],
  };

  const table = formatStepDurations(job, now);

  assert.match(table, /\| Install \| 42s \|/);
  assert.match(table, /\| Gradle assembleRelease \| 13m 05s \|/);
});

test("shows a skipped step as skipped", () => {
  // GitHub stamps skipped steps with a start and end time too.
  const job = {
    started_at: "2026-10-14T12:00:00Z",
    steps: [
      {
        name: "Autofix lockfile and formatting",
        status: "completed",
        conclusion: "skipped",
        started_at: "2026-10-14T12:00:10Z",
        completed_at: "2026-10-14T12:00:10Z",
      },
    ],
  };

  assert.match(formatStepDurations(job, now), /\| Autofix lockfile and formatting \| skipped \|/);
});

test("marks the step that failed, keeping its time", () => {
  const job = {
    started_at: "2026-10-14T12:00:00Z",
    steps: [
      {
        name: "Typecheck",
        status: "completed",
        conclusion: "failure",
        started_at: "2026-10-14T12:00:00Z",
        completed_at: "2026-10-14T12:01:30Z",
      },
    ],
  };

  assert.match(formatStepDurations(job, now), /\| Typecheck \| 1m 30s ❌ \|/);
});

test("gives the job's time up to now, since the job is still running when it reports", () => {
  const job = { started_at: "2026-10-14T11:58:30Z", steps: [] };

  assert.match(formatStepDurations(job, now), /Job took 21m 30s/);
});

test("leaves out steps that haven't finished, like the report step itself", () => {
  const job = {
    started_at: "2026-10-14T12:00:00Z",
    steps: [
      {
        name: "Test",
        status: "completed",
        conclusion: "success",
        started_at: "2026-10-14T12:00:00Z",
        completed_at: "2026-10-14T12:00:20Z",
      },
      {
        name: "Report",
        status: "in_progress",
        conclusion: null,
        started_at: "2026-10-14T12:00:20Z",
        completed_at: null,
      },
      {
        name: "Post Run actions/checkout@v5",
        status: "pending",
        conclusion: null,
        started_at: null,
        completed_at: null,
      },
    ],
  };

  const table = formatStepDurations(job, now);

  assert.match(table, /\| Test \| 20s \|/);
  assert.doesNotMatch(table, /Report \|/);
  assert.doesNotMatch(table, /Post Run/);
});

test("hasn't reached the report step while the API still shows an earlier step running", () => {
  // The jobs API lags behind the runner: the report can start before the API
  // records the failed step and the skipped ones after it.
  const job = {
    started_at: "2026-10-14T12:00:00Z",
    steps: [
      {
        name: "Typecheck",
        status: "in_progress",
        conclusion: null,
        started_at: "2026-10-14T12:00:00Z",
        completed_at: null,
      },
      {
        name: "Report",
        status: "pending",
        conclusion: null,
        started_at: null,
        completed_at: null,
      },
    ],
  };

  assert.equal(reachedStep(job, "Report"), false);
});

test("has reached the report step once the API shows it running", () => {
  const job = {
    started_at: "2026-10-14T12:00:00Z",
    steps: [
      {
        name: "Typecheck",
        status: "completed",
        conclusion: "failure",
        started_at: "2026-10-14T12:00:00Z",
        completed_at: "2026-10-14T12:00:05Z",
      },
      {
        name: "Report",
        status: "in_progress",
        conclusion: null,
        started_at: "2026-10-14T12:00:05Z",
        completed_at: null,
      },
    ],
  };

  assert.equal(reachedStep(job, "Report"), true);
});

test("shows a check.sh step as the steps that job of the script timed", () => {
  // scripts/ci/check.sh runs a job's checks in one workflow step; step.sh times each of them.
  const job = {
    started_at: "2026-10-14T12:00:00Z",
    steps: [
      {
        name: "Install",
        status: "completed",
        conclusion: "success",
        started_at: "2026-10-14T12:00:00Z",
        completed_at: "2026-10-14T12:00:42Z",
      },
      {
        name: "check.sh static",
        status: "completed",
        conclusion: "failure",
        started_at: "2026-10-14T12:01:00Z",
        completed_at: "2026-10-14T12:02:20Z",
      },
    ],
  };
  const checks = parseCheckSteps(
    "static\tTypecheck\t70\tsuccess\nstatic\tLint\t5\tfailure\ntests\tTest\t9\tsuccess\n",
  );

  const table = formatStepDurations(job, now, checks);

  assert.match(table, /\| Install \| 42s \|\n\| Typecheck \| 1m 10s \|\n\| Lint \| 5s ❌ \|\n/);
  assert.doesNotMatch(table, /check\.sh static|\| Test \|/);
});

test("keeps a check.sh step's own row when the script timed nothing for its job", () => {
  const job = {
    started_at: "2026-10-14T12:00:00Z",
    steps: [
      {
        name: "check.sh canvas",
        status: "completed",
        conclusion: "skipped",
        started_at: "2026-10-14T12:00:00Z",
        completed_at: "2026-10-14T12:00:00Z",
      },
    ],
  };

  assert.match(
    formatStepDurations(job, now, parseCheckSteps("")),
    /\| check\.sh canvas \| skipped \|/,
  );
});
