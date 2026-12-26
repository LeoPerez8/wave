// Git keeps a script's mode in its index, and Windows never shows it: one committed without it
// fails on CI with "Permission denied", in a scheduled run that nobody watches.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { it } from "node:test";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));

it("git has every script a workflow names as executable", () => {
  const folder = `${root}.github/workflows/`;
  const named = readdirSync(folder).flatMap(
    (file) => readFileSync(folder + file, "utf8").match(/\bscripts\/[\w./-]+\.sh\b/g) ?? [],
  );
  const scripts = [...new Set(named)];
  for (const known of ["scripts/ci/weekly-promotion.sh", "scripts/ci/date-apk.sh"])
    assert.ok(scripts.includes(known), known);
  const index = execFileSync("git", ["ls-files", "-s", "--", ...scripts], {
    cwd: root,
    encoding: "utf8",
    windowsHide: true,
  });
  const plain = index.split("\n").filter((line) => line && !line.startsWith("100755 "));
  assert.deepEqual(plain, []);
});
