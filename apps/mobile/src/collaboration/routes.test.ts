import assert from "node:assert/strict";
import { test } from "node:test";

import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";

const app = {
  path: "/",
  pushed: [] as { params: Record<string, string> }[],
  backs: 0,
};
Object.assign(globalThis, { __collaborationRoutes: app });

const [{ leaveCollaboration, openCollaboration }] = await loadWithStubs<
  [typeof import("./routes.ts")]
>([import.meta.resolve("./routes.ts")], {
  "@/lib/timingRouter": stubModule(`
    const app = globalThis.__collaborationRoutes;
    export const router = { push: (href) => app.pushed.push(href), back: () => app.backs++ };
  `),
  "@/library/routes": stubModule(
    `export const currentPath = () => globalThis.__collaborationRoutes.path;`,
  ),
});

/** Opens Collaboration of playlist 7 from [path], then leaves the playlist; how many screens close. */
const leftFrom = (path: string): number => {
  Object.assign(app, { path, pushed: [], backs: 0 });
  openCollaboration(7);
  leaveCollaboration(app.pushed[0]!.params.overPlaylist === "1");
  return app.backs;
};

test("leaving from Collaboration over the playlist's page closes both", () => {
  assert.equal(leftFrom("/library/playlist/7"), 2);
  assert.equal(leftFrom("/playlists/playlist/7"), 2);
});

test("leaving from Collaboration opened in a list's menu returns to that list", () => {
  assert.equal(leftFrom("/playlists"), 1);
  assert.equal(leftFrom("/library/playlist/8"), 1);
});
