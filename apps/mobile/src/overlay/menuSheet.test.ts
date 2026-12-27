import assert from "node:assert/strict";
import { test } from "node:test";

import type { MenuSubject } from "@wave/core";

import type { MenuChoice } from "./MenuChoices.tsx";
import { menuSheet } from "./menuSheet.ts";

const ran: string[] = [];
const choice = (action: MenuChoice["action"]): MenuChoice => ({
  action,
  label: `label:${action}`,
  onPress: () => ran.push(action),
});

const run = (onPress: () => void): string => {
  ran.length = 0;
  onPress();
  return ran.join();
};

test("a song's cards run their entries and are read by the entries' labels; the rare ones wait behind More", () => {
  const sheet = menuSheet(
    "track",
    (
      [
        "playNext",
        "addToQueue",
        "magicQueue",
        "addToPlaylist",
        "favorite",
        "dislike",
        "goToAlbum",
        "releaseDate",
        "share",
        "delete",
      ] as const
    ).map(choice),
  );
  assert.deepEqual(
    sheet.cards.map((card) => [card.action, card.label]),
    [
      ["playNext", "label:playNext"],
      ["addToQueue", "label:addToQueue"],
      ["addToPlaylist", "label:addToPlaylist"],
      ["favorite", "label:favorite"],
    ],
  );
  assert.equal(run(sheet.cards[3]!.onPress), "favorite");
  assert.deepEqual(
    sheet.entries.map((entry) => entry.action),
    ["magicQueue", "goToAlbum"],
  );
  assert.deepEqual(
    sheet.more.map((entry) => entry.action),
    ["dislike", "releaseDate", "share", "delete"],
  );
});

test("a collection's Play and Shuffle play it, and its queue cards queue it where no entry offers them", () => {
  const sheet = menuSheet("ytAlbum", [choice("addToPlaylist"), choice("select")], {
    play: {
      run: (shuffle) => ran.push(shuffle ? "shuffle" : "play"),
      shuffleLabel: "Shuffle",
      queue: (card) => ran.push(`queue:${card}`),
    },
  });
  assert.deepEqual(
    sheet.cards.map((card) => card.action),
    ["play", "playNext", "addToQueue", "addToPlaylist"],
  );
  assert.deepEqual(
    sheet.cards.map((card) => run(card.onPress)),
    ["play", "queue:playNext", "queue:addToQueue", "addToPlaylist"],
  );
  assert.deepEqual(
    sheet.entries.map((entry) => [entry.action, entry.label]),
    [
      ["shuffle", "Shuffle"],
      ["select", "label:select"],
    ],
  );
  assert.equal(run(sheet.entries[0]!.onPress), "shuffle");
  assert.deepEqual(sheet.more, []);
});

test("a card stands for a waiting entry waiting too, so a finger on it chooses nothing", () => {
  const sheet = menuSheet("playlist", [{ ...choice("addToPlaylist"), waiting: true }], {
    play: { run: () => undefined, shuffleLabel: "Shuffle" },
  });
  const card = sheet.cards.find(({ action }) => action === "addToPlaylist");
  assert.equal(card?.waiting, true);
  assert.equal(
    sheet.cards.find(({ action }) => action === "play")?.waiting,
    undefined,
    "a card no entry stands behind never waits",
  );
});

test("a card for a settled entry doesn't wait", () => {
  const sheet = menuSheet("track", [choice("playNext"), choice("favorite")]);
  assert.deepEqual(
    sheet.cards.map((card) => [card.action, card.waiting]),
    [
      ["playNext", undefined],
      ["favorite", undefined],
    ],
  );
});

test("a collection laid out without a way to play it offers no Play card and no Shuffle row", () => {
  // A subject only known at run time (a target's kind) may be a collection that wasn't given [play].
  const subject: MenuSubject = ["album", "track"][0] as MenuSubject;
  const sheet = menuSheet(subject, [choice("addToPlaylist"), choice("goToArtist")]);
  assert.deepEqual(
    sheet.cards.map((card) => card.action),
    ["addToPlaylist"],
  );
  assert.deepEqual(
    sheet.entries.map((entry) => entry.action),
    ["goToArtist"],
  );
});

test("an empty collection needs no way to play it: its sheet has no play cards and no Shuffle", () => {
  // A new release whose album's page can't be read: only the release's own entries.
  const sheet = menuSheet("ytAlbum", [choice("goToArtist"), choice("removeFromLibrary")], {
    empty: true,
  });
  assert.deepEqual(sheet.cards, []);
  assert.deepEqual(
    sheet.entries.map((entry) => entry.action),
    ["goToArtist", "removeFromLibrary"],
  );
  assert.deepEqual(sheet.more, []);
});

test("custom shortcuts run their own actions and omitted queue cards still run as rows", () => {
  const sheet = menuSheet("track", [choice("playNext"), choice("addToQueue"), choice("share")], {
    songShortcuts: ["share"],
  });
  assert.deepEqual(
    sheet.cards.map((card) => run(card.onPress)),
    ["share"],
  );
  assert.deepEqual(
    sheet.entries.map((entry) => run(entry.onPress)),
    ["playNext", "addToQueue"],
  );
});
