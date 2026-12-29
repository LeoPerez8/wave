// The two scripts behind Promote to main (promote.yml), against a temporary repository with a stub
// `gh` and a stub gitleaks: which version the week takes, and what is checked before a tag exists.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { cleanGitEnv, exec, fixture, git, gitEnv, slash } from "./test-repo.ts";
import { fixtureArguments } from "./test-shell.ts";

const here = slash(fileURLToPath(new URL(".", import.meta.url)));
const DAY = 24 * 60 * 60 * 1000;
const APK = "signed apk";

/** A stub `gh` that serves the files under `github/` and logs every workflow it starts. */
const GH = `#!/bin/sh
root="$(cd "$(dirname "$0")/.." && pwd)/github"
case "$1 $2" in
  "api repos/o/r/releases?per_page=100")
    case "$*" in *createdAt*) cat "$root/dated.txt" ;; *) cat "$root/releases.txt" ;; esac ;;
  "api repos/o/r/commits/"*) cat "$root/\${2##*/}.commit" ;;
  "release view") printf 'wave-%s.apk\\nwave-%s.provenance.json\\n' "\${3#v}" "\${3#v}" ;;
  "release download")
    version="\${3#v}"
    while [ $# -gt 0 ]; do [ "$1" = --dir ] && out="$2"; shift; done
    cp "$root/wave-$version.apk" "$root/wave-$version.provenance.json" "$out/" ;;
  "api repos/o/r/actions/workflows/ci.yml/runs?event=workflow_dispatch&branch=main&per_page=100")
    cat "$root/gates.txt" ;;
  "workflow run") echo "$*" >> "$root/started.txt" ;;
  *) echo "gh $*: not stubbed" >&2; exit 1 ;;
esac
`;

/** Finds what the self-check plants, and a secret in the repo's commits when `github/secret` exists. */
const GITLEAKS = `#!/bin/sh
root="$(cd "$(dirname "$0")/.." && pwd)/github"
for arg; do case "$arg" in --log-opts=*) echo "$arg" >> "$root/scans.txt" ;; esac; done
while [ $# -gt 0 ]; do
  if [ "$1" = --report-path ]; then echo '"generic-api-key"' > "$2"; exit 0; fi
  shift
done
[ ! -e "$root/secret" ]
`;

const CI = (inputs: string[]) =>
  ["on:", "  workflow_dispatch:", "    inputs:", ...inputs.map((name) => `      ${name}:`)].join(
    "\n",
  ) + "\n";

/** v1.0.0 and v1.1.0-ti, whose CI takes no weekly mark, then v1.2.0-ti and v1.3.0-ti, whose does. */
const repository = fixture("wave-promote-", async (dir) => {
  const repo = `${dir}/repo`;
  mkdirSync(`${dir}/bin`, { recursive: true });
  mkdirSync(`${dir}/github`);
  for (const [name, body] of [
    ["gh", GH],
    ["gitleaks", GITLEAKS],
  ] as const) {
    writeFileSync(`${dir}/bin/${name}`, body);
    chmodSync(`${dir}/bin/${name}`, 0o755);
  }
  await git(dir, "init", "-q", "--bare", "-b", "main", "origin.git");
  await git(dir, "init", "-q", "-b", "main", "repo");
  await git(repo, "config", "core.autocrlf", "false");
  await git(repo, "remote", "add", "origin", `${dir}/origin.git`);
  mkdirSync(`${repo}/scripts/ci`, { recursive: true });
  mkdirSync(`${repo}/.github/workflows`, { recursive: true });
  for (const file of ["secret-scan.sh", "previous-tag.sh", "previous-tag.ts"])
    copyFileSync(`${here}${file}`, `${repo}/scripts/ci/${file}`);

  // As each script asks GitHub for them: promote.sh with the files' names alone.
  const releases: string[] = [];
  const dated: string[] = [];
  const release = async (tag: string, inputs: string[], days: number) => {
    writeFileSync(`${repo}/.github/workflows/ci.yml`, CI(inputs));
    writeFileSync(`${repo}/version`, tag);
    await git(repo, "add", "-A", "--chmod=+x");
    await git(repo, "commit", "-q", "-m", tag);
    await git(repo, "tag", tag);
    const commit = await git(repo, "rev-parse", "HEAD");
    const version = tag.slice(1);
    const at = new Date(Date.now() - days * DAY).toISOString();
    const assets = [`wave-${version}.apk`, `wave-${version}.provenance.json`];
    writeFileSync(`${dir}/github/${tag}.commit`, commit);
    writeFileSync(`${dir}/github/${assets[0]}`, APK);
    writeFileSync(
      `${dir}/github/${assets[1]}`,
      JSON.stringify({
        schema: "wave-release-provenance/1",
        source: commit,
        releaseTag: tag,
        updateDate: at,
        artifact: { signedSha256: createHash("sha256").update(APK).digest("hex") },
      }),
    );
    releases.push(JSON.stringify({ tagName: tag, assets }));
    dated.push(
      JSON.stringify({
        tagName: tag,
        publishedAt: at,
        assets: assets.map((name) => ({ name, createdAt: at })),
      }),
    );
  };
  const old = ["app", "promoted_from"];
  await release("v1.0.0", old, 30);
  await release("v1.1.0-ti", old, 20);
  await release("v1.2.0-ti", [...old, "weekly_run"], 10);
  await release("v1.3.0-ti", [...old, "weekly_run"], 1);
  writeFileSync(`${dir}/github/releases.txt`, `${releases.join("\n")}\n`);
  writeFileSync(`${dir}/github/dated.txt`, `${dated.join("\n")}\n`);
  await git(repo, "push", "-q", "origin", "main", "--tags");
});

/** Runs one of the scripts in a repository's checkout. */
const run = async (
  dir: string,
  script: string,
  args: string[] = [],
  env: Record<string, string> = {},
) => {
  const output = `${dir}/output`;
  writeFileSync(output, "");
  const result = await exec("bash", fixtureArguments(`${dir}/bin`, `${here}${script}`, ...args), {
    cwd: `${dir}/repo`,
    env: {
      ...cleanGitEnv(),
      ...gitEnv,
      GH_TOKEN: "x",
      GITHUB_REPOSITORY: "o/r",
      GITHUB_OUTPUT: output,
      GITHUB_STEP_SUMMARY: `${dir}/summary`,
      GITLEAKS: `${dir}/bin/gitleaks`,
      RELEASE_DESKTOP_MAIN: "",
      SKIP_PROMOTION_ON: "",
      WEEKLY_RUN: "",
      ...env,
    },
  });
  const read = (file: string) =>
    existsSync(`${dir}/${file}`) ? readFileSync(`${dir}/${file}`, "utf8") : "";
  return {
    ...result,
    output: read("output"),
    started: read("github/started.txt"),
    scans: read("github/scans.txt"),
    tags: (await git(`${dir}/origin.git`, "tag", "--list")).split("\n"),
  };
};

describe("weekly-promotion.sh", () => {
  it("names the newest release out for 48 hours whose CI takes the weekly mark", async () => {
    const result = await run(await repository(), "weekly-promotion.sh");
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.output, "version=v1.2.0-ti\n");
  });

  it("ends well with no version when the only ones out predate the weekly mark", async () => {
    const dir = await repository();
    const dated = readFileSync(`${dir}/github/dated.txt`, "utf8").split("\n");
    writeFileSync(
      `${dir}/github/dated.txt`,
      dated.filter((line) => !line.includes("v1.2.0-ti")).join("\n"),
    );
    const result = await run(dir, "weekly-promotion.sh");
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.output, "");
    assert.match(result.stdout, /v1\.1\.0-ti predates/);
  });

  describe("with a release delivered before its gate (fast mode)", () => {
    /** v1.2.0-ti as a fast delivery, and the gate runs GitHub lists, newest first. */
    const delivered = async (gates: (commits: { own: string; later: string }) => string[]) => {
      const dir = await repository();
      const file = `${dir}/github/wave-1.2.0-ti.provenance.json`;
      const record = JSON.parse(readFileSync(file, "utf8"));
      writeFileSync(file, JSON.stringify({ ...record, fast: true }));
      const [own, later] = await Promise.all(
        ["v1.2.0-ti", "v1.3.0-ti"].map((tag) => git(`${dir}/repo`, "rev-parse", tag)),
      );
      writeFileSync(
        `${dir}/github/gates.txt`,
        gates({ own: own!, later: later! })
          .map((line) => `${line}\n`)
          .join(""),
      );
      return run(dir, "weekly-promotion.sh");
    };

    it("takes it once the first gate that ran on it passed", async () => {
      for (const gates of [
        ({ own }: { own: string }) => [`${own} success`],
        // The gate covers what merged meanwhile too, and a newer gate replaces a waiting one.
        ({ own, later }: { own: string; later: string }) => [
          `${later} failure`,
          `${later} success`,
          `${own} cancelled`,
        ],
      ]) {
        const result = await delivered(gates);
        assert.equal(result.status, 0, result.stderr);
        assert.equal(result.output, "version=v1.2.0-ti\n");
      }
    });

    it("leaves it out while its gate failed, is running or never covered it", async () => {
      const dir = await repository();
      const before = await git(`${dir}/repo`, "rev-parse", "v1.1.0-ti");
      for (const gates of [
        ({ own, later }: { own: string; later: string }) => [`${later} success`, `${own} failure`],
        ({ own }: { own: string }) => [`${own} running`],
        ({ own }: { own: string }) => [`${own} cancelled`],
        () => [`${before} success`],
        () => [],
      ]) {
        const result = await delivered(gates);
        assert.equal(result.status, 0, result.stderr);
        assert.equal(result.output, "");
        assert.match(result.stdout, /v1\.2\.0-ti .*gate/);
      }
    });
  });

  it("fails on a SKIP_PROMOTION_ON it can't read", async () => {
    const result = await run(await repository(), "weekly-promotion.sh", [], {
      SKIP_PROMOTION_ON: "next week",
    });
    assert.notEqual(result.status, 0);
    assert.equal(result.output, "");
  });
});

describe("promote.sh", () => {
  it("scans from the previous stable tag, then tags and starts the run with the mark", async () => {
    const dir = await repository();
    const result = await run(dir, "promote.sh", ["v1.2.0-ti", "mobile"], { WEEKLY_RUN: "77" });
    assert.equal(result.status, 0, result.stderr);
    const [from, to] = await Promise.all(
      ["v1.0.0", "v1.2.0-ti"].map((tag) => git(`${dir}/repo`, "rev-parse", tag)),
    );
    assert.equal(result.scans, `--log-opts=${from}..${to}\n`);
    assert.ok(result.tags.includes("v1.2.0"));
    assert.match(
      result.started,
      /ci\.yml .*--ref v1\.2\.0 -f app=mobile -f promoted_from=v1\.2\.0-ti -f weekly_run=77\n$/,
    );
  });

  it("sends no mark from a promotion that has none", async () => {
    const result = await run(await repository(), "promote.sh", ["v1.2.0-ti", "mobile"]);
    assert.equal(result.status, 0, result.stderr);
    assert.doesNotMatch(result.started, /weekly_run/);
  });

  it("leaves no tag and starts nothing when the scan finds a secret", async () => {
    const dir = await repository();
    writeFileSync(`${dir}/github/secret`, "");
    const result = await run(dir, "promote.sh", ["v1.2.0-ti", "mobile"]);
    assert.notEqual(result.status, 0);
    assert.match(result.stdout + result.stderr, /secret scan/);
    assert.equal(result.started, "");
    assert.ok(!result.tags.includes("v1.2.0"));
  });

  it("leaves no tag when the release's CI doesn't take the weekly mark", async () => {
    const result = await run(await repository(), "promote.sh", ["v1.1.0-ti", "mobile"], {
      WEEKLY_RUN: "77",
    });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /weekly/);
    assert.equal(result.started, "");
    assert.ok(!result.tags.includes("v1.1.0"));
  });
});
