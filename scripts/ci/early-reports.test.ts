import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { fixtureArguments, fixtureShell } from "./test-shell.ts";

const script = fileURLToPath(new URL("./early-reports.ts", import.meta.url));
const loop = fileURLToPath(new URL("./early-reports.sh", import.meta.url));

type Job = { name: string; status: string; conclusion: string | null };
const done = (name: string, conclusion = "success"): Job => ({
  name,
  status: "completed",
  conclusion,
});
const running = (name: string): Job => ({ name, status: "in_progress", conclusion: null });
const queued = (name: string): Job => ({ name, status: "queued", conclusion: null });

const verdict = (jobs: Job[]) => {
  const result = spawnSync(process.execPath, [script, "Early reports"], {
    input: JSON.stringify({ total_count: jobs.length, jobs }),
    encoding: "utf8",
    windowsHide: true,
  });
  return { status: result.status, stdout: result.stdout.trim(), stderr: result.stderr };
};

describe("the early-reports verdict", () => {
  it("counts the failed checks while others still run, naming them", () => {
    const result = verdict([
      running("Early reports"),
      done("Static checks", "failure"),
      running("Tests 1/5"),
      running("Desktop PR / Desktop (Windows)"),
    ]);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, "running 1");
    assert.match(result.stderr, /Static checks/);
  });

  it("counts a timed-out job as failed", () => {
    assert.equal(verdict([done("Canvas", "timed_out"), running("Tests 2/5")]).stdout, "running 1");
  });

  it("keeps watching while the checks run and none has failed", () => {
    assert.equal(
      verdict([running("Early reports"), done("Static checks"), running("Tests 1/5")]).stdout,
      "running 0",
    );
    // Every job listed so far finished, but the later ones haven't been created yet.
    assert.equal(verdict([running("Early reports"), done("Release source")]).stdout, "running 0");
  });

  it("is done once PR checks starts with every other check finished", () => {
    assert.equal(
      verdict([
        running("Early reports"),
        done("Static checks"),
        done("Desktop PR / Desktop (Windows)"),
        done("Native unit tests", "skipped"),
        running("PR checks"),
      ]).stdout,
      "done 0",
    );
  });

  it("is done when the last check fails, which the Report job posts", () => {
    assert.equal(
      verdict([
        running("Early reports"),
        done("Static checks"),
        done("Desktop PR / Desktop (Windows)", "failure"),
        done("PR checks", "failure"),
        queued("Report"),
      ]).stdout,
      "done 1",
    );
  });

  it("rejects input that isn't the jobs API's answer", () => {
    const result = spawnSync(process.execPath, [script, "Early reports"], {
      input: JSON.stringify({ jobs: [{ name: "Static checks" }] }),
      encoding: "utf8",
      windowsHide: true,
    });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Invalid jobs JSON/);
    assert.equal(result.stdout, "");
  });
});

describe("the early-reports watch", () => {
  /**
   * Runs early-reports.sh against a gh whose jobs API answers each look with the next of
   * `answers` (null fails that look). Each artifact download holds the reports of `reports` at
   * that look; every comment posted is logged.
   */
  const watch = (answers: (Job[] | null)[], reports: Record<number, string[]> = {}) => {
    const dir = mkdtempSync(join(tmpdir(), "early-reports-"));
    answers.forEach((jobs, index) =>
      writeFileSync(join(dir, `answer-${index + 1}`), jobs ? JSON.stringify({ jobs }) : ""),
    );
    for (const [look, names] of Object.entries(reports))
      writeFileSync(join(dir, `reports-${look}`), names.join("\n") + "\n");
    writeFileSync(
      join(dir, "gh"),
      [
        "#!/usr/bin/env bash",
        `stub="${dir.replaceAll("\\", "/")}"`,
        'look="$(cat "$stub/calls" 2>/dev/null || echo 0)"',
        'case "$*" in',
        "  *'/jobs'*)",
        '    look=$((look + 1)); echo "$look" > "$stub/calls"',
        '    [ -s "$stub/answer-$look" ] || exit 1',
        '    cat "$stub/answer-$look" ;;',
        "  'run download'*)",
        '    echo "$*" >> "$stub/downloads"',
        '    out="${!#}"',
        '    while read -r name; do [ -n "$name" ] || continue',
        '      mkdir -p "$out/ci-report-$name"',
        '      printf "<!-- wave-ci:%s -->\\n### check failed\\n" "$name" > "$out/ci-report-$name/$name.md"',
        '    done < "$stub/reports-$look"',
        "    ;;",
        "  *--paginate*) ;;",
        '  *) for arg in "$@"; do case "$arg" in body=@*) head -n 1 "${arg#body=@}" >> "$stub/posted" ;; esac; done ;;',
        "esac",
      ].join("\n"),
      { mode: 0o755 },
    );
    // Bound the fixture by polls. Killing Git Bash on a timeout can leave its child running.
    writeFileSync(
      join(dir, "sleep"),
      `#!/usr/bin/env bash
[ "$(cat "$RUNNER_TEMP/calls")" -lt ${answers.length} ]
`,
      { mode: 0o755 },
    );
    const result = spawnSync(fixtureShell(), fixtureArguments(dir, loop), {
      env: {
        ...process.env,
        GITHUB_REPOSITORY: "owner/wave",
        GITHUB_RUN_ID: "1",
        PR_NUMBER: "7",
        RUNNER_TEMP: dir,
        EARLY_REPORTS_INTERVAL: "0",
      },
      encoding: "utf8",
      windowsHide: true,
    });
    const read = (name: string) =>
      existsSync(join(dir, name)) ? readFileSync(join(dir, name), "utf8") : "";
    return {
      status: result.status,
      stderr: result.stderr,
      posted: read("posted"),
      downloads: read("downloads"),
    };
  };

  it("posts the reports as each check fails, through API errors, until PR checks starts", () => {
    const result = watch(
      [
        [running("Early reports"), running("Static checks"), running("Tests 1/5")],
        null,
        [running("Early reports"), done("Static checks", "failure"), running("Tests 1/5")],
        [running("Early reports"), done("Static checks", "failure"), running("Tests 1/5")],
        [
          running("Early reports"),
          done("Static checks", "failure"),
          done("Canvas", "failure"),
          running("Tests 1/5"),
        ],
        [
          running("Early reports"),
          done("Static checks", "failure"),
          done("Canvas", "failure"),
          done("Tests 1/5"),
          running("PR checks"),
        ],
      ],
      { 3: [], 4: ["Static checks"], 5: ["Static checks", "Canvas"] },
    );
    assert.equal(result.status, 0, result.stderr);
    // Retry when the first download does not yet contain the failed report.
    assert.equal(result.downloads.trim().split("\n").length, 3, result.downloads);
    assert.match(result.downloads, /run download 1 -R owner\/wave -p ci-report-\* -D /);
    assert.equal(
      result.posted,
      ["<!-- wave-ci:Static checks -->", "<!-- wave-ci:Canvas -->", ""].join("\n"),
      result.stderr,
    );
  });

  it("ends without posting anything when no check failed", () => {
    const result = watch([[running("Early reports"), done("Static checks"), running("PR checks")]]);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.posted, "");
    assert.equal(result.downloads, "");
  });
});
