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
  test("Save as Playlist is the sixth entry, so the first five stay where they are", () => {
    const plan = (options: Partial<Parameters<typeof playingSongCard>[0]> = {}) =>
      playingSongCard({
        actions: ALL,
        card: "full",
        slots: [],
        downloadKind: "download",
        saveAsPlaylist: "sixth",
        ...options,
      }).map(({ action }) => action);
    assert.deepEqual(plan().slice(0, 7), [
      "addToPlaylist",
      "lyrics",
      "magicQueue",
      "shuffle",
      "repeat",
      "saveAsPlaylist",
      "download",
    ]);
    // Without Magic Queue (YT Music off), Download is the fifth and stays there.
    assert.deepEqual(
      plan({ actions: ALL.filter((action) => action !== "magicQueue") }).slice(3, 7),
      ["repeat", "download", "saveAsPlaylist", "goToArtist"],
    );
    // A shorter card ends with it.
    assert.deepEqual(plan({ actions: ["lyrics", "share"] }), [
      "lyrics",
      "share",
      "editSong",
      "saveAsPlaylist",
    ]);
  });

  test("a Jam's Save as Playlist leads the card, once", () => {
    const plan = playingSongCard({
      actions: ALL,
      card: "full",
      slots: [],
      downloadKind: "download",
      saveAsPlaylist: "first",
    }).map(({ action }) => action);
    assert.deepEqual(plan, ["saveAsPlaylist", ...ALL]);
  });

  test("Party Requests follows Share except when its button already occupies a slot on the reduced card", () => {
    const plan = (card: "full" | "withoutSlots") =>
      playingSongCard({
        actions: ["partyRequests", "editSong", "share"],
        card,
        slots: ["partyRequests"],
        downloadKind: "downloaded",
      }).map((entry) => entry.action);
    assert.deepEqual(plan("full"), ["share", "partyRequests", "editSong"]);
    assert.deepEqual(plan("withoutSlots"), ["share", "editSong"]);
  });

  test("leaves out actions held by the default slots and keeps the fixed order", () => {
    assert.deepEqual(
      playingSongCard({
        actions: ALL,
        card: "withoutSlots",
        slots: ["lyrics", "addToPlaylist", "download", "shuffle", "repeat", null, null],
        downloadKind: "download",
      }).map(({ action }) => action),
      ["magicQueue", "goToArtist", "goToAlbum", "share", "editSong", "dislike", "delete"],
    );
  });

  test("shows every applicable entry in order when all slots are empty", () => {
    assert.deepEqual(
      playingSongCard({
        actions: ALL,
        card: "withoutSlots",
        slots: [null, null, null, null, null, null, null],
        downloadKind: "download",
      }).map(({ action }) => action),
      [...ALL],
    );
  });

  test("the full card lists every applicable entry in order, whatever the slots hold", () => {
    assert.deepEqual(
      playingSongCard({
        actions: ALL,
        card: "full",
        slots: ["lyrics", "addToPlaylist", "download", "shuffle", "repeat", "dislike", "delete"],
        downloadKind: "download",
      }).map(({ action }) => action),
      [...ALL],
    );
  });

  test("never lists Favorite, Play Next, Add to Queue, Related or Queue, in either card", () => {
    const never = ["favorite", "unfavorite", "playNext", "addToQueue", "related", "queue"];
    for (const card of ["full", "withoutSlots"] as const) {
      const listed = playingSongCard({
        actions: [...never, ...ALL],
        card,
        slots: ["lyrics", "addToPlaylist", "download", "shuffle", "repeat", null, null],
        downloadKind: "download",
      }).map(({ action }) => action as string);
      assert.deepEqual(
        listed.filter((action) => never.includes(action)),
        [],
      );
      assert.equal(listed.includes("dislike") && listed.includes("delete"), true);
    }
  });

  test("the full card keeps playlist removal and device deletion together after Dislike", () => {
    const entries = playingSongCard({
      actions: ["delete", "removeFromPlaylist", "dislike", "cancelDownload"],
      card: "full",
      slots: [],
      downloadKind: "downloaded",
    });
    assert.deepEqual(
      entries.map(({ action }) => action),
      ["editSong", "cancelDownload", "dislike", "removeFromPlaylist", "delete"],
    );
  });

  test("other actions keep their source order before Dislike and removals", () => {
    assert.deepEqual(
      playingSongCard({
        actions: [
          "related",
          "queue",
          "favorite",
          "playNext",
          "addToQueue",
          "addToPlaylist",
          "removeFromPlaylist",
          "lyrics",
          "shuffle",
          "repeat",
          "download",
          "goToArtist",
          "goToAlbum",
          "share",
          "editSong",
          "removeFromLibrary",
          "cancelDownload",
          "retryDownload",
          "retryFailed",
          "dislike",
          "delete",
        ],
        card: "withoutSlots",
        slots: [null, null, null, null, null, null, null],
        downloadKind: "download",
      }).map(({ action }) => action),
      [
        "addToPlaylist",
        "lyrics",
        "shuffle",
        "repeat",
        "download",
        "goToArtist",
        "goToAlbum",
        "share",
        "editSong",
        "cancelDownload",
        "retryDownload",
        "retryFailed",
        "dislike",
        "removeFromPlaylist",
        "removeFromLibrary",
        "delete",
      ],
    );
  });

  test("offers Download only when the Now Playing button would download or retry", () => {
    const actions = [...ALL];
    assert.equal(
      playingSongCard({
        actions,
        card: "withoutSlots",
        slots: [null, null, null, null, null, null, null],
        downloadKind: "download",
      }).some(({ action }) => action === "download"),
      true,
    );
    assert.equal(
      playingSongCard({
        actions,
        card: "withoutSlots",
        slots: [null, null, null, null, null, null, null],
        downloadKind: "failed",
      }).some(({ action }) => action === "download"),
      true,
    );
    for (const downloadKind of ["waiting", "progress", "downloaded"] as const)
      assert.equal(
        playingSongCard({
          actions,
          card: "withoutSlots",
          slots: [null, null, null, null, null, null, null],
          downloadKind,
        }).some(({ action }) => action === "download"),
        false,
      );
  });

  test("checks action availability before hiding an action held by a slot", () => {
    const plan = playingSongCard({
      actions: ALL,
      card: "withoutSlots",
      slots: ["magicQueue", null, null, null, null, null, null],
      downloadKind: "download",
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
        card: "withoutSlots",
        slots: ["magicQueue", "goToArtist", "goToAlbum", "delete", null, null, null],
        downloadKind: "download",
      }).map(({ action }) => action),
      ["addToPlaylist", "lyrics", "shuffle", "repeat", "download", "share", "editSong", "dislike"],
    );
  });

  test("labels shuffle and repeat with their current states", () => {
    assert.deepEqual(
      playingSongCard({
        actions: ALL,
        card: "withoutSlots",
        slots: [null, null, null, null, null, null, null],
        downloadKind: "download",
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
