import assert from "node:assert/strict";
import { test } from "node:test";

import { groupMusicFolders } from "./musicFolderGroups.ts";

test("scan roots share their storage heading and exclusions stay under their covering root", () => {
  const groups = groupMusicFolders(
    [
      { path: "/storage/emulated/0/Music" },
      { path: "/storage/emulated/0/Downloads" },
      { path: "/storage/1A2B-3C4D/Albums" },
    ],
    ["/storage/emulated/0/Music/Recordings", "/storage/emulated/0/Downloads/Podcasts"],
    { internal: "Internal storage", sd: "SD card", other: "Other locations" },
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
    { internal: "Internal storage", sd: "SD card", other: "Other locations" },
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
