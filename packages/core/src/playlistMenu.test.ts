import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { itemActions, playlistMenu } from "./index.ts";

const names = (entries: readonly { readonly action: string }[]): string[] =>
  entries.map((entry) => entry.action);

/** An owned playlist's menu, as the account takes part in its collaboration. */
const collaborative = (collaboration: "owner" | "member") =>
  names(playlistMenu({ source: { kind: "owned", collaboration, fixSongs: false }, ytMusic: true }));

/** A YT Music playlist's menu while its download is cancelable with failures, as it stands. */
const stream = (downloads: "running" | "paused" | null) =>
  names(
    playlistMenu({
      source: { kind: "stream", download: ["cancelPlaylistDownload", "retryFailed"] },
      downloads,
      ytMusic: false,
    }),
  );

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
    assert.deepEqual(collaborative("owner").slice(-3), [
      "share",
      "collaboration",
      "deletePlaylist",
    ]);
    assert.deepEqual(collaborative("member").slice(-3), [
      "share",
      "collaboration",
      "leavePlaylist",
    ]);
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
