import assert from "node:assert/strict";
import { globSync, readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

// Metro inlines every EXPO_PUBLIC_* variable into the JS bundle, which anyone can read out of
// the APK or an over-the-air update. So no workflow or action feeds one from a secret, and no app code
// reads one named like a key. Upstream keys live in the sync Worker (apps/sync/README.md).

const root = fileURLToPath(new URL("../../", import.meta.url));
const workflowsDir = join(root, ".github/workflows");

/** Every file under [dir] whose name passes [keep], skipping dependencies and build output. */
const filesUnder = (dir: string, keep: (name: string) => boolean): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      return ["node_modules", "android", "ios", "build", "dist", ".expo"].includes(entry.name)
        ? []
        : filesUnder(path, keep);
    }
    return keep(entry.name) ? [path] : [];
  });

/** Report locations only. A matching line may contain a credential. */
const locations = (file: string, source: string, pattern: RegExp): string[] =>
  source.split("\n").flatMap((line, index) => (pattern.test(line) ? [`${file}:${index + 1}`] : []));

const matching = (files: readonly string[], pattern: RegExp): string[] =>
  files.flatMap((file) => locations(relative(root, file), readFileSync(file, "utf8"), pattern));

/** Vite's renderer prefixes are distinct from Electron's MAIN_VITE_ variables. */
const credentialName =
  /\b(?:EXPO_PUBLIC_|(?:RENDERER_)?VITE_)\w*(TOKEN|KEY|SECRET|PASSWORD|CREDENTIAL)/i;
const secretSource = /\b(?:EXPO_PUBLIC_|(?:RENDERER_)?VITE_)\w*.*\bsecrets\s*(?:\.|\[)/i;

describe("inlined env", () => {
  const workflows = filesUnder(workflowsDir, (name) => /\.ya?ml$/.test(name));

  const actions = globSync(".github/actions/**/action.{yml,yaml}", { cwd: root }).map((file) =>
    join(root, file),
  );
  const definitions = [...workflows, ...actions];

  it("finds workflows and local actions", () => {
    assert.ok(workflows.some((file) => file.endsWith("ci.yml")));
    assert.ok(actions.length > 0);
  });

  it("reports only locations for dot and bracket secret references", () => {
    const source = [
      "EXPO_PUBLIC_LABEL: ${{ github.sha }}",
      "EXPO_PUBLIC_LABEL: ${{ secrets.EXAMPLE }}",
      "EXPO_PUBLIC_LABEL: ${{ secrets['EXAMPLE'] }}",
      "EXPO_PUBLIC_TOKEN: example",
      "VITE_LABEL: ${{ secrets.EXAMPLE }}",
      "RENDERER_VITE_LABEL: ${{ secrets['EXAMPLE'] }}",
      "VITE_PASSWORD: example",
      "RENDERER_VITE_API_KEY: example",
      "MAIN_VITE_CLIENT_SECRET: example",
    ].join("\n");
    assert.deepEqual(locations("action.yml", source, secretSource), [
      "action.yml:2",
      "action.yml:3",
      "action.yml:5",
      "action.yml:6",
    ]);
    assert.deepEqual(locations("action.yml", source, credentialName), [
      "action.yml:4",
      "action.yml:7",
      "action.yml:8",
    ]);
  });

  it("is never fed from a secret by a workflow or local action", () => {
    assert.deepEqual(matching(definitions, secretSource), []);
  });

  it("names no credential in a workflow, local action or build script", () => {
    const scripts = filesUnder(join(root, "scripts"), (name) => /\.(sh|ts|mjs|gradle)$/.test(name));
    const tests = (file: string) => /\.test\.\w+$/.test(file);
    assert.deepEqual(
      matching([...definitions, ...scripts.filter((f) => !tests(f))], credentialName),
      [],
    );
  });

  it("names no credential in mobile, the desktop renderer, Core or app config", () => {
    const code = (name: string) =>
      /\.(ts|tsx|js|mjs|cjs|json)$/.test(name) || name.startsWith(".env");
    const files = [
      ...filesUnder(join(root, "apps/mobile"), code),
      ...filesUnder(join(root, "apps/desktop/src/renderer"), code),
      ...globSync("apps/desktop/{.env*,electron.vite.config.ts}", { cwd: root }).map((file) =>
        join(root, file),
      ),
      ...filesUnder(join(root, "packages/core"), code),
    ];
    assert.deepEqual(matching(files, credentialName), []);
  });
});
