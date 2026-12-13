import assert from "node:assert/strict";
import { test } from "node:test";

import { nowPlayingSlotShow } from "@wave/core";
import { playingSongCardRows } from "./playingSongCardRows.ts";
import type { ActionEntry } from "./itemActions.ts";

const actions = (names: readonly string[]): ActionEntry[] =>
  names.map((action) => ({
    action,
    label: action,
    onPress: () => {},
    destructive: action === "delete",
  })) as ActionEntry[];

const labels = {
  lyrics: "Lyrics",
  shuffle: `Shuffle \u00b7 On`,
  repeat: `Repeat \u00b7 Off`,
  download: "Download",
};

const rowOptions = (overrides: Partial<Parameters<typeof playingSongCardRows>[0]> = {}) => ({
  actions: actions([
    "magicQueue",
    "goToArtist",
    "goToAlbum",
    "share",
    "editSong",
    "dislike",
    "delete",
  ]),
  card: "withoutSlots" as const,
  slots: [null, null, null, null, null, null, null] as const,
  downloadKind: "download" as const,
  shuffle: true,
  repeat: "off" as const,
  labels,
  toggleLyrics: () => {},
  toggleShuffle: () => {},
  cycleRepeat: () => {},
  download: () => {},
  ...overrides,
});

test("the playing card renders rows in Core order, excluding never entries", () => {
  const result = playingSongCardRows({
    ...rowOptions(),
    actions: actions([
      "sleepTimer",
      "related",
      "magicQueue",
      "addToPlaylist",
      "goToAlbum",
      "goToArtist",
      "share",
      "editSong",
      "dislike",
      "delete",
    ]),
    slots: ["lyrics", "addToPlaylist", "download", "shuffle", "repeat", null, null],
    downloadKind: "downloaded",
  });
  assert.deepEqual(
    result.map(({ action, label }) => [action, label]),
    [
      ["magicQueue", "magicQueue"],
      ["goToArtist", "goToArtist"],
      ["goToAlbum", "goToAlbum"],
      ["share", "share"],
      ["editSong", "editSong"],
      ["dislike", "dislike"],
      ["delete", "delete"],
    ],
  );
  assert.equal(
    result.some(({ action }) => ["related", "sleepTimer", "queue"].includes(action)),
    false,
  );
});

test("a streamed playing card shows Lyrics and state labels; Download follows the slot state", () => {
  const available = playingSongCardRows(rowOptions());
  assert.deepEqual(
    available.map(({ action, label }) => [action, label]),
    [
      ["lyrics", "Lyrics"],
      ["magicQueue", "magicQueue"],
      ["shuffle", `Shuffle \u00b7 On`],
      ["repeat", `Repeat \u00b7 Off`],
      ["download", "Download"],
      ["goToArtist", "goToArtist"],
      ["goToAlbum", "goToAlbum"],
      ["share", "share"],
      ["editSong", "editSong"],
      ["dislike", "dislike"],
      ["delete", "delete"],
    ],
  );

  for (const downloadKind of ["waiting", "progress", "downloaded"] as const) {
    const unavailable = playingSongCardRows(rowOptions({ downloadKind }));
    assert.deepEqual(
      unavailable.map(({ action, label }) => [action, label]),
      [
        ["lyrics", "Lyrics"],
        ["magicQueue", "magicQueue"],
        ["shuffle", `Shuffle \u00b7 On`],
        ["repeat", `Repeat \u00b7 Off`],
        ["goToArtist", "goToArtist"],
        ["goToAlbum", "goToAlbum"],
        ["share", "share"],
        ["editSong", "editSong"],
        ["dislike", "dislike"],
        ["delete", "delete"],
      ],
    );
  }
});

test("a slot-held action disappears from the card while its source action stays available", () => {
  const available = ["magicQueue", "goToArtist", "goToAlbum", "delete", "editSong"];
  const slots = ["magicQueue", "goToArtist", "goToAlbum", "delete", null, null, null] as const;
  const result = playingSongCardRows(rowOptions({ actions: actions(available), slots }));
  assert.deepEqual(
    result.map(({ action, label }) => [action, label]),
    [
      ["lyrics", "Lyrics"],
      ["shuffle", `Shuffle \u00b7 On`],
      ["repeat", `Repeat \u00b7 Off`],
      ["download", "Download"],
      ["editSong", "editSong"],
    ],
  );
  assert.equal(nowPlayingSlotShow("magicQueue", "song", available), "on");
  assert.equal(nowPlayingSlotShow("delete", "song", available), "on");
});

test("the full card keeps the actions the slots hold", () => {
  const available = ["magicQueue", "goToArtist", "goToAlbum", "delete", "editSong"];
  const slots = ["magicQueue", "goToArtist", "goToAlbum", "delete", "lyrics", null, null] as const;
  const result = playingSongCardRows(
    rowOptions({ actions: actions(available), card: "full", slots }),
  );
  assert.deepEqual(
    result.map(({ action }) => action),
    [
      "lyrics",
      "magicQueue",
      "shuffle",
      "repeat",
      "download",
      "goToArtist",
      "goToAlbum",
      "editSong",
      "delete",
    ],
  );
});

test("Lyrics, Shuffle, Repeat and Download rows call the matching slot handlers", () => {
  const ran: string[] = [];
  const result = playingSongCardRows(
    rowOptions({
      repeat: "all",
      labels: { ...labels, repeat: `Repeat \u00b7 All` },
      toggleLyrics: () => ran.push("lyrics"),
      toggleShuffle: () => ran.push("shuffle"),
      cycleRepeat: () => ran.push("repeat"),
      download: () => ran.push("download"),
    }),
  );
  for (const action of ["lyrics", "shuffle", "repeat", "download"] as const)
    result.find((row) => row.action === action)?.onPress();
  assert.deepEqual(ran, ["lyrics", "shuffle", "repeat", "download"]);
});

test("a queue-wide entry (a Jam's Save as Playlist) leads the card, the rest in Core order", () => {
  const options = rowOptions();
  const plain = playingSongCardRows(options);
  const save = { action: "saveAsPlaylist" as const, label: "Save as Playlist", onPress: () => {} };
  const result = playingSongCardRows({ ...options, leading: [save] });
  assert.deepEqual(result[0], save);
  assert.deepEqual(result.slice(1), plain);
});
