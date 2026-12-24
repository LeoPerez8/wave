import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import type { Round } from "./format.ts";

const DEFINITION = {
  name: "invented",
  trackingIssue: null,
  score: { name: "ms", better: "lower", target: 100, noise: 10 },
  coverage: { minSamples: 1, maxAgeDays: 1, conditions: [] },
  inventory: [{ name: "home", weight: 1 }],
  hardLimits: [],
  guardMetrics: [],
  paths: ["packages/core/src/"],
  autonomy: { level: "earned", mergeOnly: "Added tests" },
  limits: { hours: 1, roundsWithoutGain: 3 },
};
const MEASURE = `console.log(JSON.stringify({
  versions: ["1.0.0"],
  metrics: {},
  items: [{ name: "home", value: 300, samples: 5, measuredAt: new Date().toISOString(), conditions: [] }],
}));`;

/** Ten merged PRs with the loop label, in place of what gh would say. */
const GITHUB = Array.from({ length: 10 }, (_, i) => ({
  number: i + 1,
  pull_request: { merged_at: "2026-01-20T00:00:00Z" },
}));

/** An invented loop in a folder of its own, with its history kept beside it. */
const loop = (
  t: TestContext,
  { definition = DEFINITION as object, measure = MEASURE, github = GITHUB as unknown } = {},
) => {
  const dir = mkdtempSync(join(tmpdir(), "wave-loops-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const kept = join(dir, "kept");
  mkdirSync(join(kept, "invented"), { recursive: true });
  writeFileSync(join(dir, "definition.json"), JSON.stringify(definition));
  writeFileSync(join(dir, "measure.ts"), measure);
  // Loaded before the command, so that no test reaches GitHub. Null is GitHub being unreachable.
  const gh = join(dir, "gh.mjs");
  writeFileSync(
    gh,
    `import child from "node:child_process";
    import { syncBuiltinESMExports } from "node:module";
    child.execFileSync = () => {
      if (${github === null}) throw new Error("gh is offline");
      return ${JSON.stringify(JSON.stringify([github]))};
    };
    syncBuiltinESMExports();`,
  );
  const run = (args: string[] = [], input = "") =>
    spawnSync(
      process.execPath,
      [
        "--import",
        pathToFileURL(gh).href,
        fileURLToPath(new URL("./round.ts", import.meta.url)),
        dir,
        ...args,
      ],
      { encoding: "utf8", windowsHide: true, input, env: { ...process.env, WAVE_LOOPS_DIR: kept } },
    );
  const round = (): Round => {
    const { status, stdout, stderr } = run();
    assert.equal(status, 0, stderr);
    return JSON.parse(stdout) as Round;
  };
  const history = (): unknown[] =>
    readFileSync(join(kept, "invented", "history.jsonl"), "utf8")
      .split("\n")
      .filter((line) => line !== "")
      .map((line) => JSON.parse(line) as unknown);
  return { kept, run, round, history };
};

test("one command measures, decides and keeps the round in the history", (t) => {
  const { round, history } = loop(t);
  const first = round();
  assert.equal(first.action, "improve");
  assert.equal(first.item, "home");
  assert.equal(first.score, 300);
  assert.equal(first.coverage, 1);
  const second = round();
  assert.deepEqual(history(), [first, second]);
});

test("a measurement that crashes is reported as one, not as a score", (t) => {
  const { round } = loop(t, { measure: `throw new Error("The source was down");` });
  const { action, reason, score } = round();
  assert.equal(action, "nothing");
  assert.match(reason, /The source was down/);
  assert.equal(score, null);
});

test("the STOP file stops the loop before it measures anything, also as STOP.txt", (t) => {
  for (const name of ["STOP", "STOP.txt"]) {
    const { kept, round, run } = loop(t, {
      measure: `import { writeFileSync } from "node:fs"; writeFileSync(new URL("ran", import.meta.url), "");`,
    });
    writeFileSync(join(kept, name), "");
    assert.match(round().reason, /stop switch/i);
    assert.equal(existsSync(join(kept, "..", "ran")), false);
    assert.match(run(["--merge"], "packages/core/src/queue.ts\n").stdout, /stop switch/i);
  }
});

test("damaged history lines are skipped and reported, and the next line starts on its own", (t) => {
  const { kept, round, history } = loop(t);
  const file = join(kept, "invented", "history.jsonl");
  const first = round();
  appendFileSync(file, `\n{}\nnull\n{"at":"2026-01-01T00:00:00Z","action":"improve"}\n{"at": "20`);
  const { action, damaged } = round();
  assert.equal(action, "improve");
  assert.deepEqual(
    damaged.map((line) => line.split(":")[0]),
    [3, 4, 5, 6].map((line) => `history.jsonl line ${line}`),
  );
  const lines = readFileSync(file, "utf8").trim().split("\n");
  assert.equal(lines.length, 6);
  assert.equal((JSON.parse(lines[5]!) as Round).action, "improve");
  assert.equal(first.damaged.length, 0);
  assert.throws(history);
});

const ACCEPTED = Array.from({ length: 10 }, (_, i) =>
  JSON.stringify({
    at: `2026-01-${10 + i}`,
    item: "home",
    idea: "x",
    result: "accepted",
    pr: i + 1,
  }),
).join("\n");

test("--merge says who merges the changed paths, from the attempts so far", (t) => {
  const { kept, run } = loop(t);
  writeFileSync(join(kept, "invented", "attempts.jsonl"), ACCEPTED);
  const merge = (paths: string) =>
    (JSON.parse(run(["--merge"], paths).stdout) as { merge: string }).merge;
  assert.equal(merge("packages/core/src/queue.ts\n"), "loop");
  assert.equal(merge("packages/core/src/queue.ts\nscripts/loops/decide.ts\n"), "owner");
});

test("no loop merges when GitHub can't confirm its PRs, or an attempt is damaged", (t) => {
  const [first, ...rest] = GITHUB;
  for (const [github, extra, reason] of [
    [null, "", /gh is offline/],
    [rest, "", /9 of 10/],
    [[...rest, { ...first, pull_request: { merged_at: null } }], "", /9 of 10/],
    [GITHUB, "\n{}", /attempts\.jsonl line 11/],
  ] as const) {
    const { kept, run } = loop(t, { github });
    writeFileSync(join(kept, "invented", "attempts.jsonl"), `${ACCEPTED}${extra}`);
    const answer = JSON.parse(run(["--merge"], "packages/core/src/queue.ts\n").stdout) as {
      merge: string;
      reason: string;
    };
    assert.equal(answer.merge, "owner");
    assert.match(answer.reason, reason);
  }
});

test("--resume records that the owner resumed the loop", (t) => {
  const { run, history } = loop(t);
  assert.equal(run(["--resume"]).status, 0);
  assert.equal((history()[0] as { resumed: boolean }).resumed, true);
});

test("an invalid definition or option is refused with a clear message", (t) => {
  const bad = loop(t, { definition: { ...DEFINITION, inventory: [] } }).run();
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /inventory must have an item/);
  assert.equal(loop(t).run(["--force"]).status, 64);
});
