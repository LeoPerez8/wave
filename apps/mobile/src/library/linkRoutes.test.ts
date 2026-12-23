/// <reference types="node" />
import assert from "node:assert/strict";
import { globSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

// The stack expo-router starts with from a link, read by its own route tree and path parser over
// src/app. The pages aren't loaded: their settings are read from their source.

const require = createRequire(import.meta.url);
const { getRoutes } = require("expo-router/build/getRoutes") as {
  getRoutes: (context: unknown, options: object) => unknown;
};
const { getNavigationConfig } = require("expo-router/build/getLinkingConfig") as {
  getNavigationConfig: (routes: unknown, metaOnly: boolean, options: object) => object;
};
const { getStateFromPath } = require("expo-router/build/fork/getStateFromPath") as {
  getStateFromPath: (path: string, config: object) => State | undefined;
};
interface State {
  readonly routes: readonly { readonly name: string; readonly state?: State }[];
}

const app = fileURLToPath(new URL("../app/", import.meta.url));
const files = globSync("**/*.tsx", { cwd: app }).map((file) => `./${file.replaceAll("\\", "/")}`);
const context = Object.assign(
  (file: string) => {
    const settings = /export const unstable_settings = \{ (\w+): "([^"]+)" \}/.exec(
      readFileSync(app + file.slice(2), "utf8"),
    );
    return {
      default: () => null,
      ...(settings && { unstable_settings: { [settings[1]!]: settings[2] } }),
    };
  },
  { keys: () => files, resolve: (file: string) => file, id: "app" },
);
const generated = { sitemap: false, notFound: true };
const config = getNavigationConfig(
  getRoutes(context, { ...generated, skipGenerated: false, ignoreEntryPoints: true }),
  true,
  generated,
);

/** Each screen of the root stack a link at [path] starts Wave with, down to its page. */
const stack = (path: string): string[] => {
  const down = (route: State["routes"][number]): string =>
    route.state === undefined
      ? route.name
      : `${route.name} > ${route.state.routes.map(down).join(" + ")}`;
  return getStateFromPath(path, config)!.routes[0]!.state!.routes.map(down);
};

test("a page opened from a link has the tabs under it", () => {
  assert.deepEqual(stack("/settings/library"), ["(tabs)", "settings/library"]);
  assert.deepEqual(stack("/playlist-invite/a"), ["(tabs)", "playlist-invite/[id]"]);
  assert.deepEqual(stack("/library/album/7"), ["(tabs)", "library > album/[id]"]);
});

test("a link into a tab opens the tabs once, its section's list under the page", () => {
  assert.deepEqual(stack("/albums/album/7"), ["(tabs) > albums > index + album/[id]"]);
  assert.deepEqual(stack("/"), ["(tabs) > index"]);
});

test("an unknown link opens Wave's own page, which leads Home, over the tabs", () => {
  assert.ok(files.includes("./+not-found.tsx"));
  for (const path of ["/nothing/here", "/albums/nothing", "/_sitemap"])
    assert.deepEqual(stack(path), ["(tabs)", "+not-found"], path);
});
