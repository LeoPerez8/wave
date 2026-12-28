import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  collectionFixable,
  downloadSlot,
  itemActions,
  orderMenuEntries,
  settleSlot,
} from "./index.ts";

const names = (entries: readonly { readonly action: string }[]): string[] =>
  entries.map((entry) => entry.action);

describe("a collection menu's download slot (#1644)", () => {
  test("a playlist with nothing to download reserves no row", () => {
    assert.deepEqual(downloadSlot({ downloadable: false, onItsWay: false }), []);
  });

  test("a playlist with YT Music or unsearched entries reserves its Download row", () => {
    assert.deepEqual(downloadSlot({ downloadable: true, onItsWay: false }), ["downloadPlaylist"]);
  });

  test("a playlist all downloaded reserves its Remove Downloads row, unless songs are on their way", () => {
    const downloaded = { downloadable: false, allDownloaded: true };
    assert.deepEqual(downloadSlot({ ...downloaded, onItsWay: false }), ["removeDownloads"]);
    assert.deepEqual(downloadSlot({ ...downloaded, onItsWay: true }), [
      "pauseDownloads",
      "cancelPlaylistDownload",
    ]);
  });

  test("a playlist whose songs are on their way reserves Pause and Cancel", () => {
    assert.deepEqual(downloadSlot({ downloadable: true, onItsWay: true }), [
      "pauseDownloads",
      "cancelPlaylistDownload",
    ]);
    // Songs on their way under the playlist's group are its songs, whatever else it holds.
    assert.deepEqual(downloadSlot({ downloadable: false, onItsWay: true }), [
      "pauseDownloads",
      "cancelPlaylistDownload",
    ]);
  });
});

describe("settling a reserved slot (#1644)", () => {
  test("before its read, every row waits under the entry it stands for", () => {
    assert.deepEqual(settleSlot(["pauseDownloads", "cancelPlaylistDownload"], null), [
      { kind: "waiting", action: "pauseDownloads" },
      { kind: "waiting", action: "cancelPlaylistDownload" },
    ]);
  });

  test("the entries read fill the rows in order", () => {
    assert.deepEqual(settleSlot(["downloadPlaylist"], ["retryFailed"]), [
      { kind: "settled", entry: "retryFailed" },
    ]);
  });

  test("a row the read leaves empty stays where it is, waiting for good", () => {
    assert.deepEqual(settleSlot(["fixSongs"], []), [{ kind: "waiting", action: "fixSongs" }]);
    assert.deepEqual(settleSlot(["pauseDownloads", "cancelPlaylistDownload"], ["cancel"]), [
      { kind: "settled", entry: "cancel" },
      { kind: "waiting", action: "cancelPlaylistDownload" },
    ]);
  });

  test("more entries than rows keep the slot's size: its last entry takes the last row", () => {
    // Pause, Download and Cancel for two rows: Cancel stays reachable, nothing below moves.
    assert.deepEqual(
      settleSlot(["pauseDownloads", "cancelPlaylistDownload"], ["pause", "download", "cancel"]),
      [
        { kind: "settled", entry: "pause" },
        { kind: "settled", entry: "cancel" },
      ],
    );
    assert.deepEqual(settleSlot(["downloadPlaylist"], ["download", "retryFailed"]), [
      { kind: "settled", entry: "retryFailed" },
    ]);
  });

  test("a slot of no rows settles to none", () => {
    assert.deepEqual(settleSlot([], ["download"]), []);
  });
});

describe("Fix Songs before a collection's songs are read (#1644)", () => {
  const menu = (songsUnread: boolean, onlineLookups = true) =>
    names(
      itemActions({
        kind: "album",
        items: [{ songsUnread }],
        surface: "menu",
        here: "/home",
        selectable: false,
        onlineLookups,
      }),
    );

  test("keeps its place while the songs are unread", () => {
    const entries = menu(true);
    assert.ok(entries.includes("fixSongs"));
    // In the place it takes once read: the same list as an album with a fixable song.
    const read = names(
      itemActions({
        kind: "album",
        items: [{ songs: [{ fixable: true }] }],
        surface: "menu",
        here: "/home",
        selectable: false,
        onlineLookups: true,
      }),
    );
    assert.deepEqual(entries, read);
  });

  test("isn't there with online lookups off", () => {
    assert.ok(!menu(true, false).includes("fixSongs"));
  });

  test("settles from the songs: only a Library file missing something counts", () => {
    assert.equal(collectionFixable([{ fixable: true }]), true);
    assert.equal(collectionFixable([{ fixable: true, missing: true }]), false);
    assert.equal(collectionFixable([{ fixable: true, streamed: true }]), false);
    assert.equal(collectionFixable([{}]), false);
    assert.equal(collectionFixable([]), false);
  });
});

describe("a collection menu's entry order", () => {
  const entries = (...actions: string[]) => actions.map((action) => ({ action }));

  test("download entries follow Add to Playlist; extras come before Select, which is last", () => {
    assert.deepEqual(
      names(
        orderMenuEntries(
          entries("playNext", "addToPlaylist", "renamePlaylist", "select", "deletePlaylist"),
          entries("pauseDownloads", "cancelPlaylistDownload"),
          entries("playlistTimeline"),
        ),
      ),
      [
        "playNext",
        "addToPlaylist",
        "pauseDownloads",
        "cancelPlaylistDownload",
        "renamePlaylist",
        "deletePlaylist",
        "playlistTimeline",
        "select",
      ],
    );
  });

  test("an extra the menu brings itself (a new release's Go to Artist) takes the planned one's place", () => {
    const own = { action: "goToArtist", own: true };
    assert.deepEqual(
      orderMenuEntries(
        entries("playNext", "addToPlaylist", "goToArtist", "select"),
        [],
        [own, { action: "removeFromLibrary" }],
      ),
      [
        { action: "playNext" },
        { action: "addToPlaylist" },
        own,
        { action: "removeFromLibrary" },
        { action: "select" },
      ],
    );
  });

  test("without Add to Playlist there is nowhere for download entries", () => {
    assert.deepEqual(
      names(orderMenuEntries(entries("playNext", "select"), entries("downloadPlaylist"), [])),
      ["playNext", "select"],
    );
  });
});
