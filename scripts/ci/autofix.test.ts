import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { cleanGitEnv, exec, git, gitEnv, slash } from "./test-repo.ts";

const fmtScript = "prettier --write .";

/** Runs autofix in a shallow clone of a PR branch that changed `name`, against `base`'s tip. */
async function runAutofix(
  t: TestContext,
  name: string,
  contents: string,
  { fmt = fmtScript, baseMoved = false } = {},
) {
  const dir = mkdtempSync(join(tmpdir(), "wave-format-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const origin = join(dir, "origin");
  const cwd = join(dir, "pr");
  const write = (name: string, text: string) => writeFileSync(join(origin, name), text);
  const commit = async (message: string) => {
    await git(origin, "add", ".");
    await git(origin, "commit", "-qm", message);
  };
  await git(dir, "init", "-q", "-b", "base", origin);
  write("package.json", JSON.stringify({ scripts: { fmt } }));
  write("unchanged.ts", "const a=1;");
  write("pnpm-lock.yaml", "old\n");
  await commit("base");
  await git(origin, "checkout", "-qb", "pr");
  write(name, contents);
  await commit("head");
  if (baseMoved) {
    // The base moves on after the PR branched, as every release does to a manifest.
    await git(origin, "checkout", "-q", "base");
    write("package.json", JSON.stringify({ scripts: { fmt }, version: "2" }));
    await commit("release");
    await git(origin, "checkout", "-q", "pr");
  }
  const base = await git(origin, "rev-parse", "base");
  await git(dir, "clone", "-q", "--depth=1", "--branch=pr", pathToFileURL(origin).href, cwd);
  const result = await exec(
    "bash",
    [
      "-c",
      `
    pnpm() {
      if [[ "$*" == "install --no-frozen-lockfile" ]]; then
        if grep -q dependencies package.json; then echo new > pnpm-lock.yaml; fi
      elif [[ "$1" == fmt ]]; then node "$FORMAT" --write .
      else shift 2; node "$FORMAT" "$@"; fi
    }
    source "$FIX" .git/patch
  `,
    ],
    {
      cwd,
      env: {
        ...cleanGitEnv(),
        ...gitEnv,
        BASE_SHA: base,
        GITHUB_OUTPUT: ".git/output",
        FORMAT: slash(fileURLToPath(import.meta.resolve("prettier/bin/prettier.cjs"))),
        FIX: slash(fileURLToPath(new URL("./autofix.sh", import.meta.url))),
      },
    },
  );
  assert.equal(result.status, 0, result.stderr);
  return readFileSync(join(cwd, ".git/patch"), "utf8");
}

test("clean source changes need no patch", async (t) => {
  assert.equal(await runAutofix(t, "new.ts", "const b = 2;\n"), "");
});

test("autofix formats changed sources with literal route names", async (t) => {
  const patch = await runAutofix(t, "artist [id].tsx", "const b=2;");
  assert.match(patch, /const b = 2;/);
  assert.doesNotMatch(patch, /unchanged.ts/);
});

test("a manifest change preserves both full formatting and lockfile updates", async (t) => {
  const patch = await runAutofix(
    t,
    "package.json",
    JSON.stringify({ scripts: { fmt: fmtScript }, dependencies: {} }),
  );
  assert.match(patch, /pnpm-lock.yaml/);
  assert.match(patch, /const a = 1;/);
});

test("the base's own changes since the PR branched don't widen the formatting", async (t) => {
  const patch = await runAutofix(t, "new.ts", "const b=2;", { baseMoved: true });
  assert.match(patch, /const b = 2;/);
  assert.doesNotMatch(patch, /unchanged.ts/);
});

test("changed files are formatted with the command `pnpm fmt` runs", async (t) => {
  const patch = await runAutofix(t, "new.ts", "const b='2';", {
    fmt: "prettier --single-quote --write .",
  });
  assert.match(patch, /const b = '2';/);
});

test("a fmt script that doesn't format the whole repo formats everything", async (t) => {
  const patch = await runAutofix(t, "new.ts", "const b=2;", { fmt: "prettier --write src" });
  assert.match(patch, /const a = 1;/);
});
