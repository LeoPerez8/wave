import assert from "node:assert/strict";
import { test } from "node:test";

import {
  playRowSwipeDirections,
  songRowSwipeDirections,
  swipeActionLabels,
  swipeActionTone,
  itemActions,
  rowSwipeActions,
  separateSongEdits,
  SWIPE_CHOICES,
  type ActionItem,
  type SwipeSettings,
  type YtDownloadStatus,
  ytSongActions,
  ytDownloadActions,
  unavailableEntryActions,
  type StreamedArtistLink,
  type LibraryArtistRef,
} from "./index.ts";

test("row facts give the default queue and removal swipes without constructing a menu", () => {
  assert.deepEqual(songRowSwipeDirections({ kind: "track", item: {}, here: "/library/songs" }), {
    right: "addToQueue",
    left: "delete",
  });
  assert.deepEqual(
    songRowSwipeDirections({ kind: "track", item: { missing: true }, here: "/library/songs" }),
    { right: null, left: "removeFromLibrary" },
  );
  assert.deepEqual(
    songRowSwipeDirections({
      kind: "track",
      item: { inPlaylist: true },
      here: "/library/playlist/1",
    }),
    { right: "addToQueue", left: "removeFromPlaylist" },
  );
});

test("YT Music and unavailable directions match their menus, including retries and disabled swipes", () => {
  const artists: readonly (StreamedArtistLink<LibraryArtistRef> | undefined)[] = [
    undefined,
    { kind: "here" },
    { kind: "open", target: { kind: "yt", name: "Daft Punk" } },
  ];
  for (let mask = 0; mask < 64; mask++) {
    const options = {
      inPlaylist: (mask & 1) !== 0,
      favorite: (mask & 2) !== 0,
      // Absent (no entry), not disliked, disliked.
      disliked: [undefined, false, true][mask % 3],
      album: (mask & 4) !== 0 ? "MPREb_1" : null,
      ytAlbumHere: (mask & 8) !== 0 ? "MPREb_1" : null,
      ytMusic: (mask & 16) !== 0,
      playing: (mask & 32) !== 0,
    };
    for (const artist of artists)
      for (const download of statuses)
        for (const inLibrary of [true, false]) {
          const menu = [
            ...ytSongActions(artist, options).map((entry) => entry.action),
            ...ytDownloadActions(download, { inLibrary }),
          ];
          for (const setting of settings)
            assert.deepEqual(
              songRowSwipeDirections(
                { kind: "ytMusic", artists: artist, options, download, inLibrary },
                setting,
              ),
              rowSwipeActions(menu, setting),
              JSON.stringify({ options, artist, download, inLibrary, setting }),
            );
        }
  }
  for (const setting of settings)
    assert.deepEqual(
      songRowSwipeDirections({ kind: "unavailable" }, setting),
      rowSwipeActions(unavailableEntryActions({ search: true }), setting),
    );
  assert.equal(
    songRowSwipeDirections(
      { kind: "ytMusic", options: {} },
      { enabled: true, right: "favorite", left: "share" },
    ).right,
    null,
  );
});

test("streamed track artist directions match itemActions on Library and YT artist pages", () => {
  for (const enabled of [false, true])
    for (const here of ["/search", "/library/artist/7"]) {
      for (const artistNames of [
        [],
        ["Unknown Artist"],
        ["Daft Punk"],
        ["Guest"],
        ["Daft Punk", "Guest"],
      ]) {
        const item: ActionItem = { streamed: true, artistNames };
        for (const ytArtistHere of [null, "Guest"]) {
          const streamedArtists = {
            enabled,
            libraryArtist: (name: string) => (name === "Daft Punk" ? { id: 7, name } : null),
            ytArtistHere,
          };
          const menu = itemActions({ kind: "track", items: [item], here, streamedArtists }).map(
            (entry) => entry.action,
          );
          for (const setting of settings)
            assert.deepEqual(
              songRowSwipeDirections({ kind: "track", item, here, streamedArtists }, setting),
              rowSwipeActions(menu, setting),
            );
        }
      }
    }
});

const statuses: readonly (YtDownloadStatus | null)[] = [
  null,
  { kind: "queued" },
  { kind: "downloading", received: 10, total: 100 },
  { kind: "saving" },
  { kind: "failed", reason: "failed" },
  { kind: "done", path: "/new.m4a" },
];

const settings: readonly SwipeSettings[] = [
  ...SWIPE_CHOICES.flatMap((right) =>
    SWIPE_CHOICES.map((left) => ({ enabled: true, right, left })),
  ),
  { enabled: false, right: "addToQueue", left: "remove" },
];

test("every configured direction agrees with itemActions across Library, missing and unsearched row facts", () => {
  for (let mask = 0; mask < 64; mask++) {
    for (const here of [
      "/library/songs",
      "/library/album/3",
      "/library/artist/7",
      "/favorites/artist/7",
    ]) {
      for (const download of statuses) {
        const item: ActionItem = {
          missing: (mask & 1) !== 0,
          favorite: (mask & 2) !== 0,
          disliked: (mask & 2) === 0 && (mask & 4) !== 0,
          inPlaylist: (mask & 4) !== 0,
          fixable: (mask & 8) !== 0,
          albumId: 3,
          artistIds: (mask & 16) !== 0 ? [7, 8] : [7],
          download,
        };
        const options = {
          here,
          onlineLookups: (mask & 32) !== 0,
          ytMusic: (mask & 16) !== 0,
          playing: (mask & 8) !== 0,
        };
        // A row's swipe reaches Fix Song inside Song Details; the mini player's song keeps it there.
        const planned = itemActions({ kind: "track", items: [item], ...options });
        const menu = (options.playing ? planned : separateSongEdits(planned)).map(
          (entry) => entry.action,
        );
        for (const setting of settings) {
          assert.deepEqual(
            songRowSwipeDirections({ kind: "track", item, ...options }, setting),
            rowSwipeActions(menu, setting),
            JSON.stringify({ item, options, setting }),
          );
        }
      }
    }
  }
  for (const item of [
    {},
    { disliked: true },
    { artistIds: [] },
    { unsearched: true, streamed: true },
    { unsearched: true, streamed: true, favorite: true },
    { streamed: true, downloaded: true },
    { missing: true, streamed: true },
  ] as const) {
    const menu = itemActions({ kind: "track", items: [item], here: "/search" }).map(
      (entry) => entry.action,
    );
    for (const setting of settings)
      assert.deepEqual(
        songRowSwipeDirections({ kind: "track", item, here: "/search" }, setting),
        rowSwipeActions(menu, setting),
      );
  }
});

test("a row set to Dislike shows Dislike, Remove dislike on a disliked song, and nothing without the entry", () => {
  const dislike: SwipeSettings = { enabled: true, right: "dislike", left: "dislike" };
  const track = (item: ActionItem) =>
    songRowSwipeDirections({ kind: "track", item, here: "/library/songs" }, dislike).left;
  assert.equal(track({}), "dislike");
  assert.equal(track({ disliked: true }), "removeDislike");
  assert.equal(track({ missing: true, disliked: true }), "removeDislike");
  assert.equal(track({ streamed: true, unsearched: true }), null);
  const yt = (disliked: boolean | undefined) =>
    songRowSwipeDirections({ kind: "ytMusic", options: { disliked } }, dislike).right;
  assert.equal(yt(false), "dislike");
  assert.equal(yt(true), "removeDislike");
  assert.equal(yt(undefined), null);
  assert.deepEqual(songRowSwipeDirections({ kind: "unavailable" }, dislike), {
    right: null,
    left: null,
  });
});

test("a row set to Favorite shows Remove from Favorites on a starred unsearched song, nothing on one not starred", () => {
  const favorite: SwipeSettings = { enabled: true, right: "favorite", left: "favorite" };
  const track = (item: ActionItem) =>
    songRowSwipeDirections({ kind: "track", item, here: "/favorites" }, favorite).left;
  assert.equal(track({ streamed: true, unsearched: true, favorite: true }), "unfavorite");
  assert.equal(track({ streamed: true, unsearched: true }), null);
});

test("a play swipes left to Remove whatever left is set to, and right keeps its setting", () => {
  const song = (settings: SwipeSettings) =>
    songRowSwipeDirections({ kind: "track", item: {}, here: "/settings/history" }, settings);
  for (const left of SWIPE_CHOICES) {
    const settings: SwipeSettings = { enabled: true, right: "playNext", left };
    assert.deepEqual(playRowSwipeDirections(song(settings), settings), {
      right: "playNext",
      left: "removeFromHistory",
    });
  }
  // Right set to Remove takes the play out, never the song's file.
  const removes: SwipeSettings = { enabled: true, right: "remove", left: "favorite" };
  assert.deepEqual(playRowSwipeDirections(song(removes), removes), {
    right: "removeFromHistory",
    left: "removeFromHistory",
  });
  // A play whose song is gone has nothing on the right.
  const none = { right: null, left: null };
  assert.deepEqual(playRowSwipeDirections(none), { right: null, left: "removeFromHistory" });
  const off: SwipeSettings = { enabled: false, right: "playNext", left: "remove" };
  assert.deepEqual(playRowSwipeDirections(song(off), off), none);
});

test("the play's swipe says Remove, in red, and TalkBack hears Remove from History", () => {
  assert.deepEqual(swipeActionLabels("removeFromHistory"), {
    label: "Remove",
    accessibilityLabel: "Remove from History",
  });
  assert.deepEqual(swipeActionLabels("removeFromHistory", "pt-BR"), {
    label: "Remover",
    accessibilityLabel: "Remover do histórico",
  });
  assert.equal(swipeActionTone("removeFromHistory"), "destructive");
});

test("a song of a smart playlist the owner adjusts swipes left to take it out of that playlist", () => {
  const item: ActionItem = { takesOut: true };
  const here = "/library/smart/never-played";
  assert.deepEqual(songRowSwipeDirections({ kind: "track", item, here }), {
    right: "addToQueue",
    left: "takeOut",
  });
  // Its menu offers the same entry, so the swipe never does what the menu wouldn't.
  const menu = itemActions({ kind: "track", items: [item], here }).map((entry) => entry.action);
  assert.ok(menu.includes("takeOut"));
  assert.equal(menu.includes("delete"), true);
  for (const setting of settings)
    assert.deepEqual(
      songRowSwipeDirections({ kind: "track", item, here }, setting),
      rowSwipeActions(
        separateSongEdits(itemActions({ kind: "track", items: [item], here })).map(
          (entry) => entry.action,
        ),
        setting,
      ),
    );
  // A missing song is taken out the same way, never removed from the Library by a swipe.
  assert.equal(
    songRowSwipeDirections({ kind: "track", item: { takesOut: true, missing: true }, here }).left,
    "takeOut",
  );
});

test("taking a song out reads Remove, in red, and TalkBack hears Remove from This Playlist", () => {
  assert.deepEqual(swipeActionLabels("takeOut"), {
    label: "Remove",
    accessibilityLabel: "Remove from This Playlist",
  });
  assert.deepEqual(swipeActionLabels("takeOut", "pt-BR"), {
    label: "Tirar",
    accessibilityLabel: "Tirar desta playlist",
  });
  assert.equal(swipeActionTone("takeOut"), "destructive");
});
