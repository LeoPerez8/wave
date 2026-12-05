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
  shuffle: "Shuffle · On",
  repeat: "Repeat · Off",
  download: "Download",
};

test("the playing card renders the Core plan in its fixed order, excluding never entries", () => {
  const result = playingSongCardRows({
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
    streamed: false,
    shuffle: true,
    repeat: "off",
    labels,
    toggleLyrics: () => {},
    toggleShuffle: () => {},
    cycleRepeat: () => {},
    download: () => {},
  });
  assert.deepEqual(
    result.map(({ action }) => action),
    ["magicQueue", "goToArtist", "goToAlbum", "share", "editSong", "dislike", "delete"],
  );
  assert.equal(
    result.some(({ action }) => ["related", "sleepTimer", "queue"].includes(action)),
    false,
  );
});

test("empty slots show the full applicable list, and a streamed song has no Lyrics entry", () => {
  const result = playingSongCardRows({
    actions: actions([
      "magicQueue",
      "goToArtist",
      "goToAlbum",
      "share",
      "editSong",
      "dislike",
      "delete",
    ]),
    slots: [null, null, null, null, null, null, null],
    streamed: true,
    shuffle: false,
    repeat: "one",
    labels,
    toggleLyrics: () => {},
    toggleShuffle: () => {},
    cycleRepeat: () => {},
    download: () => {},
  });
  assert.deepEqual(
    result.map(({ action }) => action),
    [
      "magicQueue",
      "shuffle",
      "repeat",
      "download",
      "goToArtist",
      "goToAlbum",
      "share",
      "editSong",
      "dislike",
      "delete",
    ],
  );
});

test("a slot-held action disappears from the card while its source action stays available", () => {
  const available = ["magicQueue", "goToArtist", "goToAlbum", "delete", "editSong"];
  const slots = ["magicQueue", "goToArtist", "goToAlbum", "delete", null, null, null] as const;
  const result = playingSongCardRows({
    actions: actions(available),
    slots,
    streamed: false,
    shuffle: false,
    repeat: "off",
    labels,
    toggleLyrics: () => {},
    toggleShuffle: () => {},
    cycleRepeat: () => {},
    download: () => {},
  });
  assert.deepEqual(
    result.map(({ action }) => action),
    ["lyrics", "shuffle", "repeat", "download", "editSong"],
  );
  assert.equal(nowPlayingSlotShow("magicQueue", "song", available), "on");
  assert.equal(nowPlayingSlotShow("delete", "song", available), "on");
});

test("Lyrics, Shuffle, Repeat and Download rows call the matching slot handlers", () => {
  const ran: string[] = [];
  const result = playingSongCardRows({
    actions: actions([
      "magicQueue",
      "goToArtist",
      "goToAlbum",
      "share",
      "editSong",
      "dislike",
      "delete",
    ]),
    slots: [null, null, null, null, null, null, null],
    streamed: false,
    shuffle: false,
    repeat: "all",
    labels,
    toggleLyrics: () => ran.push("lyrics"),
    toggleShuffle: () => ran.push("shuffle"),
    cycleRepeat: () => ran.push("repeat"),
    download: () => ran.push("download"),
  });
  for (const action of ["lyrics", "shuffle", "repeat", "download"] as const)
    result.find((row) => row.action === action)?.onPress();
  assert.deepEqual(ran, ["lyrics", "shuffle", "repeat", "download"]);
});
