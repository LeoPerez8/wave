import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { exec, git, gitEnv, slash } from "./test-repo.ts";

async function runAutofix(t: TestContext, name: string, contents: string) {
  const cwd = mkdtempSync(join(tmpdir(), "wave-format-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const write = (name: string, text: string) => writeFileSync(join(cwd, name), text);
  await git(cwd, "init", "-q");
  write("unchanged.ts", "const a=1;");
  write("pnpm-lock.yaml", "old\n");
  await git(cwd, "add", ".");
  await git(cwd, "commit", "-qm", "base");
  const base = await git(cwd, "rev-parse", "HEAD");
  write(name, contents);
  await git(cwd, "add", ".");
  await git(cwd, "commit", "-qm", "head");
  const result = await exec(
    "bash",
    [
      "-c",
      `
    pnpm() {
      if [[ "$*" == "install --no-frozen-lockfile" ]]; then
        if [ -f package.json ]; then echo new > pnpm-lock.yaml; fi
      elif [[ "$1" == fmt ]]; then node "$FORMAT" --write .
      else shift 2; node "$FORMAT" "$@"; fi
    }
    source "$FIX" .git/patch
  `,
    ],
    {
      cwd,
      env: {
        ...process.env,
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
  const patch = await runAutofix(t, "package.json", "{}\n");
  assert.match(patch, /pnpm-lock.yaml/);
  assert.match(patch, /const a = 1;/);
});
