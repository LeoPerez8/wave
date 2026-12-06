import assert from "node:assert/strict";
import { test } from "node:test";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";

const require = createRequire(import.meta.url);

test("the canvas stand-ins list every synchronous native method", () => {
  const { syncMethods } = require("./nativeMethods.cjs") as { syncMethods: () => string[] };
  const committed = JSON.parse(
    readFileSync(new URL("../../src/canvas/syncMethods.json", import.meta.url), "utf8"),
  ) as string[];
  assert.deepEqual(committed, syncMethods(), "run `pnpm --filter mobile canvas:native-methods`");
});
