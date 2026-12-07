import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import { agentRuns, checkSilentProcesses, findShownProcesses } from "./silent-processes.ts";

const root = fileURLToPath(new URL("../..", import.meta.url));

describe("the repository", () => {
  it("starts every process an agent runs hidden and silent", () => {
    assert.deepEqual(checkSilentProcesses(root), []);
  });
});

describe("findShownProcesses", () => {
  const imports = 'import { execFileSync, spawn as start } from "node:child_process";\n';

  it("flags a Windows spawn without windowsHide, in every form a script starts one", () => {
    assert.deepEqual(
      findShownProcesses(
        "scripts/x.ts",
        `${imports}start("adb", ["devices"], { stdio: "inherit" });\n` +
          'execFileSync("git", ["status"]);\n',
      ),
      [
        "scripts/x.ts:2: start without windowsHide",
        "scripts/x.ts:3: execFileSync without windowsHide",
      ],
    );
    assert.deepEqual(
      findShownProcesses(
        "scripts/x.mjs",
        'import * as cp from "child_process";\ncp.spawnSync("node", []);\n',
      ),
      ["scripts/x.mjs:2: spawnSync without windowsHide"],
    );
    assert.deepEqual(
      findShownProcesses(
        "apps/mobile/scripts/x.cjs",
        'const { exec } = require("node:child_process");\nexec("dir");\n',
      ),
      ["apps/mobile/scripts/x.cjs:2: exec without windowsHide"],
    );
    assert.deepEqual(
      findShownProcesses(
        "scripts/x.ts",
        'import { execFile } from "node:child_process";\nimport { promisify } from "node:util";\n' +
          'const run = promisify(execFile);\nawait run("git", ["log"], { cwd: "." });\n',
      ),
      ["scripts/x.ts:4: run without windowsHide"],
    );
  });

  it("passes a spawn that hides its window, and other functions named exec", () => {
    assert.deepEqual(
      findShownProcesses(
        "scripts/x.ts",
        `${imports}start("adb", [], { windowsHide: true });\n` +
          'execFileSync("git", ["log"], { ...options, windowsHide: true });\n' +
          "/x/.exec(text);\ndb.exec(sql);\n",
      ),
      [],
    );
  });

  it("flags Start-Process without -WindowStyle Hidden and cmd's start without /b", () => {
    assert.deepEqual(
      findShownProcesses("scripts/x.sh", 'powershell -Command "Start-Process notepad"\n'),
      ["scripts/x.sh:1: Start-Process without -WindowStyle Hidden"],
    );
    assert.deepEqual(findShownProcesses("scripts/x.ps1", "Start-Process -FilePath adb.exe\n"), [
      "scripts/x.ps1:1: Start-Process without -WindowStyle Hidden",
    ]);
    assert.deepEqual(
      findShownProcesses("scripts/x.ts", 'const command = "Start-Process -FilePath emulator";\n'),
      ["scripts/x.ts:1: Start-Process without -WindowStyle Hidden"],
    );
    assert.deepEqual(findShownProcesses("scripts/x.cmd", "cmd /c start server.exe\n"), [
      "scripts/x.cmd:1: cmd /c start without /b",
    ]);
    assert.deepEqual(
      findShownProcesses(
        "scripts/x.ps1",
        "# Start-Process shows a window unless hidden\n" +
          "Start-Process -WindowStyle Hidden -FilePath adb.exe\ncmd /c start /b server.exe\n",
      ),
      [],
    );
    assert.deepEqual(
      findShownProcesses("scripts/x.ts", "// Start-Process leaves it running\nconst a = 1;\n"),
      [],
    );
  });

  it("flags a browser launched with a window", () => {
    assert.deepEqual(
      findShownProcesses(
        "apps/mobile/scripts/x.ts",
        "await chromium.launch({ headless: false });\n",
      ),
      ["apps/mobile/scripts/x.ts:1: browser launched with headless: false"],
    );
    assert.deepEqual(
      findShownProcesses("apps/mobile/scripts/x.ts", "await chromium.launch();\n"),
      [],
    );
  });

  it("flags an emulator boot with a window, or with sound it doesn't mute", () => {
    assert.deepEqual(findShownProcesses("scripts/x.sh", "emulator -avd wave -port 5560\n"), [
      "scripts/x.sh:1: emulator boot without -no-window and -no-audio or the mixer mute",
    ]);
    assert.deepEqual(
      findShownProcesses("scripts/x.sh", "emulator -avd wave -no-window -no-audio\n"),
      [],
    );
    assert.deepEqual(
      findShownProcesses(
        "scripts/perf/x.ts",
        'const args = ["-avd", avd, "-no-window"];\nconst mute = "mute-emulators.ps1";\n',
      ),
      [],
    );
  });

  it("leaves the apps' own code alone, but not their tests and scripts", () => {
    const spawned = `${imports}start("installer.exe", []);\n`;
    assert.deepEqual(findShownProcesses("apps/desktop/src/main/updater.ts", spawned), []);
    assert.equal(agentRuns("apps/desktop/src/main/updater.ts"), false);
    assert.equal(agentRuns("apps/desktop/src/main/updater.test.ts"), true);
    assert.equal(agentRuns("apps/desktop/e2e/smoke.spec.ts"), true);
    assert.equal(agentRuns("apps/desktop/scripts/build-native.ts"), true);
    assert.equal(agentRuns("packages/core/src/queue.ts"), false);
    assert.equal(agentRuns("scripts/perf/mute-emulators.ps1"), true);
    assert.equal(agentRuns("docs/agents/emulator-checks.md"), false);
  });
});
