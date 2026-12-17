import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  acceptsNativeMenuCommand,
  catalogueOf,
  NATIVE_MENU_ROWS,
  nativeMenuPlan,
  nativeMenuRows,
  nativeRowMenuPlan,
  type NativeMenuPlan,
} from "./index.ts";

const playlist = (previous?: NativeMenuPlan, language: "en" | "pt-BR" = "en") =>
  nativeMenuPlan(previous, {
    item: "playlist:7",
    title: "Road trip",
    language,
    entries: [
      { action: "play" },
      { action: "shuffle" },
      { action: "addToPlaylist" },
      { action: "fixSongs", waiting: true },
      { action: "moveUp", label: "Move Up" },
      { action: "deletePlaylist" },
    ],
  });

describe("nativeMenuPlan", () => {
  test("publishes every entry with its catalogue label, destructive flag and identity", () => {
    const plan = playlist();
    assert.equal(plan.item, "playlist:7");
    assert.equal(plan.title, "Road trip");
    assert.equal(plan.revision, 1);
    assert.deepEqual(plan.rows, [
      { action: "play", label: "Play", destructive: false, enabled: true },
      { action: "shuffle", label: "Shuffle", destructive: false, enabled: true },
      { action: "addToPlaylist", label: "Add to Playlist", destructive: false, enabled: true },
      { action: "fixSongs", label: "Fix Songs", destructive: false, enabled: false },
      { action: "moveUp", label: "Move Up", destructive: false, enabled: true },
      { action: "deletePlaylist", label: "Delete Playlist", destructive: true, enabled: true },
    ]);
  });

  test("labels come from the app language's catalogue", () => {
    const labels = catalogueOf("pt-BR").itemActions;
    const plan = playlist(undefined, "pt-BR");
    assert.equal(plan.rows[0]?.label, labels.playLabels.play);
    assert.equal(plan.rows[2]?.label, labels.labels.addToPlaylist);
    assert.equal(plan.rows[5]?.label, labels.labels.deletePlaylist);
  });

  test("a caller's label wins (Release Date's dated label), but Core decides what is destructive", () => {
    const plan = nativeMenuPlan(undefined, {
      item: "song:1",
      title: "Song",
      language: "en",
      entries: [
        { action: "releaseDate", label: "Release Date: 1999" },
        { action: "delete", destructive: false },
        { action: "share", destructive: true },
      ],
    });
    assert.deepEqual(
      plan.rows.map(({ label, destructive }) => [label, destructive]),
      [
        ["Release Date: 1999", false],
        ["Delete", true],
        ["Share", false],
      ],
    );
  });

  test("keeps the revision while nothing changed and bumps it on any change", () => {
    const first = playlist();
    assert.equal(playlist(first), first);
    const renamed = nativeMenuPlan(first, {
      item: "playlist:7",
      title: "Road trip 2",
      language: "en",
      entries: [{ action: "play" }],
    });
    assert.equal(renamed.revision, 2);
    // A capability removed and later restored must not revive the old revision.
    const restored = playlist(renamed);
    assert.equal(restored.revision, 3);
    assert.notDeepEqual(restored, first);
  });

  test("drops blank, unlabelled and repeated entries and bounds the rows", () => {
    const plan = nativeMenuPlan(undefined, {
      item: "song:2",
      title: "Song",
      language: "en",
      entries: [
        { action: "custom" },
        { action: "blank", label: "  " },
        { action: "share" },
        { action: "share", label: "Share again" },
        ...Array.from({ length: NATIVE_MENU_ROWS + 4 }, (_, at) => ({
          action: "extra" + at,
          label: "Extra " + at,
        })),
      ],
    });
    assert.equal(plan.rows[0]?.action, "share");
    assert.equal(plan.rows.filter((row) => row.action === "share").length, 1);
    assert.equal(plan.rows.length, NATIVE_MENU_ROWS);
  });
});

describe("acceptsNativeMenuCommand", () => {
  const plan = playlist();
  const command = { item: "playlist:7", revision: 1, action: "addToPlaylist", gesture: 5 };

  test("accepts an enabled action of the current revision once per newer gesture", () => {
    assert.equal(acceptsNativeMenuCommand(plan, 0, command), true);
    assert.equal(acceptsNativeMenuCommand(plan, 5, command), false);
    assert.equal(acceptsNativeMenuCommand(plan, 4, command), true);
  });

  test("rejects a stale or superseded revision, another item, and unknown or waiting actions", () => {
    assert.equal(acceptsNativeMenuCommand(plan, 0, { ...command, revision: 0 }), false);
    assert.equal(acceptsNativeMenuCommand(playlist(plan), 0, { ...command, revision: 2 }), false);
    assert.equal(acceptsNativeMenuCommand(plan, 0, { ...command, item: "playlist:8" }), false);
    assert.equal(acceptsNativeMenuCommand(plan, 0, { ...command, action: "rename" }), false);
    assert.equal(acceptsNativeMenuCommand(plan, 0, { ...command, action: "fixSongs" }), false);
    assert.equal(acceptsNativeMenuCommand(undefined, 0, command), false);
    assert.equal(acceptsNativeMenuCommand(plan, 0, { ...command, gesture: 1.5 }), false);
  });
});

describe("a native list's row plans (#2252)", () => {
  const template = nativeMenuRows(
    [{ action: "play" }, { action: "addToPlaylist" }, { action: "deletePlaylist" }],
    "en",
  );

  test("a template is the rows a plan of its entries holds, labelled once for every row", () => {
    assert.deepEqual(template, [
      { action: "play", label: "Play", destructive: false, enabled: true },
      { action: "addToPlaylist", label: "Add to Playlist", destructive: false, enabled: true },
      { action: "deletePlaylist", label: "Delete Playlist", destructive: true, enabled: true },
    ]);
  });

  test("a row's plan is its list's template under the row's identity, then its moves", () => {
    const plan = nativeRowMenuPlan({
      item: "playlist:7@1.2",
      revision: 4,
      title: "Road trip",
      rows: template,
      moves: { up: "Move Up", down: "Move Down" },
    });
    assert.equal(plan.item, "playlist:7@1.2");
    assert.equal(plan.revision, 4);
    assert.equal(plan.title, "Road trip");
    assert.deepEqual(
      plan.rows.map((row) => [row.action, row.label, row.destructive, row.enabled]),
      [
        ["play", "Play", false, true],
        ["addToPlaylist", "Add to Playlist", false, true],
        ["deletePlaylist", "Delete Playlist", true, true],
        ["moveUp", "Move Up", false, true],
        ["moveDown", "Move Down", false, true],
      ],
    );
  });

  test("the first row has no Move Up and the last no Move Down", () => {
    const first = nativeRowMenuPlan({
      item: "a",
      revision: 1,
      title: "A",
      rows: template,
      moves: { down: "Move Down" },
    });
    assert.deepEqual(
      first.rows.map((row) => row.action),
      ["play", "addToPlaylist", "deletePlaylist", "moveDown"],
    );
  });

  test("moves never push the plan past the host's rows", () => {
    const full = nativeMenuRows(
      Array.from({ length: NATIVE_MENU_ROWS }, (_, at) => ({ action: "x" + at, label: "X" })),
      "en",
    );
    const plan = nativeRowMenuPlan({
      item: "a",
      revision: 1,
      title: "A",
      rows: full,
      moves: { up: "Move Up", down: "Move Down" },
    });
    assert.equal(plan.rows.length, NATIVE_MENU_ROWS);
  });

  test("a command on a row's plan is checked as any plan's", () => {
    const plan = nativeRowMenuPlan({
      item: "song:3@1.1",
      revision: 2,
      title: "Song",
      rows: template,
      moves: {},
    });
    assert.equal(
      acceptsNativeMenuCommand(plan, 0, {
        item: "song:3@1.1",
        revision: 2,
        action: "play",
        gesture: 1,
      }),
      true,
    );
    assert.equal(
      acceptsNativeMenuCommand(plan, 0, {
        item: "song:3@1.1",
        revision: 2,
        action: "moveUp",
        gesture: 1,
      }),
      false,
    );
  });
});
