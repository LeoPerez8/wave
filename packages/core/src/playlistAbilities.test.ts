import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { playlistAbilities, playlistMenu } from "./index.ts";

const actions = (source: Parameters<typeof playlistMenu>[0]["source"]) =>
  playlistMenu({ source, ytMusic: true }).map(({ action }) => action);

describe("playlistAbilities", () => {
  test("a playlist Wave owns can be edited, sorted, renamed and made collaborative", () => {
    assert.deepEqual(playlistAbilities("owned"), {
      songActions: true,
      addSongs: true,
      reorder: true,
      remove: true,
      sort: true,
      rename: true,
      changeImage: true,
      suggestions: true,
      collaboration: "start",
    });
  });

  test("a collaborative playlist takes every edit an owned one does, and shows its members", () => {
    assert.deepEqual(playlistAbilities("collaborative"), {
      songActions: true,
      addSongs: true,
      reorder: true,
      remove: true,
      sort: true,
      rename: true,
      changeImage: true,
      suggestions: true,
      collaboration: "members",
    });
  });

  test("a playlist Wave doesn't own only plays: its songs act, and nothing about it changes", () => {
    assert.deepEqual(playlistAbilities("notOwned"), {
      songActions: true,
      addSongs: false,
      reorder: false,
      remove: false,
      sort: false,
      rename: false,
      changeImage: false,
      suggestions: false,
      collaboration: null,
    });
  });

  test("an invite's playlist is only looked at until it's accepted", () => {
    const { songActions, collaboration, ...edits } = playlistAbilities("invited");
    assert.equal(songActions, false);
    assert.equal(collaboration, "members");
    assert.deepEqual([...new Set(Object.values(edits))], [false]);
  });

  test("the menu offers Rename Playlist and its collaboration as the abilities say", () => {
    const owned = actions({ kind: "owned", collaboration: undefined, fixSongs: false });
    const member = actions({ kind: "owned", collaboration: "member", fixSongs: false });
    const stream = actions({ kind: "stream", download: ["downloadPlaylist"] });
    assert.ok(owned.includes("renamePlaylist") && owned.includes("makeCollaborative"));
    assert.ok(member.includes("renamePlaylist") && member.includes("collaboration"));
    for (const action of ["renamePlaylist", "makeCollaborative", "collaboration"] as const)
      assert.ok(!stream.includes(action), action);
  });
});
