import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { indicators, jobCosts, type Job, type Run } from "./gate-report.ts";

const run = (id: number, branch: string, sha: string): Run => ({ id, branch, sha });
const job = (of: number, name: string, conclusion: string, minutes = 2): Job => ({
  run: of,
  name,
  conclusion,
  started: "2026-12-25T10:00:00Z",
  completed: `2026-12-25T10:${String(minutes).padStart(2, "0")}:00Z`,
});

describe("the gate report", () => {
  const runs = [run(1, "feat/a", "a1"), run(2, "feat/a", "a2"), run(3, "fix/b", "b1")];
  const jobs = [
    job(1, "Tests 1/5", "failure"),
    job(1, "Canvas", "success", 8),
    job(1, "PR checks", "failure"),
    job(2, "Tests 1/5", "success", 4),
    job(3, "Canvas", "failure", 6),
    job(3, "Canvas", "success", 8),
  ];
  it("counts a PR a job stopped until a new commit, not a failure that passed on the same one", () => {
    assert.deepEqual(jobCosts(runs, jobs), [
      { name: "Canvas", runs: 2, minutes: 8, caught: 0, only: 0 },
      { name: "Tests", runs: 2, minutes: 3, caught: 1, only: 1 },
    ]);
  });
  it("gives minutes per delivery and the share of bugs the gate caught", () => {
    const opened = "2026-12-25T10:00:00Z";
    const merged = [
      { branch: "feat/a", opened, merged: "2026-12-25T10:20:00Z" },
      { branch: "fix/b", opened, merged: "2026-12-25T10:40:00Z", released: "2026-12-25T11:00:00Z" },
      {
        branch: "fast/fix/c",
        opened,
        merged: "2026-12-25T10:30:00Z",
        released: "2026-12-25T10:08:00Z",
      },
    ];
    assert.deepEqual(indicators(runs, jobs, merged), {
      toMerge: 30,
      toPhone: 60,
      fastToPhone: 8,
      fast: 1,
      caught: 1,
      escaped: 2,
      caughtShare: 1 / 3,
    });
  });
  it("counts what the gate on main finds after a fast delivery, and not a failure never fixed", () => {
    const main = [run(4, "main", "m1"), run(5, "main", "m2"), run(6, "feat/left", "l1")];
    const found = [
      job(4, "Canvas", "failure"),
      job(5, "Canvas", "success"),
      job(6, "Canvas", "failure"),
    ];
    assert.equal(indicators(main, found, []).caught, 1);
  });
});
