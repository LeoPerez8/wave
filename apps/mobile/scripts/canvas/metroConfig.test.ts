import assert from "node:assert/strict";
import { test } from "node:test";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const config = fileURLToPath(new URL("../../metro.config.js", import.meta.url));

/** The canvas scripts a fresh Node process loads with Metro's config under this environment. */
const canvasScriptsLoaded = (env: NodeJS.ProcessEnv): string[] =>
  JSON.parse(
    execFileSync(
      process.execPath,
      [
        "--disable-warning=MODULE_TYPELESS_PACKAGE_JSON",
        "-e",
        `require(${JSON.stringify(config)});
         const files = Object.keys(require.cache).map((file) => file.replaceAll("\\\\", "/"));
         console.log(JSON.stringify(files.filter((file) => file.includes("/scripts/canvas/"))));`,
      ],
      { env, encoding: "utf8", windowsHide: true },
    ),
  );

test("Metro outside the canvas, Android bundling included, loads no canvas script", () => {
  const { WAVE_CANVAS: _, ...env } = process.env;
  assert.deepEqual(canvasScriptsLoaded(env), []);
});

test("the canvas's Metro serves artwork through its proxy", () => {
  const loaded = canvasScriptsLoaded({ ...process.env, WAVE_CANVAS: "1" });
  assert.ok(
    loaded.some((file) => file.endsWith("/scripts/canvas/artworkProxy.ts")),
    loaded.join("\n"),
  );
});
