import assert from "node:assert/strict";
import { mkdtempSync, rmSync, readdirSync } from "node:fs";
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

test("prebuild restores icons, alias declarations and splash styles with fresh app metadata", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "wave-prebuild-"));
  const previous = process.env.WAVE_LAUNCHER_CACHE;
  process.env.WAVE_LAUNCHER_CACHE = dir;
  t.after(() => {
    if (previous === undefined) delete process.env.WAVE_LAUNCHER_CACHE;
    else process.env.WAVE_LAUNCHER_CACHE = previous;
    rmSync(dir, { recursive: true, force: true });
  });
  const { launcherIconFiles, addLauncherAliases } = await import("./launcherIcons.ts");
  const { addLaunchSplashStyles } = await import("./launchSplashResources.ts");
  const generate = (label: string) => {
    const manifest = {
      manifest: {
        $: { "xmlns:android": "http://schemas.android.com/apk/res/android" },
        queries: [],
        application: [
          {
            $: {
              "android:label": label,
              "android:name": ".MainApplication",
              "android:icon": "@mipmap/ic_launcher",
            },
            activity: [
              {
                $: { "android:name": ".MainActivity", "android:launchMode": "singleTask" as const },
              },
            ],
          },
        ],
      },
    };
    const app = addLauncherAliases(manifest).manifest.application![0]!;
    return {
      label: app.$["android:label"],
      aliases: app["activity-alias"],
      icons: launcherIconFiles(),
      styles: addLaunchSplashStyles({ resources: {} }),
    };
  };
  const cold = generate("first");
  assert.equal(cold.aliases?.length, 4096);
  assert.equal(cold.styles.resources.style?.length, 4095);
  assert.equal(readdirSync(dir).length, 3);
  const warm = generate("second");
  assert.deepEqual(warm, { ...cold, label: "second" });
});
