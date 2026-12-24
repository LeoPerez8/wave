import assert from "node:assert/strict";
import { globSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { test } from "node:test";

// #2762: each react-native-svg shape sent a layout event as Android recorded its first frame, and
// Reanimated ran its whole update pass for each. Wave's patch drops the event, so nothing in the
// app may wait for one.

const library = dirname(createRequire(import.meta.url).resolve("react-native-svg/package.json"));
const app = join(import.meta.dirname, "..");

test("a shape sends no layout event while it is drawn", () => {
  const shape = readFileSync(
    join(library, "android/src/main/java/com/horcrux/svg/VirtualView.java"),
    "utf8",
  );
  assert.match(shape, /void setClientRect\(/, "the method that sent the event has moved");
  assert.doesNotMatch(shape, /SvgOnLayoutEvent|dispatchEvent/);
});

test("no shape in the app asks for its layout", () => {
  const files = globSync("**/*.tsx", { cwd: app });
  let shapes = 0;
  for (const file of files) {
    const source = readFileSync(join(app, file), "utf8");
    const imports = source.matchAll(/import ([^;]*?) from "react-native-svg"/g);
    for (const [, names] of imports)
      for (const [name] of names!.matchAll(/\b[A-Z]\w*/g))
        for (const [element] of source.matchAll(new RegExp(`<${name}\\b(?:=>|[^>])*>`, "g"))) {
          shapes += 1;
          assert.doesNotMatch(element, /onLayout/, `${file}: ${name}`);
        }
  }
  assert.ok(shapes > 10, `${shapes} shapes read`);
});
