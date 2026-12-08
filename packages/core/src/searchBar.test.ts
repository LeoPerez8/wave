import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { searchBar } from "./index.ts";

const BAR = ["index", "library", "playlists", "search"] as const;

describe("the tab bar while Search shows", () => {
  test("the round pill leads back to the tab shown before Search", () => {
    const bar = searchBar({ bar: BAR, before: "playlists", keyboard: false, loaded: false });
    assert.equal(bar.back, "playlists");
  });

  test("a tab taken off the bar since leads back Home", () => {
    const bar = searchBar({ bar: BAR, before: "albums", keyboard: false, loaded: false });
    assert.equal(bar.back, "index");
  });

  test("Search reached from outside the tab bar leads back Home", () => {
    const bar = searchBar({ bar: BAR, before: null, keyboard: false, loaded: false });
    assert.equal(bar.back, "index");
  });

  test("Search itself is never where the round pill leads", () => {
    const bar = searchBar({ bar: BAR, before: "search", keyboard: false, loaded: false });
    assert.equal(bar.back, "index");
  });

  test("the mini player shows with something loaded and the keyboard closed", () => {
    assert.equal(
      searchBar({ bar: BAR, before: "index", keyboard: false, loaded: true }).miniPlayer,
      true,
    );
  });

  test("the mini player steps aside while the keyboard is up", () => {
    assert.equal(
      searchBar({ bar: BAR, before: "index", keyboard: true, loaded: true }).miniPlayer,
      false,
    );
  });

  test("with nothing loaded there's no mini player, keyboard or not", () => {
    for (const keyboard of [true, false]) {
      assert.equal(
        searchBar({ bar: BAR, before: "index", keyboard, loaded: false }).miniPlayer,
        false,
      );
    }
  });
});
