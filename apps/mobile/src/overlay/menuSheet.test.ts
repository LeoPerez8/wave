import assert from "node:assert/strict";
import { test } from "node:test";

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
      ["share", "label:share"],
    ],
  );
  assert.equal(run(sheet.cards[3]!.onPress), "favorite");
  assert.deepEqual(
    sheet.entries.map((entry) => entry.action),
    ["magicQueue", "goToAlbum"],
  );
  assert.deepEqual(
    sheet.more.map((entry) => entry.action),
    ["dislike", "releaseDate", "delete"],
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
