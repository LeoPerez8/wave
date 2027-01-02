import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { isolatedArm, withReplacements, checkNativeBase } from "./isolation.ts";

test("a JS-only re-bundle rejects a different native download source or application revision", () => {
  const load = isolatedArm("combined", "download");
  const plain = isolatedArm("combined", "timing");
  const base = { ...load, commit: "head" };
  assert.doesNotThrow(() => checkNativeBase(base, "head", isolatedArm("old-dates", "download")));
  assert.throws(() => checkNativeBase(base, "head", plain), /native/);
  assert.throws(() => checkNativeBase(base, "other", load), /revision/);
  assert.doesNotThrow(() =>
    checkNativeBase({ ...plain, commit: "head" }, "head", isolatedArm("library", "stall")),
  );
});

test("Library changes only the column, and the two shelves can be switched separately", () => {
  const tabs = isolatedArm("tabs");
  const library = isolatedArm("library");
  assert.deepEqual(tabs.env, library.env);
  assert.deepEqual(
    tabs.sources.map((s) => s.path),
    ["apps/mobile/src/chrome/tabScreens.tsx"],
  );
  assert.deepEqual(library.sources, []);
  assert.deepEqual(isolatedArm("react").sources, tabs.sources);
  assert.equal(isolatedArm("react").env.EXPO_PUBLIC_WAVE_TABS, "js-switch");
  assert.equal(isolatedArm("shows").sources.at(-1)?.path, "apps/mobile/src/home/HomeSection.tsx");
  assert.equal(isolatedArm("magic").sources.at(-1)?.path, "apps/mobile/src/app/(tabs)/index.tsx");
  assert.deepEqual(isolatedArm("detail").sources, tabs.sources);
  assert.equal(
    isolatedArm("list").sources.at(-1)?.path,
    "apps/mobile/src/library/PlaylistItems.tsx",
  );
  assert.throws(() => isolatedArm("unknown"), /Unknown arm/);
});

test("the speed log's arms differ from combined only in the log (#3390)", () => {
  const { env, sources } = isolatedArm("combined");
  assert.equal(env.EXPO_PUBLIC_WAVE_SPEED_LOG, "new");
  for (const mode of ["off", "today"]) {
    const arm = isolatedArm(`log-${mode}`);
    assert.deepEqual(arm.env, { ...env, EXPO_PUBLIC_WAVE_SPEED_LOG: mode });
    assert.deepEqual(arm.sources, sources);
  }
});

test("a failed bundle restores originals byte for byte and preserves concurrent edits", () => {
  const dir = mkdtempSync(join(tmpdir(), "wave-arm-"));
  try {
    const path = join(dir, "source");
    writeFileSync(path, "orig\r\n");
    const replacement = { path, before: "orig\r\n", after: "new" };
    assert.throws(
      () =>
        withReplacements([replacement], () => {
          assert.equal(readFileSync(path, "utf8"), "new");
          throw new Error("bundle failed");
        }),
      /bundle failed/,
    );
    assert.equal(readFileSync(path, "utf8"), "orig\r\n");
    assert.throws(
      () => withReplacements([replacement], () => writeFileSync(path, "edited")),
      /changed/,
    );
    assert.equal(readFileSync(path, "utf8"), "edited");
    writeFileSync(path, "orig\r\n");
    const failure = new Error("bundle failed");
    assert.throws(
      () =>
        withReplacements([replacement], () => {
          writeFileSync(path, "edited again");
          throw failure;
        }),
      (error: unknown) =>
        error instanceof AggregateError &&
        error.errors[0] === failure &&
        /changed during build, inspect .*source/.test(error.message),
    );
    assert.equal(readFileSync(path, "utf8"), "edited again");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
