import assert from "node:assert/strict";
import { test } from "node:test";
import { catalogueOf } from "@wave/core";

import { groupMusicFolders } from "./musicFolderGroups.ts";

test("different cards with the same relative path have distinct storage headings", () => {
  const groups = groupMusicFolders(
    [{ path: "/storage/1234-ABCD/Music/Rock" }, { path: "/storage/5678-EFAB/Music/Rock" }],
    ["/storage/9ABC-1234/Music/Rock"],
    catalogueOf("pt-BR"),
  );
  assert.deepEqual(
    groups.map((group) => group.storage),
    ["Cartão SD 1234-ABCD", "Cartão SD 5678-EFAB", "Cartão SD 9ABC-1234"],
  );
  assert.deepEqual(groups[2]!.labelFor("/storage/9ABC-1234/Music/Rock"), {
    name: "Rock",
    location: "Cartão SD 9ABC-1234 · Em Music",
    actionName: "Cartão SD 9ABC-1234 · Music/Rock",
  });
});

test("a top-level folder sharing a name with a nested folder identifies its storage", () => {
  const [group] = groupMusicFolders(
    [{ path: "/storage/emulated/0/Rock" }, { path: "/storage/emulated/0/Music/Rock" }],
    [],
    catalogueOf("pt-BR"),
  );
  assert.equal(
    group!.labelFor("/storage/emulated/0/Rock").actionName,
    "Armazenamento interno · Rock",
  );
  assert.equal(group!.labelFor("/storage/emulated/0/Music/Rock").actionName, "Music/Rock");
});

test("scan roots share their storage heading and exclusions stay under their covering root", () => {
  const groups = groupMusicFolders(
    [
      { path: "/storage/emulated/0/Music" },
      { path: "/storage/emulated/0/Downloads" },
      { path: "/storage/1A2B-3C4D/Albums" },
    ],
    ["/storage/emulated/0/Music/Recordings", "/storage/emulated/0/Downloads/Podcasts"],
    catalogueOf("en"),
  );
  assert.deepEqual(
    groups.map(({ storage, roots }) => [
      storage,
      roots.map(({ path, exclusions }) => [path, exclusions]),
    ]),
    [
      [
        "Internal storage",
        [
          ["/storage/emulated/0/Music", ["/storage/emulated/0/Music/Recordings"]],
          ["/storage/emulated/0/Downloads", ["/storage/emulated/0/Downloads/Podcasts"]],
        ],
      ],
      ["SD card", [["/storage/1A2B-3C4D/Albums", []]]],
    ],
  );
});

test("exclusions without a covering root remain available under their storage", () => {
  const groups = groupMusicFolders(
    [{ path: "/storage/emulated/0/Music" }, { path: "/storage/emulated/0/Music/Live" }],
    [
      "/storage/emulated/0/Music/Recordings",
      "/storage/emulated/0/Music/Live/Rehearsals",
      "/storage/emulated/0/Podcasts",
      "/storage/1A2B-3C4D/Voice notes",
    ],
    catalogueOf("en"),
  );

  assert.deepEqual(
    groups.map(({ storage, roots, unassigned }) => [
      storage,
      roots.map(({ path, exclusions }) => [path, exclusions]),
      unassigned,
    ]),
    [
      [
        "Internal storage",
        [
          ["/storage/emulated/0/Music", ["/storage/emulated/0/Music/Recordings"]],
          ["/storage/emulated/0/Music/Live", ["/storage/emulated/0/Music/Live/Rehearsals"]],
        ],
        ["/storage/emulated/0/Podcasts"],
      ],
      ["SD card", [], ["/storage/1A2B-3C4D/Voice notes"]],
    ],
  );
});
