import assert from "node:assert/strict";
import { globSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { test } from "node:test";

// #2763: expo-router normalised, sorted and compiled every route of the app again for each path it
// read. Wave's patch keeps the result per linking config and route groups, the only part of the
// current segments its sort looks at. These read the app's own routes through the installed router.

const require = createRequire(import.meta.url);
type ReadState = (path: string, options: object, segments?: string[]) => unknown;
const { getStateFromPath } = require("expo-router/build/fork/getStateFromPath.js") as {
  getStateFromPath: ReadState;
};

/** The app's routes as expo-router's linking config nests them: a layout holds its folder's. */
type Screens = Record<string, string | { path: string; screens: Screens }>;
const linkingConfig = (): { screens: Screens } => {
  const files = globSync("**/*.tsx", { cwd: join(import.meta.dirname, "../app") })
    .map((file) => file.replaceAll("\\", "/").replace(/\.tsx$/, ""))
    .filter((file) => !file.split("/").at(-1)!.startsWith("+"))
    .sort();
  const pathOf = (name: string): string =>
    name
      .split("/")
      .map((part) => part.replace(/^\[(\w+)\]$/, ":$1"))
      .map((part) => (part === "index" ? "" : part))
      .join("/");
  const layouts = files.filter((file) => file.endsWith("_layout")).map((file) => file.slice(0, -7));
  const inside = (folder: string): Screens => {
    const screens: Screens = {};
    const nested = layouts.filter(
      (layout) =>
        layout !== folder &&
        layout.startsWith(folder) &&
        !layouts.some(
          (other) =>
            other !== folder &&
            other !== layout &&
            other.startsWith(folder) &&
            layout.startsWith(other),
        ),
    );
    for (const layout of nested) {
      const name = layout.slice(folder.length, -1);
      screens[name] = { path: pathOf(name), screens: inside(layout) };
    }
    for (const file of files)
      if (
        file.startsWith(folder) &&
        !file.endsWith("_layout") &&
        !nested.some((layout) => file.startsWith(layout))
      )
        screens[file.slice(folder.length)] = pathOf(file.slice(folder.length));
    return screens;
  };
  return { screens: { __root: { path: "", screens: inside("") } } };
};

const PATHS = [
  "/",
  "/library",
  "/library/playlists",
  "/library/playlist/12",
  "/library/playlist/13?from=home",
  "/library/stats",
  "/library/album/4",
  "/settings",
  "/dj",
  "/nowhere/at/all",
];
const SEGMENTS = [
  undefined,
  [],
  ["(tabs)"],
  ["(tabs)", "library"],
  ["library", "stats"],
  ["library", "(tabs)"],
  ["library", "playlist", "[id]"],
];

test("a path reads the same from kept routes as from routes worked out for it alone", () => {
  const kept = linkingConfig();
  for (let round = 0; round < 2; round++)
    for (const segments of SEGMENTS)
      for (const path of PATHS)
        assert.deepEqual(
          getStateFromPath(path, kept, segments),
          // A config of its own has nothing kept.
          getStateFromPath(path, linkingConfig(), segments),
          `${path} from ${segments?.join("/")}`,
        );
});

test("the app's routes are worked out once for a linking config and its route groups", () => {
  let reads = 0;
  const config = new Proxy(linkingConfig(), {
    get(target, key, receiver) {
      // `getStateFromPath` itself asks for them once a read.
      if (key === "initialRouteName") reads += 1;
      return Reflect.get(target, key, receiver) as unknown;
    },
  });
  getStateFromPath("/library/playlist/1", config, ["library"]);
  const once = reads;
  assert.ok(once > 0);
  getStateFromPath("/library/playlist/2", config, ["library", "playlist"]);
  getStateFromPath("/library/stats", config, []);
  getStateFromPath("/library/stats", config);
  assert.equal(reads, once, "only route groups change how routes are sorted");
  getStateFromPath("/library/stats", config, ["(tabs)", "library"]);
  assert.equal(reads, once * 2);
});
