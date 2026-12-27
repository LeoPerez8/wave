import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  catalogueOf,
  discoverMixActions,
  isPlayCard,
  itemActions,
  LONG_PRESS_SAMPLE_MENU,
  MENU_CARD_LABELS,
  menuLayout,
  editSongShortcuts,
  readSongShortcuts,
  PLAY_ACTION_LABELS,
  unavailableEntryActions,
  ytAlbumDownloadView,
  ytSongActions,
  type ActionSubject,
  type YtAlbumSong,
} from "./index.ts";

const ytSong = (videoId: string): YtAlbumSong => ({
  videoId,
  title: `Song ${videoId}`,
  artists: ["Portishead"],
  album: "Dummy",
  albumId: "MPREb_dummy",
  durationMs: 200_000,
  artworkUrl: null,
  explicit: false,
});

const names = (entries: readonly { readonly action: string }[]): string[] =>
  entries.map((entry) => entry.action);

/** A Library item's menu, as `itemActions` plans it. */
const menu = (
  kind: ActionSubject["kind"],
  item: ActionSubject["items"][number] = {},
  options: Partial<ActionSubject> = {},
) => itemActions({ kind, items: [item], here: "/library", surface: "menu", ...options });

const entries = (...actions: string[]) => actions.map((action) => ({ action }));

describe("menuLayout", () => {
  test("song shortcuts follow the saved order and leave other offers in the list once", () => {
    for (const subject of ["track", "ytSong"] as const) {
      const offered = entries(
        "playNext",
        "addToQueue",
        "magicQueue",
        "unfavorite",
        "share",
        "delete",
      );
      const layout = menuLayout(subject, offered, {
        songShortcuts: ["share", "favorite", "addToPlaylist", "magicQueue"],
      });
      assert.deepEqual(layout.cards, ["share", "unfavorite", "magicQueue"]);
      assert.deepEqual(names(layout.list), ["playNext", "addToQueue", "delete"]);
      assert.deepEqual(layout.more, []);
    }
  });

  test("playlist removal follows tools and precedes file deletion, even with unpinned shortcuts", () => {
    for (const subject of ["track", "ytSong"] as const) {
      const deletion = subject === "track" ? ["delete"] : [];
      const offered = entries(
        "playNext",
        "addToQueue",
        "magicQueue",
        "removeFromPlaylist",
        "goToAlbum",
        "editSong",
        "share",
        ...deletion,
      );
      const layout = menuLayout(subject, offered, { songShortcuts: ["share"] });
      assert.deepEqual(layout.cards, ["share"]);
      assert.deepEqual(names(layout.list), ["playNext", "addToQueue", "magicQueue", "goToAlbum"]);
      assert.deepEqual(names(layout.more), ["editSong", "removeFromPlaylist", ...deletion]);
      const lone = menuLayout(subject, entries("removeFromPlaylist", "goToAlbum"));
      assert.deepEqual(names(lone.list), ["goToAlbum", "removeFromPlaylist"]);
      assert.deepEqual(lone.more, []);
    }
  });

  test("the editor keeps one to five distinct shortcuts and restores their order", () => {
    const saved = readSongShortcuts(
      "share,share,unknown,playNext,addToQueue,favorite,magicQueue,addToPlaylist",
    );
    assert.deepEqual(saved, ["share", "playNext", "addToQueue", "favorite", "magicQueue"]);
    assert.deepEqual(editSongShortcuts(saved, { add: "addToPlaylist" }), saved);
    const one = readSongShortcuts("share");
    assert.deepEqual(editSongShortcuts(one, { remove: "share" }), one);
    const two = editSongShortcuts(one, { add: "playNext" });
    assert.deepEqual(editSongShortcuts(two, { move: { from: 1, to: 0 } }), ["playNext", "share"]);
    assert.deepEqual(editSongShortcuts(two, { remove: "playNext" }), one);
    assert.deepEqual(readSongShortcuts("unknown"), readSongShortcuts(null));
  });

  test("a Library song: Next, Queue, Playlist and Favorite cards, then its common entries, Share and the rest behind More", () => {
    const layout = menuLayout("track", menu("track", { albumId: 1, artistIds: [3] }));
    assert.deepEqual(layout.cards, ["playNext", "addToQueue", "addToPlaylist", "favorite"]);
    assert.deepEqual(names(layout.list), ["magicQueue", "goToAlbum", "goToArtist"]);
    assert.deepEqual(names(layout.more), ["dislike", "editSong", "share", "delete"]);
  });

  test("entries asked to come last end the list, after a lone rare entry, and never go behind More", () => {
    const leave = entries("leaveAsIs", "leaveAlbumAsIs");
    const lone = menuLayout("track", entries("playNext", "goToAlbum", "dislike"), { last: leave });
    assert.deepEqual(names(lone.list), ["goToAlbum", "dislike", "leaveAsIs", "leaveAlbumAsIs"]);
    assert.deepEqual(lone.more, []);
    const rare = menuLayout("track", menu("track", { albumId: 1, artistIds: [3] }), {
      last: leave,
    });
    assert.deepEqual(names(rare.list), [
      "magicQueue",
      "goToAlbum",
      "goToArtist",
      "leaveAsIs",
      "leaveAlbumAsIs",
    ]);
    assert.deepEqual(names(rare.more), ["dislike", "editSong", "share", "delete"]);
  });

  test("Settings' sample menu is laid out as a song's: its three entries are all cards", () => {
    assert.deepEqual(LONG_PRESS_SAMPLE_MENU.cards, ["playNext", "addToQueue", "addToPlaylist"]);
  });

  test("a favorite's card is Unfavorite, in Favorite's place", () => {
    const layout = menuLayout("track", menu("track", { favorite: true }));
    assert.deepEqual(layout.cards, ["playNext", "addToQueue", "addToPlaylist", "unfavorite"]);
  });

  test("a missing song has no queue cards: its quick actions are its cards, its download leads the list", () => {
    const layout = menuLayout(
      "track",
      menu("track", { albumId: 1, artistIds: [3], missing: true }),
    );
    assert.deepEqual(layout.cards, ["addToPlaylist", "favorite"]);
    assert.deepEqual(names(layout.list), ["download", "goToAlbum", "goToArtist"]);
    assert.deepEqual(names(layout.more), ["dislike", "editSong", "share", "removeFromLibrary"]);
  });

  test("a Library collection: Play, Play Next, Add to Queue and Add to Playlist cards, Shuffle first in the list", () => {
    for (const kind of ["album", "artist", "genre"] as const) {
      const layout = menuLayout(kind, menu(kind, { artistIds: [3] }));
      assert.deepEqual(layout.cards, ["play", "playNext", "addToQueue", "addToPlaylist"], kind);
      assert.equal(layout.list[0]?.action, "shuffle", kind);
      assert.ok(!names(layout.list).includes("addToPlaylist"), kind);
      assert.deepEqual(layout.more, [], kind);
    }
  });

  test("a playlist keeps Share and its rare entries behind More in the planner's order", () => {
    const layout = menuLayout(
      "playlist",
      menu("playlist", { artistIds: [3] }, { selectable: true, onlineLookups: true }),
    );
    assert.deepEqual(layout.cards, ["play", "playNext", "addToQueue", "addToPlaylist"]);
    // A playlist's menu is `playlistMenu`'s: it leads to no artist, whatever its songs credit.
    assert.deepEqual(names(layout.list), ["shuffle", "magicQueue"]);
    assert.deepEqual(names(layout.more), [
      "renamePlaylist",
      "share",
      "makeCollaborative",
      "deletePlaylist",
      "select",
    ]);
  });

  test("at most five cards: a quick action that doesn't fit leads the list, after Shuffle", () => {
    const layout = menuLayout(
      "album",
      entries("goToArtist", "unfavorite", "favorite", "addToPlaylist"),
    );
    assert.deepEqual(layout.cards, ["play", "playNext", "addToQueue", "addToPlaylist", "favorite"]);
    assert.deepEqual(names(layout.list), ["shuffle", "unfavorite", "goToArtist"]);
  });

  test("a single rare entry stays in the list, in the planner's order: there is no More for one", () => {
    const layout = menuLayout("ytSong", entries("playNext", "addToQueue", "share", "goToAlbum"));
    assert.deepEqual(layout.cards, ["playNext", "addToQueue"]);
    assert.deepEqual(names(layout.list), ["share", "goToAlbum"]);
    assert.deepEqual(layout.more, []);

    const one = menuLayout("track", entries("magicQueue", "fixSong", "goToAlbum"));
    assert.deepEqual(names(one.list), ["magicQueue", "fixSong", "goToAlbum"]);
    assert.deepEqual(one.more, []);
  });

  test("a YT Music song: two or more rare entries go behind More", () => {
    const layout = menuLayout(
      "ytSong",
      ytSongActions(undefined, { favorite: false, disliked: false, selectable: true }),
    );
    assert.deepEqual(layout.cards, ["playNext", "addToQueue", "addToPlaylist", "favorite"]);
    assert.deepEqual(layout.list, []);
    assert.deepEqual(names(layout.more), ["dislike", "editSong", "share", "select"]);

    const plain = menuLayout("ytSong", ytSongActions());
    assert.deepEqual(plain.cards, ["playNext", "addToQueue", "addToPlaylist"]);
    assert.deepEqual(names(plain.more), ["editSong", "share"]);
  });

  test("every rare entry waits behind More; every other entry stays in the list", () => {
    const rare = [
      "share",
      "dislike",
      "removeDislike",
      "fixSong",
      "fixSongs",
      "editSong",
      "releaseDate",
      "select",
      "delete",
      "removeFromLibrary",
      "deletePlaylist",
      "renamePlaylist",
      "leavePlaylist",
      "makeCollaborative",
    ];
    const common = ["magicQueue", "collaboration", "follow", "download"];
    const layout = menuLayout("track", entries(...common, ...[...rare].reverse()));
    assert.deepEqual(names(layout.list), common);
    const tools = rare.filter((action) => action !== "delete" && action !== "removeFromLibrary");
    assert.deepEqual(names(layout.more), [...tools.reverse(), "removeFromLibrary", "delete"]);
  });

  test("a Discover mix, a YT Music album or a YT Music artist: the play cards, then Shuffle and their own entries", () => {
    const songs = [ytSong("a"), ytSong("b")];
    const download = ytAlbumDownloadView(songs, () => false)([]);
    const mix = menuLayout("discoverMix", discoverMixActions(download));
    assert.deepEqual(mix.cards, ["play", "playNext", "addToQueue"]);
    assert.deepEqual(names(mix.list), ["shuffle", "saveAsPlaylist", "downloadAlbum"]);
    assert.deepEqual(mix.more, []);

    const album = menuLayout(
      "ytAlbum",
      download.actions.map((action) => ({ action })),
    );
    assert.deepEqual(album.cards, ["play", "playNext", "addToQueue"]);
    assert.deepEqual(names(album.list), ["shuffle", "downloadAlbum"]);

    const artist = menuLayout("ytArtist", []);
    assert.deepEqual(artist.cards, ["play", "playNext", "addToQueue"]);
    assert.deepEqual(names(artist.list), ["shuffle"]);
  });

  test("the default song menu keeps Play Next and Add to Queue on cards and leaves out Play and Shuffle", () => {
    const unsearched = menuLayout(
      "track",
      menu("track", { streamed: true, unsearched: true, artistNames: ["Björk"], inPlaylist: true }),
    );
    assert.deepEqual(unsearched.cards, ["playNext", "addToQueue", "addToPlaylist"]);
    for (const action of ["play", "playNext", "addToQueue", "shuffle"])
      assert.ok(!names([...unsearched.list, ...unsearched.more]).includes(action), action);
  });

  test("a collection with no songs (a YT Music artist without any) has no play cards and no Shuffle", () => {
    assert.deepEqual(menuLayout("ytArtist", [], { empty: true }), {
      cards: [],
      list: [],
      more: [],
    });
    const songs = [ytSong("a")];
    const download = ytAlbumDownloadView(songs, () => false)([]);
    const albumEntries = download.actions.map((action) => ({ action }));
    assert.deepEqual(menuLayout("ytAlbum", albumEntries, { empty: true }), {
      cards: [],
      list: albumEntries,
      more: [],
    });
  });

  test("an unavailable entry has no cards and keeps its list", () => {
    const unavailable = unavailableEntryActions({ search: true }).map((action) => ({ action }));
    assert.deepEqual(menuLayout("unavailableEntry", unavailable), {
      cards: [],
      list: unavailable,
      more: [],
    });
  });

  test("the Shuffle row and screen readers keep the full labels; cards caption with short ones", () => {
    assert.deepEqual(PLAY_ACTION_LABELS, {
      play: "Play",
      playNext: "Play Next",
      addToQueue: "Add to Queue",
      shuffle: "Shuffle",
    });
    assert.deepEqual(
      (Object.keys(MENU_CARD_LABELS) as (keyof typeof MENU_CARD_LABELS)[]).filter(isPlayCard),
      ["play", "playNext", "addToQueue"],
    );
    const spelled = (labels: object) =>
      JSON.parse(JSON.stringify(labels).replaceAll("\u00ad", "")) as unknown;
    assert.deepEqual(spelled(MENU_CARD_LABELS), {
      play: "Play",
      playNext: "Next",
      addToQueue: "Queue",
      addToPlaylist: "Playlist",
      favorite: "Favorite",
      unfavorite: "Unfavorite",
      share: "Share",
      magicQueue: "Magic",
    });
    assert.deepEqual(spelled(catalogueOf("pt-BR").itemActions.cardLabels), {
      play: "Reproduzir",
      playNext: "A seguir",
      addToQueue: "Fila",
      addToPlaylist: "Playlist",
      favorite: "Favoritar",
      unfavorite: "Desfavoritar",
      share: "Enviar",
      magicQueue: "Mágica",
    });
  });
});
