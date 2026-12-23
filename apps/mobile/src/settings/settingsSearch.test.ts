import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { test } from "node:test";

import { settingsIndex } from "@wave/core";

/** Every screen under `app/settings/`, as the route that opens it. */
const settingsRoutes = (): string[] =>
  readdirSync(new URL("../app/settings/", import.meta.url), { recursive: true, encoding: "utf8" })
    .filter((file) => file.endsWith(".tsx") && !/(^|[\\/])_layout\.tsx$/.test(file))
    .map((file) =>
      `/settings/${file.replaceAll("\\", "/").replace(/\.tsx$/, "")}`.replace(/\/index$/, ""),
    );

test("every Settings page can be found by searching Settings, and every result opens one (#2664)", () => {
  const routes = settingsRoutes();
  assert.ok(routes.includes("/settings/library-health"));
  const pages = routes.filter(
    // Settings itself, and a page that only opens for what its parent lists.
    (route) => route !== "/settings" && !route.includes("["),
  );
  const opened = new Set<string>(settingsIndex().map(({ route }) => route));
  assert.deepEqual(
    pages.filter((route) => !opened.has(route)),
    [],
    "add it to PAGE_SETTINGS (packages/core/src/settingsSearch.ts)",
  );
  assert.deepEqual(
    [...opened].filter((route) => route.startsWith("/settings/") && !pages.includes(route)),
    [],
  );
});
