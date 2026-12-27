import assert from "node:assert/strict";
import { test } from "node:test";

import { catalogueOf, nowPlayingSlotShow } from "@wave/core";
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
  party: catalogueOf("en").party,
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

const allRows = (options: Parameters<typeof playingSongCardRows>[0]) => {
  const { entries, more } = playingSongCardRows(options);
  return [...entries, ...more];
};

test("the playing song retains the playlist name and file size on removal actions", () => {
  const entries = actions(["removeFromPlaylist", "delete"]).map((entry, i) => ({
    ...entry,
    line: i === 0 ? "Evening" : "8.4 MB",
  }));
  const rows = allRows(rowOptions({ actions: entries }));
  assert.equal(rows.find((row) => row.action === "removeFromPlaylist")?.line, "Evening");
  assert.equal(rows.find((row) => row.action === "delete")?.line, "8.4 MB");
});

test("both languages show the party subtitle after Share and a separate End while running", () => {
  for (const language of ["en", "pt-BR"] as const) {
    const party = catalogueOf(language).party;
    for (const names of [
      ["share", "partyRequests", "editSong"],
      ["download", "partyRequests", "share"],
    ]) {
      let qr = 0;
      let ends = 0;
      const options = rowOptions({
        actions: actions(names).map((entry) =>
          entry.action === "partyRequests"
            ? {
                ...entry,
                onPress: () => {
                  qr++;
                },
              }
            : entry,
        ),
        card: "full",
        labels: { ...labels, party },
      });
      const rows = allRows(options);
      const next = rows.findIndex((row) => row.action === "share") + 1;
      assert.equal(rows[next]?.action, "partyRequests");
      assert.equal(rows[next]?.line, party.menuLine);
      assert.ok(!rows.some((row) => row.action === "endParty"));
      const running = allRows({
        ...options,
        endParty: () => {
          ends++;
        },
      });
      running[next]!.onPress();
      assert.equal(qr, 1);
      const end = running.find((row) => row.action === "endParty");
      assert.equal(end?.label, party.end);
      assert.equal(end?.destructive, true);
      end?.onPress();
      assert.equal(ends, 1);
    }
  }
});

test("the playing card renders rows in Core order, excluding never entries", () => {
  const result = allRows({
    ...rowOptions(),
    actions: actions([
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
    result.some(({ action }) => ["related", "queue"].includes(action)),
    false,
  );
});

test("a streamed playing card shows Lyrics and state labels; Download follows the slot state", () => {
  const available = allRows(rowOptions());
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
    const unavailable = allRows(rowOptions({ downloadKind }));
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
  const { entries: result, more } = playingSongCardRows(
    rowOptions({ actions: actions(available), slots }),
  );
  assert.deepEqual(more, []);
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
  const result = allRows(rowOptions({ actions: actions(available), card: "full", slots }));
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
  const result = allRows(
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

test("Save as Playlist is the card's sixth row, the first behind the five it opens with", () => {
  const options = rowOptions({ card: "full" });
  const plain = playingSongCardRows(options);
  const entry = { action: "saveAsPlaylist" as const, label: "Save as Playlist", onPress: () => {} };
  const { entries, more } = playingSongCardRows({
    ...options,
    saveAsPlaylist: { place: "sixth", entry },
  });
  assert.deepEqual(
    entries.map(({ action }) => action),
    plain.entries.map(({ action }) => action),
  );
  assert.deepEqual(more[0], entry);
  assert.deepEqual(
    more.slice(1).map(({ action }) => action),
    plain.more.map(({ action }) => action),
  );
});

test("a Jam's Save as Playlist leads the card, the rest in Core order", () => {
  const options = rowOptions();
  const plain = allRows(options);
  const save = { action: "saveAsPlaylist" as const, label: "Save as Playlist", onPress: () => {} };
  const { entries, more } = playingSongCardRows({
    ...options,
    saveAsPlaylist: { place: "first", entry: save },
  });
  assert.equal(entries.length, 5);
  const result = [...entries, ...more];
  assert.deepEqual(result[0], save);
  assert.deepEqual(result.slice(1), plain);
});

test("the mini player and Now Playing ellipsis open with five actions and keep the rest in order", () => {
  const ran: string[] = [];
  const { entries, more } = playingSongCardRows(
    rowOptions({
      card: "full",
      slots: ["lyrics", "addToPlaylist", "download", "shuffle", "repeat", null, null],
      actions: actions([
        "addToPlaylist",
        "magicQueue",
        "goToArtist",
        "share",
        "editSong",
        "delete",
      ]),
      download: () => ran.push("download"),
    }),
  );
  assert.deepEqual(
    entries.map(({ action }) => action),
    ["addToPlaylist", "lyrics", "magicQueue", "shuffle", "repeat"],
  );
  assert.deepEqual(
    more.map(({ action }) => action),
    ["download", "goToArtist", "share", "editSong", "delete"],
  );
  more[0]!.onPress();
  assert.deepEqual(ran, ["download"]);
  assert.equal(more.at(-1)?.destructive, true);
});
