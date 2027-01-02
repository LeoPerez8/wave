// bump-version.sh against a GitHub that, like main's rule, takes only a commit marked as checked.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it, type TestContext } from "node:test";
import { fixtureArguments, fixtureShell } from "./test-shell.ts";

const MANIFEST = "apps/mobile/package.json";
// A git hook sets GIT_DIR and others, which would lead these commands to the real repository.
const clean = Object.fromEntries(
  Object.entries(process.env).filter(([name]) => !/^GIT_/i.test(name)),
);

/** Releases a change to the phone, at v1.2.3-ti before it. GitHub first fails to mark it [failures] times. */
const release = (t: TestContext, { failures = 0 } = {}) => {
  const dir = mkdtempSync(join(tmpdir(), "wave-bump-"));
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
  const github = join(dir, "github").replaceAll("\\", "/");
  const checkout = join(dir, "checkout");
  const marked = join(dir, "marked").replaceAll("\\", "/");
  const git = (cwd: string, ...args: string[]): string =>
    execFileSync("git", args, { cwd, encoding: "utf8", env: clean, windowsHide: true }).trim();

  git(dir, "init", "-q", "--bare", "-b", "main", github);
  git(dir, "init", "-q", "-b", "main", checkout);
  cpSync(import.meta.dirname, join(checkout, "scripts", "ci"), { recursive: true });
  mkdirSync(join(checkout, "apps/mobile/src"), { recursive: true });
  writeFileSync(join(checkout, MANIFEST), '{\n  "name": "wave",\n  "version": "1.2.3-ti"\n}\n');
  git(checkout, "config", "core.autocrlf", "false");
  git(checkout, "remote", "add", "origin", github);
  git(checkout, "add", "-A");
  git(
    checkout,
    "-c",
    "user.name=Somebody",
    "-c",
    "user.email=somebody@example.com",
    "commit",
    "-qm",
    "Start",
  );
  git(checkout, "tag", "v1.2.3-ti");
  writeFileSync(join(checkout, "apps/mobile/src/app.ts"), "export const app = 1;\n");
  git(checkout, "add", "-A");
  git(
    checkout,
    "-c",
    "user.name=Somebody",
    "-c",
    "user.email=somebody@example.com",
    "commit",
    "-qm",
    "Change the phone",
  );
  git(checkout, "push", "-q", "origin", "main", "--tags");
  const before = git(github, "rev-parse", "main");

  writeFileSync(marked, "");
  const hook = join(github, "hooks", "update");
  writeFileSync(
    hook,
    `#!/bin/sh\n[ "$1" != refs/heads/main ] || grep -qx "$3" "${marked}" || { echo 'Required status check "PR checks" is expected' >&2; exit 1; }\n`,
  );
  chmodSync(hook, 0o755);
  writeFileSync(
    join(dir, "gh"),
    `#!/bin/sh
case "$*" in
  *statuses/*)
    echo try >> "${marked}.tries"
    [ "$(wc -l < "${marked}.tries")" -gt ${failures} ] || { echo 'HTTP 502' >&2; exit 1; }
    for each in "$@"; do case "$each" in */statuses/*) sha="\${each##*/}" ;; esac; done
    git -C "${github}" cat-file -e "$sha" || exit 1
    case "$*" in *"state=success"*"context=PR checks"*) echo "$sha" >> "${marked}" ;; esac ;;
esac
`,
  );
  chmodSync(join(dir, "gh"), 0o755);
  writeFileSync(join(dir, "sleep"), "#!/bin/sh\n");
  chmodSync(join(dir, "sleep"), 0o755);
  const output = join(dir, "output");
  const ran = spawnSync(
    fixtureShell(),
    fixtureArguments(dir, join(checkout, "scripts/ci/bump-version.sh"), "main"),
    {
      encoding: "utf8",
      windowsHide: true,
      env: {
        ...clean,
        GITHUB_OUTPUT: output,
        GITHUB_REPOSITORY: "o/r",
        GITHUB_RUN_ID: "7",
        GH_TOKEN: "none",
      },
    },
  );
  return {
    status: ran.status,
    said: ran.stdout + ran.stderr,
    output: existsSync(output) ? readFileSync(output, "utf8") : "",
    before,
    main: git(github, "rev-parse", "main"),
    branches: git(github, "branch", "--format=%(refname:short)"),
    tags: git(github, "tag", "--points-at", "main"),
    version: git(github, "show", `main:${MANIFEST}`),
  };
};

it("marks the bump as checked before main takes it, and leaves only main", (t) => {
  const { status, said, output, main, before, branches, tags, version } = release(t, {
    failures: 1,
  });
  assert.equal(status, 0, said);
  assert.notEqual(main, before);
  assert.equal(tags, "v1.2.4-ti");
  assert.match(version, /"version": "1\.2\.4-ti"/);
  assert.equal(output, `tag=v1.2.4-ti\nsha=${main}\n`);
  assert.equal(branches, "main");
});

it("releases nothing when the bump can't be marked and main asks for it", (t) => {
  const { status, said, main, before, branches, tags } = release(t, { failures: 9 });
  assert.equal(status, 1, said);
  assert.match(said, /Couldn't mark the version bump/);
  assert.match(said, /was rejected/);
  assert.equal(main, before);
  assert.equal(tags, "");
  assert.equal(branches, "main");
});
