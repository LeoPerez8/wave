import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { createRequire } from "node:module";
import { join } from "node:path";
import { test } from "node:test";
const { writeGalleryManifest } = createRequire(import.meta.url)("./galleryManifest.cjs");

test("the gallery JSON follows the registry without loading app code", () => {
  const directory = mkdtempSync(join(tmpdir(), "wave-gallery-"));
  try {
    const registry = join(directory, "scenarios.tsx");
    const destination = join(directory, "public", "scenarios.json");
    writeFileSync(
      registry,
      `
      import "an-app-module-that-cannot-run-in-node";
      export const CANVAS_SCENARIOS: readonly CanvasScenario[] = [
        { name: "song-card-open", shows: "A song's card.", route: "/library/songs",
          target: "plain-song", open: () => { const nested = { name: "ignore-me" }; } },
        { name: "search-field", shows: "Search's field.", route: "/search",
          target: null, open: async () => <View /> },
      ];
    `,
    );
    writeGalleryManifest({ registry, destination });
    const manifest = JSON.parse(readFileSync(destination, "utf8"));
    assert.deepEqual(manifest.scenarios, [
      { name: "song-card-open", shows: "A song's card.", route: "/library/songs" },
      { name: "search-field", shows: "Search's field.", route: "/search" },
    ]);
    assert.equal(manifest.devices.s24plus.width, 384);
    assert.equal(manifest.devices.xiaomi.height, 800);
    assert.equal(manifest.defaults.lang, "pt-BR");

    writeFileSync(
      registry,
      `export const CANVAS_SCENARIOS = [
      { name: "settings", shows: "Settings.", route: "/settings", open: () => {} }
    ];`,
    );
    writeGalleryManifest({ registry, destination });
    assert.deepEqual(JSON.parse(readFileSync(destination, "utf8")).scenarios, [
      { name: "settings", shows: "Settings.", route: "/settings" },
    ]);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("an incomplete registry reports an error instead of publishing a partial gallery", () => {
  const directory = mkdtempSync(join(tmpdir(), "wave-gallery-"));
  try {
    const registry = join(directory, "scenarios.tsx");
    writeFileSync(
      registry,
      `export const CANVAS_SCENARIOS = [
      { name: "search-field", shows: "Search.", route: "/search" }
    `,
    );
    assert.throws(
      () => writeGalleryManifest({ registry, destination: join(directory, "scenarios.json") }),
      /syntax/i,
    );
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
