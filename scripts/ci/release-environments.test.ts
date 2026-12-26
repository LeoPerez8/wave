import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";

const workflowsDir = fileURLToPath(new URL("../../.github/workflows/", import.meta.url));

/** The secrets that publish to phones; they live only in the `ti` and `main` Environments. */
const RELEASE_SECRETS = [
  "UPDATES_SIGNING_KEY",
  "WAVE_DESKTOP_UPDATE_SIGNING_KEY",
  "SIGNPATH_API_TOKEN",
  "CLOUDFLARE_API_TOKEN",
  "CLOUDFLARE_ACCOUNT_ID",
  // The APK's release key and its rotation proof (scripts/ci/sign-apk.sh).
  "WAVE_RELEASE_KEYSTORE",
  "WAVE_RELEASE_KEYSTORE_PASSWORD",
  "WAVE_SIGNING_LINEAGE",
];

/** Each job of a workflow file, by name, as the text under its `  <name>:` line. */
const jobsOf = (workflow: string): Map<string, string> => {
  const body = workflow.slice(workflow.indexOf("\njobs:\n") + "\njobs:\n".length);
  const jobs = new Map<string, string>();
  for (const block of body.split(/\n(?= {2}[\w-]+:\n)/)) {
    const name = /^ {2}([\w-]+):\n/.exec(block)?.[1];
    if (name) jobs.set(name, block);
  }
  return jobs;
};

const workflows = readdirSync(workflowsDir)
  .filter((file) => file.endsWith(".yml"))
  .map((file) => ({ file, text: readFileSync(workflowsDir + file, "utf8") }));

/** The `environment:` line of a job, or undefined. */
const environmentOf = (job: string) => /^ {4}environment: (.+)$/m.exec(job)?.[1];

/** The phone's release job's Environment on a run, by its workflow's own expression. */
const phoneEnvironment = (github: Record<string, string>, weekly = "") => {
  const job = jobsOf(workflows.find(({ file }) => file === "mobile.yml")!.text).get("release")!;
  const expression = /^\$\{\{ (.+) \}\}$/.exec(environmentOf(job) ?? "")![1]!;
  // These operators mean the same in JavaScript, for strings.
  return runInNewContext(expression.replaceAll("needs.release-gate", 'needs["release-gate"]'), {
    github,
    needs: { "release-gate": { outputs: { weekly } } },
  }) as string;
};

describe("release secrets", () => {
  it("are read only by jobs that declare a release Environment", () => {
    const readers = workflows.flatMap(({ file, text }) =>
      [...jobsOf(text)]
        .filter(([, job]) => RELEASE_SECRETS.some((name) => job.includes(`secrets.${name}`)))
        .map(([name, job]) => ({ job: `${file} › ${name}`, environment: environmentOf(job) })),
    );
    assert.deepEqual(
      readers.map(({ job }) => job),
      [
        "ci.yml › publish-bundle",
        "ci.yml › recover-bundle",
        "desktop.yml › sign-windows",
        "desktop.yml › release",
        "mobile.yml › release",
        "rollback.yml › rollback",
      ],
    );
    for (const { job, environment } of readers) {
      assert.ok(environment, `${job} reads a release secret without an Environment`);
    }
  });

  it("are never read at the workflow level, where every job would get them", () => {
    for (const { file, text } of workflows) {
      const top = text.slice(0, text.indexOf("\njobs:\n"));
      for (const name of RELEASE_SECRETS) assert.ok(!top.includes(`secrets.${name}`), file);
    }
  });

  // The desktop's take ti only on a push to main. Every tag run, -ti tags included, takes main and
  // waits for the owner. The phone's has one exception, the weekly promotion, below.
  it("open ti only to pushes to main and main, behind approval, to everything else", () => {
    for (const [file, name] of [
      ["desktop.yml", "sign-windows"],
      ["desktop.yml", "release"],
    ] as const) {
      const job = jobsOf(workflows.find((workflow) => workflow.file === file)!.text).get(name)!;
      assert.equal(
        environmentOf(job),
        "${{ github.ref == 'refs/heads/main' && 'ti' || 'main' }}",
        `${file} › ${name}`,
      );
    }
    const rollback = jobsOf(workflows.find(({ file }) => file === "rollback.yml")!.text);
    assert.equal(environmentOf(rollback.get("rollback")!), "${{ inputs.channel }}");
  });

  it("open ti to a stable tag only on the weekly promotion's own run", () => {
    const bot = "github-actions[bot]";
    const weekly = {
      event_name: "workflow_dispatch",
      ref: "refs/tags/v1.3.0",
      actor: bot,
      triggering_actor: bot,
    };
    assert.equal(phoneEnvironment({ ...weekly, event_name: "push", ref: "refs/heads/main" }), "ti");
    assert.equal(phoneEnvironment(weekly, "true"), "ti");
    // A manual promotion, whose run the bot starts too, and a mark the gate turned down.
    assert.equal(phoneEnvironment(weekly), "main");
    assert.equal(phoneEnvironment(weekly, "false"), "main");
    // Even with the gate's answer: a hand-pushed tag, a person's run and a person's re-run, which
    // keeps the gate's old answer when only this job runs again.
    assert.equal(phoneEnvironment({ ...weekly, event_name: "push" }, "true"), "main");
    assert.equal(phoneEnvironment({ ...weekly, actor: "LeoPerez8" }, "true"), "main");
    assert.equal(phoneEnvironment({ ...weekly, triggering_actor: "LeoPerez8" }, "true"), "main");
  });

  it("sign APKs only in the release job, and no job keeps or hands on a keystore", () => {
    const signers = workflows.flatMap(({ file, text }) =>
      [...jobsOf(text)]
        .filter(([, job]) => job.includes("sign-apk.sh"))
        .map(([name]) => `${file} › ${name}`),
    );
    assert.deepEqual(signers, ["mobile.yml › release"]);
    for (const { file, text } of workflows) {
      assert.ok(!/debug\.keystore|\.jks\b|\.p12\b/.test(text), `${file} names a keystore file`);
    }
  });
});
