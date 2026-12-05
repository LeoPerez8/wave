import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { catalogueOf, nowPlayingSlotShow, playingSongCard } from "./index.ts";

const ALL = [
  "addToPlaylist",
  "lyrics",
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
] as const;

describe("the playing song's card entries", () => {
  test("leaves out actions held by the default slots and keeps the fixed order", () => {
    assert.deepEqual(
      playingSongCard({
        actions: ALL,
        slots: ["lyrics", "addToPlaylist", "download", "shuffle", "repeat", null, null],
      }).map(({ action }) => action),
      ["magicQueue", "goToArtist", "goToAlbum", "share", "editSong", "dislike", "delete"],
    );
  });

  test("shows every applicable entry in order when all slots are empty", () => {
    assert.deepEqual(
      playingSongCard({ actions: ALL, slots: [null, null, null, null, null, null, null] }).map(
        ({ action }) => action,
      ),
      [...ALL],
    );
  });

  test("checks action availability before hiding an action held by a slot", () => {
    const plan = playingSongCard({
      actions: ALL,
      slots: ["magicQueue", null, null, null, null, null, null],
    });
    assert.equal(
      plan.some(({ action }) => action === "magicQueue"),
      false,
    );
    assert.equal(nowPlayingSlotShow("magicQueue", "song", ALL), "on");
    assert.equal(
      nowPlayingSlotShow(
        "magicQueue",
        "song",
        ALL.filter((action) => action !== "magicQueue"),
      ),
      "off",
    );
  });

  test("hides Delete, Go to Artist and Go to Album when their slots hold them", () => {
    assert.deepEqual(
      playingSongCard({
        actions: ALL,
        slots: ["magicQueue", "goToArtist", "goToAlbum", "delete", null, null, null],
      }).map(({ action }) => action),
      ["addToPlaylist", "lyrics", "shuffle", "repeat", "download", "share", "editSong", "dislike"],
    );
  });

  test("labels shuffle and repeat with their current states", () => {
    assert.deepEqual(
      playingSongCard({
        actions: ALL,
        slots: [null, null, null, null, null, null, null],
        shuffle: true,
        repeat: "one",
      }).slice(3, 5),
      [
        { action: "shuffle", state: "on" },
        { action: "repeat", state: "one" },
      ],
    );
    assert.equal(catalogueOf("en").playbackText.playingCardShuffle("on"), "Shuffle · On");
    assert.equal(catalogueOf("en").playbackText.playingCardShuffle("off"), "Shuffle · Off");
    assert.equal(catalogueOf("en").playbackText.playingCardRepeat("off"), "Repeat · Off");
    assert.equal(catalogueOf("en").playbackText.playingCardRepeat("all"), "Repeat · All");
    assert.equal(catalogueOf("en").playbackText.playingCardRepeat("one"), "Repeat · One song");
    assert.equal(catalogueOf("pt-BR").playbackText.playingCardShuffle("on"), "Aleatório · Ativado");
    assert.equal(
      catalogueOf("pt-BR").playbackText.playingCardShuffle("off"),
      "Aleatório · Desativado",
    );
    assert.equal(
      catalogueOf("pt-BR").playbackText.playingCardRepeat("off"),
      "Repetir · Desativado",
    );
    assert.equal(catalogueOf("pt-BR").playbackText.playingCardRepeat("all"), "Repetir · Todas");
    assert.equal(
      catalogueOf("pt-BR").playbackText.playingCardRepeat("one"),
      "Repetir · Uma música",
    );
  });
});
