import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { itemActions, playlistMenu } from "./index.ts";

const names = (entries: readonly { readonly action: string }[]): string[] =>
  entries.map((entry) => entry.action);

describe("playlistMenu", () => {
  test("a playlist Wave owns lists the queue entries, Magic Queue, Add to Playlist, then its editing entries, Delete and Select", () => {
    assert.deepEqual(
      names(
        playlistMenu({
          source: { kind: "owned", collaboration: undefined, fixSongs: true },
          ytMusic: true,
          selectable: true,
        }),
      ),
      [
        "playNext",
        "addToQueue",
        "magicQueue",
        "addToPlaylist",
        "renamePlaylist",
        "share",
        "makeCollaborative",
        "fixSongs",
        "deletePlaylist",
        "select",
      ],
    );
  });

  test("a collaborative playlist opens its Collaboration screen; a member leaves where the owner deletes", () => {
    const menu = (collaboration: "owner" | "member") =>
      names(
        playlistMenu({ source: { kind: "owned", collaboration, fixSongs: false }, ytMusic: true }),
      );
    assert.deepEqual(menu("owner").slice(-3), ["share", "collaboration", "deletePlaylist"]);
    assert.deepEqual(menu("member").slice(-3), ["share", "collaboration", "leavePlaylist"]);
  });

  test("a YT Music playlist Wave doesn't own downloads, but can't be renamed, shared, made collaborative or deleted", () => {
    assert.deepEqual(
      names(
        playlistMenu({
          source: { kind: "stream", download: ["downloadPlaylist"] },
          ytMusic: true,
        }),
      ),
      ["playNext", "addToQueue", "magicQueue", "addToPlaylist", "downloadPlaylist"],
    );
  });

  test("its download entries follow where its songs' download stands, then Pause or Resume Downloads", () => {
    const stream = (downloads: "running" | "paused" | null) =>
      names(
        playlistMenu({
          source: { kind: "stream", download: ["cancelPlaylistDownload", "retryFailed"] },
          downloads,
          ytMusic: false,
        }),
      );
    assert.deepEqual(stream("running"), [
      "playNext",
      "addToQueue",
      "addToPlaylist",
      "cancelPlaylistDownload",
      "retryFailed",
      "pauseDownloads",
    ]);
    assert.equal(stream("paused").at(-1), "resumeDownloads");
    assert.equal(stream(null).at(-1), "retryFailed");
  });

  test("a Library playlist's long-press menu is the owned playlist's", () => {
    assert.deepEqual(
      names(itemActions({ kind: "playlist", items: [{}], here: "/", selectable: true })),
      names(
        playlistMenu({
          source: { kind: "owned", collaboration: undefined, fixSongs: false },
          ytMusic: true,
          selectable: true,
        }),
      ),
    );
  });
});
