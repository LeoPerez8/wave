// ci: heavy (a Metro export, minutes on its own: scripts/ci/run-tests.ts keeps other heavy files off its CI shard)
import assert from "node:assert/strict";
import { test } from "node:test";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { androidModules, assertAndroidModules } from "./androidBundle.ts";

test("the module list includes every section in Metro's indexed source map", () => {
  assert.deepEqual(
    androidModules({
      sections: [
        { map: { sources: ["index.ts"] } },
        { map: { sections: [{ map: { sources: ["src/app/_layout.tsx"] } }] } },
      ],
    }),
    ["index.ts", "src/app/_layout.tsx"],
  );
});

test("Android rejects canvas modules and TypeScript web platform files on either host", () => {
  assert.doesNotThrow(() => assertAndroidModules(["src/library/sqliteDriver.ts", "index.ts"]));
  for (const file of [
    "C:\\wave\\src\\canvas\\expoShim.ts",
    "../../apps/mobile/src/canvas/kvStore.ts",
    "src/library/sqliteDriver.web.ts",
    "src/components/Screen.web.tsx",
  ])
    assert.throws(() => assertAndroidModules([file]), /Android bundle reaches/);
});

test("the Android export contains no canvas or web TypeScript modules (no SDK required)", async () => {
  const require = createRequire(import.meta.url);
  const output = mkdtempSync(path.join(tmpdir(), "wave-android-guard-"));
  try {
    await new Promise<void>((resolve, reject) => {
      const child = spawn(
        process.execPath,
        [
          require.resolve("expo/bin/cli"),
          "export",
          "--platform",
          "android",
          "--no-bytecode",
          "--source-maps",
          "--max-workers",
          "2",
          "--output-dir",
          output,
        ],
        {
          cwd: fileURLToPath(new URL("../../", import.meta.url)),
          windowsHide: true,
          env: { ...process.env, CI: "1" },
        },
      );
      let log = "";
      child.stdout.on("data", (chunk) => {
        log = (log + String(chunk)).slice(-8000);
      });
      child.stderr.on("data", (chunk) => {
        log = (log + String(chunk)).slice(-8000);
      });
      child.on("error", reject);
      child.on("exit", (code) => (code === 0 ? resolve() : reject(new Error(log))));
    });
    const maps = readdirSync(output, { recursive: true, encoding: "utf8" }).filter((file) =>
      file.endsWith(".map"),
    );
    assert.ok(maps.length > 0, "Expo must emit the Android module list");
    const modules = maps.flatMap((file) =>
      androidModules(JSON.parse(readFileSync(path.join(output, file), "utf8"))),
    );
    assert.ok(
      modules.some((file) => /src[/\\]app[/\\]/.test(file)),
      "the module list must include the app",
    );
    assertAndroidModules(modules);
  } finally {
    rmSync(output, { recursive: true, force: true });
  }
});
