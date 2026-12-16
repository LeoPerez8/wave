import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { cachedLauncherResource, launcherCacheKey } from "./launcherCache.ts";

const key = (changed = "") =>
  launcherCacheKey((path) => (path === changed ? "changed" : "original"));

test("the same palette and artwork reuse the generated resources across builds", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "wave-art-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const build = (input: string, make: () => string) =>
    cachedLauncherResource("icons", make, join(dir, input));
  assert.equal(
    build(key(), () => "original"),
    "original",
  );
  assert.equal(
    build(key(), () => assert.fail("regenerated on a hit")),
    "original",
  );
  for (const file of [
    "packages/core/src/inkPalette.ts",
    "packages/core/src/logo.ts",
    "apps/mobile/plugins/launcherIcons.ts",
    "apps/mobile/plugins/launchSplashResources.ts",
  ]) {
    assert.equal(
      build(key(file), () => file),
      file,
    );
  }
});

// Each Expo invocation loads the plugins in a new process. On a hit the
// generators must work with read access alone, even for the animated logo.
test("a fresh prebuild restores the same resources and keeps current app metadata", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "wave-prebuild-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const build = (label: string, flags: string[]) =>
    execFileSync(
      process.execPath,
      [...flags, "--disable-warning=MODULE_TYPELESS_PACKAGE_JSON", "--input-type=module", "-"],
      {
        cwd: new URL(".", import.meta.url),
        windowsHide: true,
        encoding: "utf8",
        env: { ...process.env, WAVE_LAUNCHER_CACHE: dir, APP_LABEL: label },
        input: `
 import assert from "node:assert/strict";
 import {createHash} from "node:crypto";
 import {launcherIconFiles,addLauncherAliases} from "./launcherIcons.ts";
 import {addLaunchSplashStyles, addLaunchSplashColors} from "./launchSplashResources.ts";
 import {launchLogoDrawable} from "./launchLogoDrawable.ts";
 const app = {$:{"android:label":process.env.APP_LABEL},activity:[{$:{"android:name":".MainActivity"}}]};
 addLauncherAliases({manifest:{application:[app]}});
 assert.equal(app.$["android:label"],process.env.APP_LABEL);
 const resources=[app["activity-alias"],launcherIconFiles(),launchLogoDrawable(),
 addLaunchSplashStyles({resources:{}}),addLaunchSplashColors({resources:{}},"light"),addLaunchSplashColors({resources:{}},"dark")];
 console.log(createHash("sha256").update(JSON.stringify(resources)).digest("hex"));
 `,
      },
    );
  const cold = build("first", []);
  assert.equal(build("second", ["--permission", "--allow-fs-read=*"]), cold);
});
