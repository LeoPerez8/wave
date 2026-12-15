import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { describe, it } from "node:test";
import { apkCacheKey, assetManifest, hermesFlags, planApkBuild } from "./repack.ts";

// A directory holding `files` (path → contents).
const tree = (files: Record<string, string>): string => {
  const root = mkdtempSync(join(tmpdir(), "wave-repack-"));
  for (const [path, contents] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), contents);
  }
  return root;
};

// An app folder after prebuild: sources, image assets and the generated android project.
const app = (files: Record<string, string> = {}) => {
  const appFiles = {
    "src/app/index.tsx": "export default () => null;",
    "assets/icon.png": "icon",
    "package.json": '{"dependencies":{"expo-constants":"~58.0.10"}}',
    "android/app/build.gradle": "react {}",
    "android/app/src/main/AndroidManifest.xml": "<manifest/>",
    ...files,
  };
  const root = tree({
    ".github/workflows/android.yml":
      "run: ./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a",
    "scripts/ci/prebuilt-bundle.gradle": "// verify the bundle handoff",
    "scripts/ci/bundle.sh": "pnpm exec expo export --platform android",
    ...Object.fromEntries(
      Object.entries(appFiles).map(([path, contents]) => [`apps/mobile/${path}`, contents]),
    ),
  });
  return join(root, "apps/mobile");
};

// Metro's assets folder (Android resources) for a bundle.
const metro = (files: Record<string, string> = { "drawable-mdpi/src_assets_cover.png": "cover" }) =>
  assetManifest(tree(files));

const key = (appDir: string, fingerprint = "f1", metroAssets = metro()) =>
  apkCacheKey({ fingerprint, appDir, metroAssets });

describe("planApkBuild", () => {
  it("never repacks for a pull request, which builds no APK", () => {
    const pr = { event: "pull_request", ref: "refs/pull/7/merge", release: false, kept: true };
    assert.deepEqual(planApkBuild(pr), {
      build: "full",
      reason: "Only pushes to main and -ti tags repack.",
    });
  });

  it("always builds a stable release tag in full", () => {
    const tag = { event: "push", ref: "refs/tags/v0.5.0", release: true, kept: true };
    assert.deepEqual(planApkBuild(tag), {
      build: "full",
      reason: "Stable release tags always build in full.",
    });
  });

  it("always builds a promotion in full", () => {
    const tag = { event: "workflow_dispatch", ref: "refs/tags/v0.5.0", release: true, kept: true };
    assert.equal(planApkBuild(tag).build, "full");
  });

  for (const ref of ["refs/heads/main", "refs/tags/v0.5.1-ti"]) {
    it(`repacks a compatible test build on ${ref}`, () => {
      const run = { event: "push", ref, release: ref.startsWith("refs/tags/"), kept: true };
      assert.equal(planApkBuild(run).build, "repack");
      assert.equal(planApkBuild({ ...run, kept: false }).build, "full");
    });
  }

  it("doesn't let an unrelated tag or branch use the fast path", () => {
    for (const ref of [
      "refs/heads/ti",
      "refs/heads/experiment",
      "refs/tags/v0.5.1-beta",
      "refs/tags/ti",
    ]) {
      assert.equal(planApkBuild({ event: "push", ref, release: false, kept: true }).build, "full");
    }
  });

  it("doesn't repack unrelated manual runs", () => {
    for (const ref of ["refs/heads/x", "refs/heads/main"]) {
      const other = { event: "workflow_dispatch", ref, release: false, kept: true };
      assert.equal(planApkBuild(other).build, "full");
    }
  });
});

describe("apkCacheKey", () => {
  // Builds kept before then are signed with the public debug key and keep it beside them.
  it("starts over from the release key's first build, so no older kept build repacks", () => {
    assert.match(key(app()), /^apk-v2-[a-f0-9]{64}$/);
  });

  it("changes when CI builds another native architecture", () => {
    const dir = app();
    const previous = key(dir);
    writeFileSync(
      resolve(dir, "../../.github/workflows/android.yml"),
      "run: ./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a,x86_64",
    );
    assert.notEqual(key(dir), previous);
  });

  it("changes when a native build script changes", () => {
    const dir = app();
    const previous = key(dir);
    writeFileSync(
      resolve(dir, "../../scripts/ci/prebuilt-bundle.gradle"),
      "// a different handoff",
    );
    assert.notEqual(key(dir), previous);
  });

  // A pnpm patch can change a native module's sources, which Expo's fingerprint doesn't see.
  it("changes when a dependency patch changes", () => {
    const dir = app();
    const previous = key(dir);
    const patch = resolve(dir, "../../patches/expo-updates@58.0.20.patch");
    mkdirSync(dirname(patch), { recursive: true });
    writeFileSync(patch, "+ val identityRequestHeaders");
    const added = key(dir);
    assert.notEqual(added, previous);
    writeFileSync(patch, "+ val identityRequestHeaders: Map<String, String>");
    assert.notEqual(key(dir), added);
  });

  it("changes when the Kotlin the phone shares with the desktop changes", () => {
    const dir = app();
    const shared = resolve(dir, "../../packages/kotlin-shared/src/main/kotlin/YtClient.kt");
    mkdirSync(dirname(shared), { recursive: true });
    writeFileSync(shared, "class YtClient");
    const previous = key(dir);
    writeFileSync(shared, "class YtClient(val platform: YtPlatform)");
    assert.notEqual(key(dir), previous);
  });

  it("doesn't change when only the desktop's JVM entry point in the shared Kotlin changes", () => {
    const dir = app();
    const shared = resolve(dir, "../../packages/kotlin-shared");
    const entry = join(shared, "stdio/src/main/kotlin/WaveDesktop.kt");
    mkdirSync(dirname(entry), { recursive: true });
    writeFileSync(join(shared, "build.gradle.kts"), "plugins {}");
    writeFileSync(entry, "fun main() {}");
    const previous = key(dir);
    writeFileSync(entry, "fun main() { serve() }");
    writeFileSync(join(shared, "stdio/build.gradle.kts"), "plugins {}");
    assert.equal(key(dir), previous);
    // A package of the shared code with the same name still counts.
    const named = join(shared, "src/main/kotlin/stdio/Lines.kt");
    mkdirSync(dirname(named), { recursive: true });
    writeFileSync(named, "class Lines");
    assert.notEqual(key(dir), previous);
  });

  it("ignores build output in the shared Kotlin", () => {
    const dir = app();
    const shared = resolve(dir, "../../packages/kotlin-shared");
    mkdirSync(join(shared, "build/libs"), { recursive: true });
    writeFileSync(join(shared, "build.gradle.kts"), "plugins {}");
    const previous = key(dir);
    writeFileSync(join(shared, "build/libs/kotlin-shared.jar"), "jar");
    mkdirSync(join(shared, ".gradle"), { recursive: true });
    writeFileSync(join(shared, ".gradle/file-system.probe"), "probe");
    assert.equal(key(dir), previous);
  });

  it("doesn't change when only JS or TS changes", () => {
    const before = app();
    const after = app({
      "src/app/index.tsx": "export default () => 'changed';",
      "src/new.ts": "export {};",
    });
    assert.equal(key(after), key(before));
  });

  it("changes with Expo's native fingerprint", () => {
    const dir = app();
    assert.notEqual(key(dir, "f2"), key(dir, "f1"));
  });

  // ti releases a new version on every app push, and a repack writes it into the APK.
  it("doesn't change with the app's version", () => {
    const at = (version: string, code: number) =>
      app({
        "package.json": `{"version":"${version}","dependencies":{"expo-constants":"~58.0.10"}}`,
        "android/app/build.gradle": `android {\n    defaultConfig {\n        versionCode ${code}\n        versionName "${version}"\n    }\n}\nreact {}`,
      });
    assert.equal(key(at("0.5.5-ti", 505)), key(at("0.5.4-ti", 504)));
  });

  it("changes when the app declares another native dependency version", () => {
    const changed = app({
      "package.json": '{"dependencies":{"expo-constants":"~58.0.11"}}',
    });
    assert.notEqual(key(changed), key(app()));
  });

  // What config plugins generate, including files they import that the fingerprint misses.
  for (const [path, contents] of [
    ["android/app/build.gradle", 'react { hermesFlags = ["-O"] }'],
    ["android/app/src/main/res/drawable/ic_launcher_teal_coral_foreground.xml", "<vector/>"],
    ["android/gradle.properties", "org.gradle.caching=true"],
  ] as const) {
    it(`changes when prebuild generates a different ${path}`, () => {
      assert.notEqual(key(app({ [path]: contents })), key(app()));
    });
  }

  it("ignores build output and tool state in the generated project", () => {
    const built = app({
      "android/app/build/outputs/apk/release/app-release.apk": "apk",
      "android/.gradle/8.14/checksums.bin": "x",
      "android/app/.cxx/RelWithDebInfo/build.ninja": "x",
    });
    assert.equal(key(built), key(app()));
  });

  // A JS-only change can make Metro emit another resource, such as an image from a package.
  // Those are compiled into the APK, so they need a full build kept under its own key.
  it("changes when Metro emits another asset", () => {
    const dir = app();
    const withIcon = metro({
      "drawable-mdpi/src_assets_cover.png": "cover",
      "drawable-mdpi/node_modules_exporouter_assets_error.png": "error",
    });
    assert.notEqual(key(dir, "f1", withIcon), key(dir));
  });

  it("changes when an asset Metro emits changes", () => {
    const dir = app();
    const redrawn = metro({ "drawable-mdpi/src_assets_cover.png": "redrawn" });
    assert.notEqual(key(dir, "f1", redrawn), key(dir));
  });

  it("ignores images in node_modules", () => {
    assert.equal(key(app({ "node_modules/expo-router/assets/error.png": "x" })), key(app()));
  });

  for (const path of [
    "assets/icon.png",
    "src/components/cover.webp",
    "assets/new.jpg",
    "assets/new.avif",
    "assets/new.svg",
  ]) {
    it(`changes when the image asset ${path} changes`, () => {
      assert.notEqual(key(app({ [path]: "new pixels" })), key(app()));
    });
  }
});

// The repack compiles the bundle with the flags the full build would use.
describe("hermesFlags", () => {
  it("reads the flags prebuild set in the react block", () => {
    const gradle = 'react {\n    hermesFlags = ["-O"]\n    bundleCommand = "export:embed"\n}';
    assert.deepEqual(hermesFlags(gradle), ["-O"]);
  });

  it("reads several flags", () => {
    const gradle = "react {\n  hermesFlags = ['-O', '-output-source-map']\n}";
    assert.deepEqual(hermesFlags(gradle), ["-O", "-output-source-map"]);
  });

  it("falls back to React Native's default when none are set", () => {
    const gradle = 'react {\n    // hermesFlags = ["-O", "-output-source-map"]\n}';
    assert.deepEqual(hermesFlags(gradle), ["-O", "-output-source-map"]);
  });
});
