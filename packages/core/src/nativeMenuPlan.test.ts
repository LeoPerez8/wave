import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  acceptsNativeMenuCommand,
  catalogueOf,
  NATIVE_MENU_ROWS,
  nativeMenuPlan,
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
