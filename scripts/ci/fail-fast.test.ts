import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { fixtureShell } from "./test-shell.ts";

const script = fileURLToPath(new URL("./fail-fast.ts", import.meta.url));
const loop = fileURLToPath(new URL("./fail-fast.sh", import.meta.url));

type Job = { name: string; status: string; conclusion: string | null };
const done = (name: string, conclusion = "success"): Job => ({
  name,
  status: "completed",
  conclusion,
});
const running = (name: string): Job => ({ name, status: "in_progress", conclusion: null });
const queued = (name: string): Job => ({ name, status: "queued", conclusion: null });

const verdict = (jobs: Job[]) => {
  const result = spawnSync(process.execPath, [script, "Fail fast"], {
    input: JSON.stringify({ total_count: jobs.length, jobs }),
    encoding: "utf8",
    windowsHide: true,
  });
  return { status: result.status, stdout: result.stdout.trim(), stderr: result.stderr };
};

describe("the fail-fast verdict", () => {
  it("stops the run when a check failed while others still run, naming the failure", () => {
    const result = verdict([
      running("Fail fast"),
      done("Static checks", "failure"),
      running("Tests 1/5"),
      running("Desktop PR / Desktop (Windows)"),
    ]);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, "stop");
    assert.match(result.stderr, /Static checks/);
  });

  it("counts a timed-out job as failed", () => {
    assert.equal(verdict([done("Canvas", "timed_out"), running("Tests 2/5")]).stdout, "stop");
  });

  it("waits while the checks run and none has failed", () => {
    assert.equal(
      verdict([running("Fail fast"), done("Static checks"), running("Tests 1/5")]).stdout,
      "wait",
    );
    // Every job listed so far finished, but the later ones haven't been created yet.
    assert.equal(verdict([running("Fail fast"), done("Release source")]).stdout, "wait");
  });

  it("is done once PR checks starts with every other check finished", () => {
    assert.equal(
      verdict([
        running("Fail fast"),
        done("Static checks"),
        done("Desktop PR / Desktop (Windows)"),
        done("Native unit tests", "skipped"),
        running("PR checks"),
      ]).stdout,
      "done",
    );
  });

  it("leaves a failure with nothing else running to the Report job", () => {
    assert.equal(
      verdict([
        running("Fail fast"),
        done("Static checks"),
        done("Desktop PR / Desktop (Windows)", "failure"),
        done("PR checks", "failure"),
        queued("Report"),
      ]).stdout,
      "done",
    );
  });

  it("rejects input that isn't the jobs API's answer", () => {
    const result = spawnSync(process.execPath, [script, "Fail fast"], {
      input: JSON.stringify({ jobs: [{ name: "Static checks" }] }),
      encoding: "utf8",
      windowsHide: true,
    });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Invalid jobs JSON/);
    assert.equal(result.stdout, "");
  });
});

describe("the fail-fast watch", () => {
  /** Runs fail-fast.sh against a gh that answers each call with the next of `answers`. */
  const watch = (answers: (Job[] | null)[]) => {
    const dir = mkdtempSync(join(tmpdir(), "fail-fast-"));
    answers.forEach((jobs, index) =>
      writeFileSync(join(dir, `answer-${index + 1}`), jobs ? JSON.stringify({ jobs }) : ""),
    );
    writeFileSync(
      join(dir, "gh"),
      [
        "#!/usr/bin/env bash",
        `calls="$(( $(cat "${dir}/calls" 2>/dev/null || echo 0) + 1 ))"`,
        `echo "$calls" > "${dir}/calls"`,
        `[ -s "${dir}/answer-$calls" ] || exit 1`,
        `cat "${dir}/answer-$calls"`,
      ].join("\n"),
    );
    const output = join(dir, "output");
    writeFileSync(output, "");
    const result = spawnSync(fixtureShell(), [loop], {
      env: {
        ...process.env,
        PATH: `${dir}${delimiter}${process.env.PATH}`,
        GITHUB_OUTPUT: output,
        GITHUB_REPOSITORY: "owner/wave",
        GITHUB_RUN_ID: "1",
        FAIL_FAST_INTERVAL: "0",
      },
      encoding: "utf8",
      windowsHide: true,
    });
    return { status: result.status, stderr: result.stderr, output: readFileSync(output, "utf8") };
  };

  it("keeps asking through API errors until a check fails, then says to stop the run", () => {
    const result = watch([
      [running("Fail fast"), running("Static checks")],
      null,
      [running("Fail fast"), done("Static checks", "failure"), running("Tests 1/5")],
    ]);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.output, "stop=true\n");
  });

  it("ends without stopping anything once PR checks starts", () => {
    const result = watch([[running("Fail fast"), done("Static checks"), running("PR checks")]]);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.output, "stop=false\n");
  });
});
