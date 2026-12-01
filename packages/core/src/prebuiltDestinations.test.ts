import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  PREBUILT_LIMITS,
  fixedDestinationsFrom,
  nextPrebuild,
  type PrebuildState,
} from "./index.ts";

/** Wave just settled on Home: the default bar, only Home built, nothing preloaded. */
const home: PrebuildState = {
  front: "/",
  bar: ["index", "library", "playlists", "search"],
  builtTabs: [],
  retain: 5,
  preloaded: [],
  open: ["(tabs)"],
};

/** Runs the rule until it asks for nothing, applying each step as the app does. */
const run = (state: PrebuildState): string[] => {
  const steps: string[] = [];
  let current = state;
  for (let next = nextPrebuild(current); next !== null; next = nextPrebuild(current)) {
    if (next.kind === "tab") {
      steps.push(`tab ${next.tab}`);
      current = { ...current, builtTabs: [...current.builtTabs, next.tab] };
    } else {
      steps.push(`push ${next.path}${next.drop.length > 0 ? ` drop ${next.drop.join(" ")}` : ""}`);
      current = {
        ...current,
        preloaded: [...current.preloaded.filter((route) => !next.drop.includes(route)), next.route],
      };
    }
    assert.ok(steps.length < 20, "the rule settles");
  }
  return steps;
};

describe("The bar's tabs and the fixed destinations are built before their first tap", () => {
  test("from Home: Search first, then the bar's other tabs in its order, then Settings", () => {
    assert.deepEqual(run(home), ["tab search", "tab library", "tab playlists", "push /settings"]);
  });

  test("a tab built already, or visited, isn't built again", () => {
    assert.deepEqual(run({ ...home, builtTabs: ["search", "library"] }), [
      "tab playlists",
      "push /settings",
    ]);
  });

  test("Home is never built ahead, and a tab off the bar never", () => {
    assert.deepEqual(run({ ...home, bar: ["index", "search"] }), ["tab search", "push /settings"]);
  });

  test("tabs stop where the kept tabs would pass retain, Home counted", () => {
    assert.deepEqual(run({ ...home, retain: 2 }), ["tab search", "push /settings"]);
    assert.deepEqual(run({ ...home, retain: 1 }), ["push /settings"]);
  });

  test("from Settings: its pages, most used first, as many as the cap", () => {
    const settings: PrebuildState = {
      ...home,
      builtTabs: ["search", "library", "playlists"],
      front: "/settings",
      open: ["(tabs)", "settings/index"],
    };
    assert.deepEqual(run(settings), ["push /settings/appearance", "push /settings/playback"]);
    assert.deepEqual(
      fixedDestinationsFrom("/settings").map(({ path }) => path),
      ["/settings/appearance", "/settings/playback"],
    );
  });

  test("a screen with no fixed destinations asks nothing once the tabs are built", () => {
    const albums: PrebuildState = {
      ...home,
      front: "/library/album/5",
      builtTabs: ["search", "library", "playlists"],
    };
    assert.equal(nextPrebuild(albums), null);
    assert.deepEqual(fixedDestinationsFrom("/library/album/5"), []);
  });

  test("a destination already preloaded or open isn't built again", () => {
    const built = { ...home, builtTabs: ["search", "library", "playlists"] } as const;
    assert.equal(nextPrebuild({ ...built, preloaded: ["settings/index"] }), null);
    assert.equal(
      nextPrebuild({
        ...built,
        front: "/settings",
        open: ["(tabs)", "settings/index", "settings/appearance"],
        preloaded: ["settings/playback"],
      }),
      null,
    );
  });

  test("the cap holds: back on Home, the oldest preloaded page makes room for Settings", () => {
    const back: PrebuildState = {
      ...home,
      builtTabs: ["search", "library", "playlists"],
      preloaded: ["settings/playback", "settings/appearance"],
    };
    assert.deepEqual(run(back), ["push /settings drop settings/playback"]);
  });

  test("a screen open in the stack is never dropped, even past the cap", () => {
    const built: PrebuildState = {
      ...home,
      builtTabs: ["search", "library", "playlists"],
      preloaded: ["settings/appearance", "settings/playback"],
    };
    assert.deepEqual(run({ ...built, open: ["(tabs)", "settings/appearance"] }), [
      "push /settings drop settings/playback",
    ]);
    assert.equal(
      nextPrebuild({ ...built, open: ["(tabs)", "settings/appearance", "settings/playback"] }),
      null,
    );
  });

  test("a cap of none builds no pushed destination", () => {
    assert.equal(
      nextPrebuild(
        { ...home, builtTabs: ["search", "library", "playlists"] },
        { ...PREBUILT_LIMITS, pushes: 0 },
      ),
      null,
    );
  });

  test("two pushed destinations stay, to start", () => {
    assert.equal(PREBUILT_LIMITS.pushes, 2);
  });
});
