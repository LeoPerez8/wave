import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { exec } from "./test-repo.ts";
import { fixtureShellPath } from "./test-shell.ts";

describe("the shell for CI fixtures", () => {
  it("chooses Git Bash from the Git installation even when WSL bash is first on PATH", () => {
    const gitBin = "C:\\Program Files\\Git\\cmd";
    const gitBash = "C:\\Program Files\\Git\\bin\\bash.exe";
    assert.equal(
      fixtureShellPath(
        "win32",
        { PATH: `C:\\Windows\\System32;${gitBin}` },
        (path) => path.toLowerCase() === gitBash.toLowerCase(),
      ),
      gitBash,
    );
  });

  it("explains how to install Git Bash when it cannot be found", () => {
    assert.throws(
      () => fixtureShellPath("win32", { PATH: "C:\\Windows\\System32" }, () => false),
      /Git Bash was not found.*Git for Windows/i,
    );
  });

  it("uses bash from PATH unchanged on Linux", () => {
    assert.equal(
      fixtureShellPath("linux", { PATH: "/usr/bin" }, () => false),
      "bash",
    );
  });

  it("runs fixture commands from workspace paths with spaces and preserves their exit status", async () => {
    const root = mkdtempSync(join(tmpdir(), "wave fixture shell "));
    try {
      const passed = await exec("bash", ["-c", "printf fixture-ok"], { cwd: root });
      assert.deepEqual(passed, { status: 0, stdout: "fixture-ok", stderr: "" });

      const failed = await exec("bash", ["-c", "printf fixture-error >&2; exit 23"], {
        cwd: root,
      });
      assert.equal(failed.status, 23);
      assert.equal(failed.stderr, "fixture-error");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
