import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  actionBarLabel,
  albumMenu,
  catalogueOf,
  artistLink,
  confirmsFirst,
  isDestructiveAction,
  ITEM_ACTION_LABELS,
  playlistCoverActions,
  commonKind,
  isCollectionKind,
  itemActions,
  splitActionBar,
  separateSongEdits,
  ytSongActions,
  ytSongMenu,
  type ActionSubject,
  type ItemAction,
  type ItemActionEntry,
  type YtSongActionOptions,
} from "./index.ts";

const names = (entries: readonly ItemActionEntry[]): string[] =>
  entries.map((entry) => entry.action);

/** The edits [entries]' Edit Song opens. */
const editsOf = (entries: readonly ItemActionEntry[]): readonly string[] =>
  entries.flatMap((entry) => (entry.action === "editSong" ? entry.edits : []));

const song = (fields: { albumId?: number; artistId?: number; favorite?: boolean } = {}) => ({
  albumId: fields.albumId ?? 1,
  artistIds: [fields.artistId ?? 10],
  favorite: fields.favorite ?? false,
});

const tracks = (
  items: ActionSubject["items"],
  rest: Partial<Omit<ActionSubject, "items" | "kind">> = {},
): ActionSubject => ({ kind: "track", items, surface: "menu", here: "/library/songs", ...rest });

/** Albums checked in the Albums grid, by their album artists. */
const albums = (artistIds: readonly number[]): ActionSubject => ({
  kind: "album",
  items: artistIds.map((artistId) => ({ artistIds: [artistId] })),
  surface: "selection",
  here: "/library/albums",
});

describe("itemActions", () => {
  test("songs, albums, artists and playlists checked together offer only what they share", () => {
    const kinds = [
      song({ albumId: 7, artistId: 10, favorite: true }),
      { albumId: 7, artistIds: [10], missingSongs: [null] },
      { artistIds: [10] },
      { hasImage: true, collaboration: "owner" as const },
    ];
    assert.deepEqual(names(itemActions({ ...mixed(kinds, "/"), onlineLookups: true })), [
      "playNext",
      "addToQueue",
      "addToPlaylist",
    ]);
  });

  test("one kind checked across Home keeps that kind's bulk actions", () => {
    assert.ok(
      names(itemActions(tracks([song(), song()], { surface: "selection" }))).includes("favorite"),
    );
    assert.ok(
      names(
        itemActions({ kind: "playlist", items: [{}, {}], surface: "selection", here: "/" }),
      ).includes("deletePlaylists"),
    );
  });

  test("a song's menu: queue it, add it to a playlist, star it, go to its album and artist, delete it", () => {
    assert.deepEqual(names(itemActions(tracks([song()]))), [
      "playNext",
      "addToQueue",
      "magicQueue",
      "addToPlaylist",
      "favorite",
      "dislike",
      "goToAlbum",
      "goToArtist",
      "editSong",
      "share",
      "delete",
    ]);
  });

  test("every song's menu offers Share, before Select; several songs, albums, artists and genres don't", () => {
    const offers = (subject: ActionSubject) => names(itemActions(subject)).includes("share");
    assert.equal(ITEM_ACTION_LABELS.share, "Share");
    assert.deepEqual(names(itemActions(tracks([song()], { selectable: true }))).slice(-3), [
      "share",
      "select",
      "delete",
    ]);
    // A missing song, a YT Music song checked beside the Library's, and an unsearched one too.
    assert.ok(offers(tracks([{ ...song(), missing: true }])));
    assert.ok(offers(tracks([{ streamed: true, artistNames: ["A"] }])));
    assert.ok(offers(tracks([{ streamed: true, unsearched: true, artistNames: ["A"] }])));
    assert.ok(!offers(tracks([song(), song()])));
    assert.ok(!offers(tracks([song()], { surface: "selection" })));
    // A playlist's menu shares it as a playlist (below).
    for (const kind of ["album", "artist", "genre"] as const)
      assert.ok(!offers({ kind, items: [{}], here: "/" }), kind);
  });

  test("the menu of a Library song, album, artist or playlist starts a Magic Queue", () => {
    const offers = (subject: ActionSubject) => names(itemActions(subject)).includes("magicQueue");
    assert.deepEqual(names(itemActions(tracks([song()]))).slice(0, 3), [
      "playNext",
      "addToQueue",
      "magicQueue",
    ]);
    assert.equal(ITEM_ACTION_LABELS.magicQueue, "Magic Queue");
    for (const kind of ["album", "artist", "playlist"] as const)
      assert.ok(offers({ kind, items: [{}], here: "/" }), kind);
    // Not a genre, the selection bar, several items, nor a song with no file here.
    assert.ok(!offers({ kind: "genre", items: [{}], here: "/" }));
    assert.ok(!offers(tracks([song()], { surface: "selection" })));
    assert.ok(!offers(tracks([song(), song()])));
    assert.ok(!offers(tracks([{ ...song(), missing: true }])));
    assert.ok(!offers(tracks([{ streamed: true, artistNames: ["A"] }])));
  });

  test("a song whose menu starts its own Magic Queue (an Other orbits song) offers it, unsearched too", () => {
    const offers = (subject: ActionSubject) => names(itemActions(subject)).includes("magicQueue");
    const unsearched = { streamed: true, unsearched: true, artistNames: ["A"] };
    assert.ok(!offers(tracks([unsearched])));
    assert.deepEqual(
      names(itemActions({ ...tracks([unsearched]), ownMagicQueue: true })).slice(0, 3),
      ["playNext", "addToQueue", "magicQueue"],
    );
    assert.ok(offers({ ...tracks([{ streamed: true, artistNames: ["A"] }]), ownMagicQueue: true }));
    // Still one song's menu, with YT Music on.
    assert.ok(!offers({ ...tracks([unsearched, unsearched]), ownMagicQueue: true }));
    assert.ok(!offers({ ...tracks([unsearched]), ownMagicQueue: true, ytMusic: false }));
  });

  test("Delete Playlist, Delete Playlists and Leave Playlist are red like Delete and Remove from Library, and no other entry is", () => {
    assert.deepEqual(
      Object.keys(ITEM_ACTION_LABELS).filter((action) => isDestructiveAction(action as ItemAction)),
      ["deletePlaylist", "deletePlaylists", "leavePlaylist", "delete", "removeFromLibrary"],
    );
  });

  test("Delete, Remove from Library and the playlist removals ask first, so the selection only ends once it's confirmed", () => {
    assert.deepEqual(
      Object.keys(ITEM_ACTION_LABELS).filter((action) => confirmsFirst(action as ItemAction)),
      ["deletePlaylist", "deletePlaylists", "leavePlaylist", "delete", "removeFromLibrary"],
    );
  });

  test("a missing song's menu: Download first, no queueing, no file to delete or write to, Remove from Library last", () => {
    const missing = { ...song(), missing: true };
    assert.deepEqual(
      names(itemActions(tracks([missing], { selectable: true, onlineLookups: true }))),
      [
        "download",
        "addToPlaylist",
        "favorite",
        "dislike",
        "goToAlbum",
        "goToArtist",
        "editSong",
        "share",
        "select",
        "removeFromLibrary",
      ],
    );
    assert.equal(ITEM_ACTION_LABELS.removeFromLibrary, "Remove from Library");
    // Like Delete, it keeps a button of its own on a crowded bar.
    const bar = itemActions(tracks([missing, missing], { surface: "selection" }));
    assert.ok(names(splitActionBar(bar, 2).bar).includes("removeFromLibrary"));
  });

  test("a missing song on its way offers Cancel Download; one that failed, Retry Download alone", () => {
    const menu = (download: NonNullable<ActionSubject["items"][number]["download"]>) =>
      names(itemActions(tracks([{ ...song(), missing: true, download }]))).slice(0, 2);
    assert.deepEqual(menu({ kind: "queued" }), ["cancelDownload", "addToPlaylist"]);
    assert.deepEqual(menu({ kind: "downloading", received: 1, total: 2 }), [
      "cancelDownload",
      "addToPlaylist",
    ]);
    assert.deepEqual(menu({ kind: "failed", reason: "notFound" }), [
      "retryDownload",
      "addToPlaylist",
    ]);
    // Too late to cancel while the file is saved.
    assert.deepEqual(menu({ kind: "saving" }), ["addToPlaylist", "favorite"]);
    assert.equal(ITEM_ACTION_LABELS.download, "Download");
    assert.equal(ITEM_ACTION_LABELS.cancelDownload, "Cancel Download");
    assert.equal(ITEM_ACTION_LABELS.retryDownload, "Retry Download");
  });

  test("missing songs checked together offer Download; a song with a file offers no download entries", () => {
    const missing = { ...song(), missing: true };
    const bar = names(itemActions(tracks([missing, missing], { surface: "selection" })));
    assert.deepEqual(bar.slice(0, 4), ["addToPlaylist", "favorite", "dislike", "download"]);
    assert.ok(!names(itemActions(tracks([song()]))).includes("download"));
    assert.ok(
      !names(itemActions(tracks([song(), song()], { surface: "selection" }))).includes("download"),
    );
  });

  test("missing songs checked with songs that have a file queue those and download the rest; neither Delete nor Remove from Library shows", () => {
    const bar = names(
      itemActions(
        tracks([song(), { ...song(), missing: true }], {
          surface: "selection",
          onlineLookups: true,
        }),
      ),
    );
    assert.deepEqual(bar, [
      "playNext",
      "addToQueue",
      "addToPlaylist",
      "favorite",
      "dislike",
      "download",
      "goToAlbum",
      "goToArtist",
    ]);
  });

  test("a song missing something offers Fix Song while online lookups are on, before Share, Select and Delete", () => {
    const fixable = { ...song(), fixable: true };
    const menu = itemActions(tracks([fixable], { selectable: true, onlineLookups: true }));
    assert.deepEqual(names(menu).slice(-4), ["editSong", "share", "select", "delete"]);
    assert.deepEqual(editsOf(menu), ["fixSong", "releaseDate"]);
    assert.equal(ITEM_ACTION_LABELS.fixSong, "Fix Song");
    assert.deepEqual(editsOf(itemActions(tracks([fixable]))), ["releaseDate"]);
    const album = itemActions({ kind: "album", items: [{}], here: "/", onlineLookups: true });
    assert.ok(!names(album).includes("fixSong"));
  });

  test("a song with lyrics, a track number, a year and a genre doesn't offer Fix Song", () => {
    const menu = itemActions(tracks([{ ...song(), fixable: false }], { onlineLookups: true }));
    assert.deepEqual(editsOf(menu), ["releaseDate"]);
  });

  test("an eligible stream can prepare sound from its menu or playing card", () => {
    for (const playing of [false, true])
      assert.deepEqual(
        ytSongActions(undefined, { missingSound: true, playing }).find(
          (e) => e.action === "editSong",
        ),
        { action: "editSong", edits: ["fixSong", "releaseDate"] },
      );
  });

  test("missing sound alone enables Fix Song, a mixed selection and saved playlist streams", () => {
    const stream = { streamed: true, needsSound: true };
    const file = { ...song(), fixable: false, needsSound: true };
    for (const item of [stream, file]) {
      assert.ok(editsOf(itemActions(tracks([item], { onlineLookups: true }))).includes("fixSong"));
      assert.ok(!editsOf(itemActions(tracks([item]))).includes("fixSong"));
    }
    assert.ok(
      names(
        itemActions(tracks([file, stream], { surface: "selection", onlineLookups: true })),
      ).includes("fixSongs"),
    );
    assert.ok(
      names(
        itemActions({
          kind: "playlist",
          here: "/library",
          surface: "menu",
          items: [{ songs: [stream] }],
          onlineLookups: true,
        }),
      ).includes("fixSongs"),
    );
  });

  test("selection offers Fix Songs when any checked song is missing something", () => {
    const bar = (fixable: readonly boolean[]) =>
      names(
        itemActions(
          tracks(
            fixable.map((each) => ({ ...song(), fixable: each })),
            { surface: "selection", onlineLookups: true },
          ),
        ),
      );
    assert.ok(bar([false, true, false]).includes("fixSongs"));
    assert.equal(ITEM_ACTION_LABELS.fixSongs, "Fix Songs");
    assert.ok(!bar([false, false]).some((action) => action.startsWith("fix")));
    // One checked song is Fix Song, as in its menu.
    assert.ok(bar([true]).includes("fixSong"));
  });

  test("an album with a song missing something offers Fix Songs in its menu", () => {
    const menu = itemActions({
      kind: "album",
      items: [{ artistIds: [10], songs: [{ fixable: false }, { fixable: true }] }],
      here: "/library/albums",
      onlineLookups: true,
    });
    assert.ok(names(menu).includes("fixSongs"));
  });

  test("a collection whose songs have everything, or with online lookups off, offers no Fix Songs", () => {
    const offers = (kind: "album" | "artist" | "genre", fixable: boolean, onlineLookups: boolean) =>
      names(
        itemActions({
          kind,
          items: [{ songs: [{ fixable: false }, { fixable }] }],
          here: "/",
          onlineLookups,
        }),
      ).some((action) => action.startsWith("fix"));
    for (const kind of ["album", "artist", "genre"] as const) {
      assert.ok(offers(kind, true, true), kind);
      assert.ok(!offers(kind, false, true), kind);
      assert.ok(!offers(kind, true, false), kind);
    }
  });

  test("a collection's missing songs and a playlist's streamed entries don't count for Fix Songs", () => {
    const offers = (songs: ActionSubject["items"]) =>
      names(
        itemActions({ kind: "playlist", items: [{ songs }], here: "/", onlineLookups: true }),
      ).includes("fixSongs");
    assert.ok(!offers([{ missing: true, fixable: true }]));
    assert.ok(!offers([{ streamed: true, fixable: true }]));
    assert.ok(!offers([{ streamed: true, unsearched: true, fixable: true }]));
    assert.ok(offers([{ streamed: true }, { missing: true, fixable: true }, { fixable: true }]));
  });

  test("a playlist's Fix Songs comes after its other entries, before Delete Playlist and Select", () => {
    const menu = itemActions({
      kind: "playlist",
      items: [{ songs: [{ fixable: true }] }],
      here: "/",
      selectable: true,
      onlineLookups: true,
    });
    assert.deepEqual(names(menu).slice(-6), [
      "renamePlaylist",
      "share",
      "makeCollaborative",
      "fixSongs",
      "deletePlaylist",
      "select",
    ]);
  });

  test("a starred song offers Remove from Favorites instead", () => {
    assert.deepEqual(
      names(itemActions(tracks([song({ favorite: true })]))).filter((name) => name.includes("av")),
      ["unfavorite"],
    );
  });

  test("for one song the selection bar offers exactly the menu's entries, Select, Magic Queue, Edit Song and Share aside", () => {
    const subject = tracks([song({ favorite: true })], { selectable: true });
    const menuOnly = new Set(["select", "magicQueue", "share", "editSong"]);
    assert.deepEqual(
      itemActions({ ...subject, surface: "selection" }),
      itemActions(subject).filter((entry) => !menuOnly.has(entry.action)),
    );
  });

  test("Go to Album and Go to Artist lead where the songs all are", () => {
    const entries = itemActions(tracks([song({ albumId: 4, artistId: 9 })]));
    assert.deepEqual(
      entries.filter((entry) => entry.action === "goToAlbum" || entry.action === "goToArtist"),
      [
        { action: "goToAlbum", albumId: 4 },
        { action: "goToArtist", artists: { kind: "open", artistId: 9 } },
      ],
    );
  });

  test("songs from different albums of one artist offer Go to Artist only", () => {
    const entries = names(
      itemActions(
        tracks([song({ albumId: 1, artistId: 5 }), song({ albumId: 2, artistId: 5 })], {
          surface: "selection",
        }),
      ),
    );
    assert.ok(!entries.includes("goToAlbum"));
    assert.ok(entries.includes("goToArtist"));
  });

  test("songs by different artists on one album offer Go to Album only", () => {
    const entries = names(
      itemActions(
        tracks([song({ albumId: 3, artistId: 5 }), song({ albumId: 3, artistId: 6 })], {
          surface: "selection",
        }),
      ),
    );
    assert.ok(entries.includes("goToAlbum"));
    assert.ok(!entries.includes("goToArtist"));
  });

  test("no Go to entry for the page you're already on", () => {
    const entries = names(
      itemActions(tracks([song({ albumId: 4, artistId: 9 })], { here: "/library/album/4" })),
    );
    assert.ok(!entries.includes("goToAlbum"));
    assert.ok(entries.includes("goToArtist"));
  });

  test("an album page's selection bar: Go to Artist when the songs share one, never Go to Album", () => {
    for (const here of ["/library/album/4", "/albums/album/4"]) {
      const shared = names(
        itemActions(
          tracks([song({ albumId: 4, artistId: 9 }), song({ albumId: 4, artistId: 9 })], {
            surface: "selection",
            here,
          }),
        ),
      );
      assert.deepEqual(shared, [
        "playNext",
        "addToQueue",
        "addToPlaylist",
        "favorite",
        "dislike",
        "goToArtist",
        "delete",
      ]);
      const mixed = names(
        itemActions(
          tracks([song({ albumId: 4, artistId: 9 }), song({ albumId: 4, artistId: 2 })], {
            surface: "selection",
            here,
          }),
        ),
      );
      assert.ok(!mixed.includes("goToAlbum"));
      assert.ok(!mixed.includes("goToArtist"));
    }
  });

  test("Favorite stars the selection unless every song in it is starred already", () => {
    const mixed = tracks([song({ favorite: true }), song()], { surface: "selection" });
    const starred = tracks([song({ favorite: true }), song({ favorite: true })], {
      surface: "selection",
    });
    assert.ok(names(itemActions(mixed)).includes("favorite"));
    assert.ok(names(itemActions(starred)).includes("unfavorite"));
    assert.ok(!names(itemActions(starred)).includes("favorite"));
  });

  test("songs opened from a playlist offer Remove from Playlist", () => {
    const inPlaylist = { ...song(), inPlaylist: true };
    assert.ok(names(itemActions(tracks([inPlaylist]))).includes("removeFromPlaylist"));
    assert.ok(!names(itemActions(tracks([song()]))).includes("removeFromPlaylist"));
  });

  test("selected albums: the menu's entries, Go to Artist only when they share an album artist, no Favorite", () => {
    assert.deepEqual(names(itemActions(albums([3, 3]))), [
      "playNext",
      "addToQueue",
      "addToPlaylist",
      "goToArtist",
    ]);
    assert.deepEqual(names(itemActions(albums([3, 4]))), [
      "playNext",
      "addToQueue",
      "addToPlaylist",
    ]);
    assert.deepEqual(
      names(
        itemActions({ kind: "album", items: [{ artistIds: [3] }], selectable: true, here: "/" }),
      ),
      ["playNext", "addToQueue", "magicQueue", "addToPlaylist", "goToArtist", "select"],
    );
  });

  test("an album with missing songs offers Download Missing Songs after Add to Playlist", () => {
    const menu = itemActions({
      kind: "album",
      items: [{ artistIds: [3], missingSongs: [null, null] }],
      selectable: true,
      here: "/",
    });
    assert.deepEqual(names(menu), [
      "playNext",
      "addToQueue",
      "magicQueue",
      "addToPlaylist",
      "downloadMissingSongs",
      "goToArtist",
      "select",
    ]);
    assert.equal(ITEM_ACTION_LABELS.downloadMissingSongs, "Download Missing Songs");
  });

  test("an album's missing songs on their way offer Cancel Download, and Retry Failed once the rest has ended", () => {
    const album = (missingSongs: ActionSubject["items"][number]["missingSongs"]) =>
      names(itemActions({ kind: "album", items: [{ missingSongs }], here: "/" })).slice(4);
    const failed = { kind: "failed", reason: "notFound" } as const;
    // All of them asked for: nothing left to download.
    assert.deepEqual(album([{ kind: "queued" }, { kind: "downloading", received: 1, total: 2 }]), [
      "cancelDownload",
    ]);
    // One still to ask for, one failed while another downloads: no Retry Failed yet.
    assert.deepEqual(album([null, failed, { kind: "queued" }]), [
      "downloadMissingSongs",
      "cancelDownload",
    ]);
    assert.deepEqual(album([failed, { kind: "saving" }]), []);
    assert.deepEqual(album([failed, failed]), ["retryFailed"]);
    assert.deepEqual(album([null, failed]), ["downloadMissingSongs", "retryFailed"]);
    assert.equal(ITEM_ACTION_LABELS.retryFailed, "Retry Failed");
    assert.equal(ITEM_ACTION_LABELS.cancelDownload, "Cancel Download");
  });

  test("an album with no missing songs offers no download entries", () => {
    for (const missingSongs of [undefined, []]) {
      assert.deepEqual(
        names(itemActions({ kind: "album", items: [{ artistIds: [3], missingSongs }], here: "/" })),
        ["playNext", "addToQueue", "magicQueue", "addToPlaylist", "goToArtist"],
      );
    }
  });

  test("one album's menu is the album menu every album has (albumMenu), Pause Downloads included", () => {
    const missingSongs = [{ kind: "queued" } as const];
    const facts = { artistIds: [3], missingSongs };
    const menu = (downloads: "running" | "paused" | undefined) =>
      names(
        itemActions({
          kind: "album",
          items: [{ ...facts, downloads }],
          selectable: true,
          ytMusic: true,
          here: "/",
        }),
      );
    assert.deepEqual(menu("running"), [
      "playNext",
      "addToQueue",
      "magicQueue",
      "addToPlaylist",
      "cancelDownload",
      "pauseDownloads",
      "goToArtist",
      "select",
    ]);
    assert.ok(menu("paused").includes("resumeDownloads"));
    assert.deepEqual(
      menu(undefined),
      albumMenu({
        source: { kind: "library", missingSongs, fixSongs: false },
        artists: { kind: "open", artistId: 3 },
        ytMusic: true,
        selectable: true,
      }).map((entry) => entry.action),
    );
    assert.equal(ITEM_ACTION_LABELS.pauseDownloads, "Pause Downloads");
    assert.equal(catalogueOf("pt-BR").itemActions.labels.resumeDownloads, "Retomar Downloads");
  });

  test("selected albums holding missing songs offer Download on the bar, for all of theirs", () => {
    const bar = itemActions({
      kind: "album",
      items: [
        { missingSongs: [] },
        { missingSongs: [{ kind: "queued" }] },
        { missingSongs: [null] },
      ],
      surface: "selection",
      here: "/library/albums",
    });
    assert.deepEqual(names(bar), [
      "playNext",
      "addToQueue",
      "addToPlaylist",
      "downloadMissingSongs",
      "cancelDownload",
    ]);
    assert.equal(actionBarLabel("downloadMissingSongs"), "Download");
    // On a crowded bar it keeps a button of its own.
    assert.ok(names(splitActionBar(bar, 4).bar).includes("downloadMissingSongs"));
    // Their songs all on their way: nothing to download.
    const asked = itemActions({
      kind: "album",
      items: [{ missingSongs: [{ kind: "queued" }] }, { missingSongs: [{ kind: "saving" }] }],
      surface: "selection",
      here: "/library/albums",
    });
    assert.ok(!names(asked).includes("downloadMissingSongs"));
  });

  test("selected artists or genres: the bar offers their menu's entries, but Select and Magic Queue", () => {
    for (const kind of ["artist", "genre"] as const) {
      const menu = names(itemActions({ kind, items: [{}], selectable: true, here: "/library" }));
      const bar = names(
        itemActions({ kind, items: [{}, {}, {}], surface: "selection", here: "/library" }),
      );
      assert.deepEqual(
        menu.filter((action) => action !== "magicQueue" && action !== "follow"),
        ["playNext", "addToQueue", "addToPlaylist", "select"],
      );
      assert.deepEqual(bar, ["playNext", "addToQueue", "addToPlaylist"]);
    }
  });

  test("a playlist's cover changes its image, and adjusts or removes it once it has one; the menu doesn't", () => {
    const menu = (hasImage?: boolean) =>
      names(itemActions({ kind: "playlist", items: [{ hasImage }], here: "/" }));
    assert.deepEqual(menu(true).slice(-4), [
      "renamePlaylist",
      "share",
      "makeCollaborative",
      "deletePlaylist",
    ]);
    for (const collaboration of ["owner", "member"] as const) {
      const entries = names(
        itemActions({ kind: "playlist", items: [{ hasImage: true, collaboration }], here: "/" }),
      );
      for (const image of ["changeImage", "adjustImage", "removeImage"])
        assert.ok(!entries.includes(image), `${collaboration}: ${image}`);
    }
    assert.deepEqual(playlistCoverActions(false), ["changeImage"]);
    assert.deepEqual(playlistCoverActions(true), ["changeImage", "adjustImage", "removeImage"]);
    assert.equal(ITEM_ACTION_LABELS.changeImage, "Change Image");
    assert.equal(ITEM_ACTION_LABELS.adjustImage, "Adjust Image");
    assert.equal(ITEM_ACTION_LABELS.removeImage, "Remove Image");
    assert.ok(!isDestructiveAction("adjustImage"));
    assert.ok(!confirmsFirst("adjustImage"));
    assert.ok(!isDestructiveAction("removeImage"));
    assert.ok(!confirmsFirst("removeImage"));
  });

  test("a playlist's cover is a button named for its image, on the phone and the computer", () => {
    for (const device of ["phone", "desktop"] as const) {
      assert.equal(catalogueOf("en", device).playlists.playlistImage, "Playlist image");
      assert.equal(catalogueOf("pt-BR", device).playlists.playlistImage, "Imagem da playlist");
    }
  });

  test("selecting a playlist doesn't offer its image entries: they're the menu's", () => {
    const bar = names(
      itemActions({
        kind: "playlist",
        items: [{ hasImage: true }],
        here: "/library/playlists",
        surface: "selection",
      }),
    );
    assert.ok(!bar.includes("changeImage"));
    assert.ok(!bar.includes("adjustImage"));
    assert.ok(!bar.includes("removeImage"));
  });

  test("selected playlists: queue them, add them to a playlist, Rename and Delete Playlist only for one", () => {
    const selected = (count: number) =>
      names(
        itemActions({
          kind: "playlist",
          items: Array.from({ length: count }, () => ({})),
          here: "/library/playlists",
          surface: "selection",
        }),
      );
    assert.deepEqual(selected(1), [
      "playNext",
      "addToQueue",
      "addToPlaylist",
      "renamePlaylist",
      "deletePlaylist",
    ]);
    assert.deepEqual(selected(3), ["playNext", "addToQueue", "addToPlaylist", "deletePlaylists"]);
    assert.equal(ITEM_ACTION_LABELS.deletePlaylists, "Delete Playlists");
  });

  test("a genre or artist: queue it and add it to a playlist", () => {
    assert.deepEqual(names(itemActions({ kind: "genre", items: [{}], here: "/" })), [
      "playNext",
      "addToQueue",
      "addToPlaylist",
    ]);
    // An artist's menu is the one every artist has (`artistMenu`): Magic Queue and Follow too.
    assert.deepEqual(names(itemActions({ kind: "artist", items: [{}], here: "/" })), [
      "playNext",
      "addToQueue",
      "magicQueue",
      "addToPlaylist",
      "follow",
    ]);
  });

  test("one artist's menu is the artist menu (`artistMenu`): Follow, or Following once followed", () => {
    const menu = (item: ActionSubject["items"][number]) =>
      names(
        itemActions({
          kind: "artist",
          items: [item],
          here: "/library",
          selectable: true,
          onlineLookups: true,
        }),
      );
    assert.deepEqual(menu({ songs: [{ fixable: true }] }), [
      "playNext",
      "addToQueue",
      "magicQueue",
      "addToPlaylist",
      "follow",
      "fixSongs",
      "select",
    ]);
    assert.deepEqual(menu({ followed: true }), [
      "playNext",
      "addToQueue",
      "magicQueue",
      "addToPlaylist",
      "following",
      "select",
    ]);
    // An artist's menu never links to an artist: it is about one.
    assert.ok(!menu({ artistIds: [1] }).includes("goToArtist"));
    assert.equal(ITEM_ACTION_LABELS.follow, "Follow");
    assert.equal(ITEM_ACTION_LABELS.following, "Following");
  });

  test("an empty selection offers nothing", () => {
    assert.deepEqual(itemActions(tracks([], { surface: "selection" })), []);
  });
});

/** Albums and songs checked together on an artist's page. */
const mixed = (items: ActionSubject["items"], here = "/library/artist/10"): ActionSubject => ({
  kind: "mixed",
  items,
  surface: "selection",
  here,
});

describe("Go to Artist on a collaboration", () => {
  const goTo = (subject: ActionSubject) =>
    itemActions(subject).find((entry) => entry.action === "goToArtist");

  test("a song by Ariana Grande and Doja Cat offers both to pick from, in credit order", () => {
    assert.deepEqual(goTo(tracks([{ albumId: 1, artistIds: [7, 8] }])), {
      action: "goToArtist",
      artists: { kind: "choose", artistIds: [7, 8] },
    });
  });

  test("on one of their pages the other is left, so Go to Artist opens them straight away", () => {
    for (const here of ["/library/artist/7", "/artists/artist/7"]) {
      assert.deepEqual(goTo(tracks([{ albumId: 1, artistIds: [7, 8] }], { here })), {
        action: "goToArtist",
        artists: { kind: "open", artistId: 8 },
      });
    }
  });

  test("a choice leaves out the page you're on", () => {
    const entry = goTo(
      tracks([{ albumId: 1, artistIds: [7, 8, 9] }], { here: "/library/artist/8" }),
    );
    assert.deepEqual(entry, {
      action: "goToArtist",
      artists: { kind: "choose", artistIds: [7, 9] },
    });
  });

  test("an album with several album artists offers them the same way", () => {
    const album = (here: string): ActionSubject => ({
      kind: "album",
      items: [{ artistIds: [3, 4] }],
      here,
    });
    assert.deepEqual(goTo(album("/library/albums")), {
      action: "goToArtist",
      artists: { kind: "choose", artistIds: [3, 4] },
    });
    assert.deepEqual(goTo(album("/library/artist/3")), {
      action: "goToArtist",
      artists: { kind: "open", artistId: 4 },
    });
  });

  test("selected songs offer it only when they share the same artists, in any order", () => {
    const selection = (...artistIds: (readonly number[])[]) =>
      goTo(
        tracks(
          artistIds.map((ids) => ({ albumId: 1, artistIds: ids })),
          { surface: "selection" },
        ),
      );
    assert.deepEqual(selection([7, 8], [8, 7]), {
      action: "goToArtist",
      artists: { kind: "choose", artistIds: [7, 8] },
    });
    assert.equal(selection([7, 8], [7]), undefined);
    assert.equal(selection([7], [7, 8]), undefined);
    assert.equal(selection([7, 8], [7, 9]), undefined);
    assert.equal(selection([7, 8], []), undefined);
  });
});

describe("artistLink", () => {
  test("Now Playing's artist line: one artist opens straight away, several are a choice", () => {
    assert.deepEqual(artistLink([5], "/library/songs"), { kind: "open", artistId: 5 });
    assert.deepEqual(artistLink([5, 6], "/library/songs"), {
      kind: "choose",
      artistIds: [5, 6],
    });
  });

  test("leaves out the artist page you're on, and leads nowhere when that was the only one", () => {
    assert.deepEqual(artistLink([5, 6], "/library/artist/5"), { kind: "open", artistId: 6 });
    assert.equal(artistLink([5], "/artists/artist/5"), undefined);
    assert.equal(artistLink([], "/library/songs"), undefined);
  });
});

describe("itemActions on albums and songs checked together", () => {
  test("offers the entries an album's and a song's menus share, not Favorite or Delete", () => {
    const entries = itemActions(mixed([{ albumId: 2, artistIds: [10] }, song({ favorite: true })]));
    assert.deepEqual(names(entries), ["playNext", "addToQueue", "addToPlaylist"]);
  });

  test("no Go to Artist or Go to Album, even when they share them", () => {
    const sameArtist = [{ albumId: 2, artistIds: [10] }, song({ albumId: 1, artistId: 10 })];
    const sameAlbum = [{ albumId: 2, artistIds: [30] }, song({ albumId: 2, artistId: 30 })];
    for (const items of [sameArtist, sameAlbum])
      assert.deepEqual(names(itemActions(mixed(items, "/library/albums"))), [
        "playNext",
        "addToQueue",
        "addToPlaylist",
      ]);
  });

  test("a YT Music song checked beside an album offers only their shared actions", () => {
    const entries = itemActions({
      ...mixed([
        { albumId: 2, artistIds: [10] },
        { streamed: true, artistNames: ["Justice"] },
      ]),
      surface: "selection",
    });
    assert.deepEqual(names(entries), ["playNext", "addToQueue", "addToPlaylist"]);
  });
});

/** A YT Music song, streamed, credited to [artistNames]. */
const streamed = (...artistNames: string[]) => ({ streamed: true, artistNames });

describe("itemActions on YT Music songs checked with the Library's", () => {
  test("they join the queue and playlists, star and download; Fix Songs and Delete are the files'", () => {
    const bar = itemActions(
      tracks([{ ...song({ favorite: true }), fixable: true }, streamed("Justice")], {
        surface: "selection",
        onlineLookups: true,
      }),
    );
    assert.deepEqual(names(bar), [
      "playNext",
      "addToQueue",
      "addToPlaylist",
      "favorite",
      "dislike",
      "download",
    ]);
  });

  test("a streamed song starred (its download asked for) counts as a favorite", () => {
    const starred = { ...streamed("Justice"), favorite: true };
    const bar = (...items: ActionSubject["items"]) =>
      names(itemActions(tracks(items, { surface: "selection" })));
    assert.ok(bar(song({ favorite: true }), starred).includes("unfavorite"));
    assert.ok(bar(song({ favorite: true }), streamed("Justice")).includes("favorite"));
    assert.ok(names(itemActions(tracks([starred]))).includes("unfavorite"));
  });

  test("a playlist's YT Music entries checked with its Library songs can be removed from it", () => {
    const bar = itemActions(
      tracks(
        [song({ favorite: true }), streamed("Justice")].map((item) => ({
          ...item,
          inPlaylist: true,
        })),
        {
          surface: "selection",
        },
      ),
    );
    assert.deepEqual(names(bar), [
      "playNext",
      "addToQueue",
      "addToPlaylist",
      "favorite",
      "dislike",
      "removeFromPlaylist",
      "download",
    ]);
  });

  test("streamed songs alone offer what they offer beside the Library's", () => {
    const bar = itemActions(
      tracks([streamed("Justice"), streamed("Daft Punk")], { surface: "selection" }),
    );
    assert.deepEqual(names(bar), [
      "playNext",
      "addToQueue",
      "addToPlaylist",
      "favorite",
      "dislike",
      "download",
    ]);
  });

  test("Download shows only while a checked song isn't downloaded", () => {
    const bar = (...items: ActionSubject["items"]) =>
      names(itemActions(tracks(items, { surface: "selection" })));
    // Downloaded since Search listed it: the Library has its file now.
    assert.ok(!bar(song(), { ...streamed("Justice"), downloaded: true }).includes("download"));
    assert.ok(bar({ ...song(), missing: true }, streamed("Justice")).includes("download"));
    // The long-press menu has its own download entries; Download is the bar's.
    assert.ok(!names(itemActions(tracks([streamed("Justice")]))).includes("download"));
  });

  test("a playlist's unsearched entries take what a YT Music entry takes but the star, which needs its video", () => {
    const unsearched = { ...streamed("Justice"), unsearched: true, inPlaylist: true };
    const bar = itemActions(tracks([unsearched, unsearched], { surface: "selection" }));
    assert.deepEqual(names(bar), [
      "playNext",
      "addToQueue",
      "addToPlaylist",
      "removeFromPlaylist",
      "download",
    ]);
    const menu = itemActions(tracks([unsearched], { selectable: true }));
    assert.deepEqual(names(menu), [
      "playNext",
      "addToQueue",
      "addToPlaylist",
      "removeFromPlaylist",
      "editSong",
      "share",
      "select",
    ]);
  });

  test("starred unsearched songs (Favorites' rows) offer Remove from Favorites, still no Dislike", () => {
    const starred = { ...streamed("Justice"), unsearched: true, favorite: true };
    const bar = names(itemActions(tracks([starred, { favorite: true }], { surface: "selection" })));
    assert.ok(bar.includes("unfavorite"));
    assert.ok(!bar.includes("favorite"));
    assert.ok(!bar.includes("dislike"));
    const unstarred = { ...streamed("Justice"), unsearched: true };
    const mixed = names(itemActions(tracks([starred, unstarred], { surface: "selection" })));
    assert.ok(!mixed.includes("unfavorite") && !mixed.includes("favorite"));
  });
});

describe("Go to Artist on YT Music songs checked with the Library's", () => {
  const daftPunk = { id: 10, name: "Daft Punk" };
  /** The Library has Daft Punk (artist 10), not Justice. */
  const libraryArtist = (name: string) => (name === "Daft Punk" ? daftPunk : null);
  const goTo = (
    items: ActionSubject["items"],
    { enabled = true, here = "/search", ytArtistHere = null as string | null } = {},
  ) =>
    itemActions({
      kind: "track",
      items,
      surface: "selection",
      here,
      streamedArtists: { libraryArtist, enabled, ytArtistHere },
    }).find((entry) => entry.action === "goToArtist");

  test("a Library song and a streamed one by the same Library artist open their page, integrated", () => {
    assert.deepEqual(goTo([song({ artistId: 10 }), streamed("Daft Punk")]), {
      action: "goToArtist",
      streamedArtists: { kind: "open", target: { kind: "library", artist: daftPunk } },
    });
  });

  test("streamed songs by an artist the Library lacks open the YouTube Music artist page", () => {
    assert.deepEqual(goTo([streamed("Justice"), streamed("Justice")]), {
      action: "goToArtist",
      streamedArtists: { kind: "open", target: { kind: "yt", name: "Justice" } },
    });
  });

  test("a shared collaboration is a choice, in the first streamed song's credit order", () => {
    assert.equal(goTo([song({ artistId: 10 }), streamed("Justice", "Daft Punk")]), undefined);
    assert.deepEqual(goTo([streamed("Justice", "Daft Punk"), streamed("Daft Punk", "Justice")]), {
      action: "goToArtist",
      streamedArtists: {
        kind: "choose",
        targets: [
          { kind: "yt", name: "Justice" },
          { kind: "library", artist: daftPunk },
        ],
      },
    });
  });

  test("songs by different artists, YT Music off or the artist page you're on offer none", () => {
    assert.equal(goTo([song({ artistId: 10 }), streamed("Justice")]), undefined);
    assert.equal(goTo([song({ artistId: 11 }), streamed("Daft Punk")]), undefined);
    assert.equal(
      goTo([song({ artistId: 10 }), streamed("Daft Punk")], { enabled: false }),
      undefined,
    );
    assert.equal(
      goTo([streamed("Justice"), streamed("Justice")], { ytArtistHere: "Justice" }),
      undefined,
    );
    assert.equal(
      goTo([song({ artistId: 10 }), streamed("Daft Punk")], { here: "/library/artist/10" }),
      undefined,
    );
  });

  test("streamed songs whose artists can't be told offer none", () => {
    const bar = itemActions(
      tracks([streamed("Justice"), streamed("Justice")], { surface: "selection" }),
    );
    assert.ok(!names(bar).includes("goToArtist"));
  });
});

describe("commonKind", () => {
  test("items of one kind keep it", () => {
    assert.equal(commonKind(["track", "track"]), "track");
    assert.equal(commonKind(["album"]), "album");
  });

  test("albums and songs together are mixed", () => {
    assert.equal(commonKind(["album", "track", "album"]), "mixed");
  });
});

describe("splitActionBar", () => {
  const bar = (actions: readonly ItemAction[], slots = 5) => {
    const split = splitActionBar(
      actions.map((action) => ({ action })),
      slots,
    );
    return { bar: split.bar.map((e) => e.action), more: split.more.map((e) => e.action) };
  };

  test("every entry gets a button when they fit", () => {
    assert.deepEqual(bar(["playNext", "addToQueue", "addToPlaylist", "goToArtist"]), {
      bar: ["playNext", "addToQueue", "addToPlaylist", "goToArtist"],
      more: [],
    });
  });

  test("past the slots, the rest goes behind More, in order; a song selection keeps Delete on the bar", () => {
    assert.deepEqual(
      bar([
        "playNext",
        "addToQueue",
        "addToPlaylist",
        "favorite",
        "goToAlbum",
        "goToArtist",
        "delete",
      ]),
      {
        bar: ["playNext", "addToQueue", "addToPlaylist", "favorite", "delete"],
        more: ["goToAlbum", "goToArtist"],
      },
    );
  });

  test("a playlist's tracks keep every primary action and Delete on the bar, More taking a seventh slot", () => {
    assert.deepEqual(
      bar([
        "playNext",
        "addToQueue",
        "addToPlaylist",
        "unfavorite",
        "removeFromPlaylist",
        "goToAlbum",
        "goToArtist",
        "delete",
      ]),
      {
        bar: [
          "playNext",
          "addToQueue",
          "addToPlaylist",
          "unfavorite",
          "removeFromPlaylist",
          "delete",
        ],
        more: ["goToAlbum", "goToArtist"],
      },
    );
    assert.deepEqual(
      bar(["playNext", "addToQueue", "addToPlaylist", "favorite", "removeFromPlaylist", "delete"]),
      {
        bar: [
          "playNext",
          "addToQueue",
          "addToPlaylist",
          "favorite",
          "removeFromPlaylist",
          "delete",
        ],
        more: [],
      },
    );
  });

  test("secondary entries fill spare slots before More", () => {
    assert.deepEqual(
      bar(["playNext", "addToQueue", "goToAlbum", "goToArtist", "renamePlaylist", "delete"]),
      {
        bar: ["playNext", "addToQueue", "goToAlbum", "delete"],
        more: ["goToArtist", "renamePlaylist"],
      },
    );
  });
});

describe("actionBarLabel", () => {
  test("long labels get a short caption for a bar button; the rest keep their label", () => {
    assert.equal(actionBarLabel("removeFromPlaylist"), "Remove");
    // A soft hyphen: on a crowded bar it breaks as "Un-" / "favorite" rather than shrinking.
    assert.equal(actionBarLabel("unfavorite"), "Un\u00ADfavorite");
    assert.equal(actionBarLabel("playNext"), "Play Next");
    assert.equal(actionBarLabel("addToPlaylist"), "Add to Playlist");
  });
});

describe("ytSongActions", () => {
  test("a YT Music song can join the queue and playlists, mixed with the Library's songs", () => {
    assert.deepEqual(
      ytSongActions().map((entry) => entry.action),
      ["playNext", "addToQueue", "addToPlaylist", "editSong", "share"],
    );
  });

  test("with YT Music on it starts a Magic Queue, after the queue entries as a Library song's does", () => {
    const actions = (options: YtSongActionOptions) =>
      ytSongActions(undefined, options).map((entry) => entry.action);
    assert.deepEqual(actions({ ytMusic: true }), [
      "playNext",
      "addToQueue",
      "magicQueue",
      "addToPlaylist",
      "editSong",
      "share",
    ]);
    // Playing, it still does, as the playing Library song's menu does.
    assert.deepEqual(actions({ ytMusic: true, playing: true }), [
      "partyRequests",
      "related",
      "magicQueue",
      "addToPlaylist",
      "editSong",
      "share",
    ]);
    assert.ok(!actions({ ytMusic: false }).includes("magicQueue"));
    assert.ok(!actions({}).includes("magicQueue"));
  });

  test("it offers Go to Artist, leading where the streamed song's artist link does", () => {
    const artists = { kind: "open", target: { kind: "yt", name: "Justice" } } as const;
    assert.deepEqual(ytSongActions(artists), [
      { action: "playNext" },
      { action: "addToQueue" },
      { action: "addToPlaylist" },
      { action: "goToArtist", artists },
      { action: "editSong", edits: ["releaseDate"] },
      { action: "share" },
    ]);
  });

  test("its only artist being the page you're on, there's no Go to Artist", () => {
    assert.deepEqual(
      ytSongActions({ kind: "here" }).map((entry) => entry.action),
      ["playNext", "addToQueue", "addToPlaylist", "editSong", "share"],
    );
  });

  test("it can be starred, which downloads it, as a Library song's menu stars it", () => {
    const actions = (options: YtSongActionOptions) =>
      ytSongActions(undefined, options).map((entry) => entry.action);
    assert.deepEqual(actions({ favorite: false, inPlaylist: true }), [
      "playNext",
      "addToQueue",
      "addToPlaylist",
      "favorite",
      "removeFromPlaylist",
      "editSong",
      "share",
    ]);
    assert.deepEqual(actions({ favorite: true }), [
      "playNext",
      "addToQueue",
      "addToPlaylist",
      "unfavorite",
      "editSong",
      "share",
    ]);
  });

  test("shown in a playlist, it can be removed from it, as a Library song can", () => {
    const artists = { kind: "open", target: { kind: "yt", name: "Justice" } } as const;
    assert.deepEqual(
      ytSongActions(artists, { inPlaylist: true }).map((entry) => entry.action),
      [
        "playNext",
        "addToQueue",
        "addToPlaylist",
        "removeFromPlaylist",
        "goToArtist",
        "editSong",
        "share",
      ],
    );
  });

  test("a song with a YT Music album offers Go to Album, before Go to Artist, leading to it", () => {
    const artists = { kind: "open", target: { kind: "yt", name: "Justice" } } as const;
    assert.deepEqual(ytSongActions(artists, { album: "MPREb_cross", ytMusic: true }), [
      { action: "playNext" },
      { action: "addToQueue" },
      { action: "magicQueue" },
      { action: "addToPlaylist" },
      { action: "goToAlbum", album: "MPREb_cross" },
      { action: "goToArtist", artists },
      { action: "editSong", edits: ["releaseDate"] },
      { action: "share" },
    ]);
  });

  test("on its album's own page there's no Go to Album; another album's page offers it", () => {
    const actions = (ytAlbumHere: string) =>
      ytSongActions(undefined, { album: "MPREb_cross", ytAlbumHere, ytMusic: true }).map(
        (entry) => entry.action,
      );
    assert.deepEqual(actions("MPREb_cross"), [
      "playNext",
      "addToQueue",
      "magicQueue",
      "addToPlaylist",
      "editSong",
      "share",
    ]);
    assert.deepEqual(actions("MPREb_other"), [
      "playNext",
      "addToQueue",
      "magicQueue",
      "addToPlaylist",
      "goToAlbum",
      "editSong",
      "share",
    ]);
  });

  test("opened from a list that can select, it offers Select last, as a Library song's menu does", () => {
    const artists = { kind: "open", target: { kind: "yt", name: "Justice" } } as const;
    assert.deepEqual(
      ytSongActions(artists, { selectable: true }).map((entry) => entry.action),
      ["playNext", "addToQueue", "addToPlaylist", "goToArtist", "editSong", "share", "select"],
    );
    assert.ok(!ytSongActions(artists).some((entry) => entry.action === "select"));
  });

  test("a song without an album, or with YT Music off (a playlist's entry), has no Go to Album", () => {
    const actions = (options: YtSongActionOptions) =>
      ytSongActions(undefined, options).map((entry) => entry.action);
    const queue = ["playNext", "addToQueue", "addToPlaylist", "editSong", "share"];
    const magic = ["playNext", "addToQueue", "magicQueue", "addToPlaylist", "editSong", "share"];
    assert.deepEqual(actions({ album: null, ytMusic: true }), magic);
    assert.deepEqual(actions({ album: "", ytMusic: true }), magic);
    assert.deepEqual(actions({ ytMusic: true }), magic);
    assert.deepEqual(actions({ album: "MPREb_cross", ytMusic: false }), queue);
    assert.deepEqual(actions({ album: "MPREb_cross", inPlaylist: true }), [
      "playNext",
      "addToQueue",
      "addToPlaylist",
      "removeFromPlaylist",
      "editSong",
      "share",
    ]);
  });
});

describe("Edit Song", () => {
  test("every one-song menu has one Edit Song in place of Fix Song and Release Date; a selection keeps its own", () => {
    const fixable = { ...song(), fixable: true };
    const edits = (entries: readonly { readonly action: string }[]) =>
      entries.filter(({ action }) => ["fixSong", "releaseDate", "editSong"].includes(action));
    for (const [item, planned] of [
      [fixable, ["fixSong", "releaseDate"]],
      [song(), ["releaseDate"]],
      [{ ...song(), missing: true }, ["releaseDate"]],
      [{ streamed: true }, ["releaseDate"]],
      [{ streamed: true, unsearched: true }, ["releaseDate"]],
    ] as const)
      assert.deepEqual(edits(itemActions(tracks([item], { onlineLookups: true }))), [
        { action: "editSong", edits: planned },
      ]);
    for (const missingSound of [true, false])
      assert.deepEqual(edits(ytSongActions(undefined, { missingSound })), [
        { action: "editSong", edits: missingSound ? ["fixSong", "releaseDate"] : ["releaseDate"] },
      ]);
    const checked = tracks([fixable, fixable], { surface: "selection", onlineLookups: true });
    assert.ok(names(itemActions(checked)).includes("fixSongs"));
    assert.ok(!names(itemActions(checked)).includes("editSong"));
  });

  test("Edit Song's edits stand apart, in its place, for a surface without its card", () => {
    const entries = itemActions(
      tracks([{ ...song(), fixable: true }], { selectable: true, onlineLookups: true }),
    );
    assert.deepEqual(names(separateSongEdits(entries)).slice(-5), [
      "fixSong",
      "releaseDate",
      "share",
      "select",
      "delete",
    ]);
  });
});

describe("the playing song's menu", () => {
  test("Edit Song groups the applicable edits, with Fix Song only for fixable files while lookups are on", () => {
    for (const [item, onlineLookups, edits] of [
      [{ ...song(), fixable: true }, true, ["fixSong", "releaseDate"]],
      [{ ...song(), fixable: true }, false, ["releaseDate"]],
      [song(), true, ["releaseDate"]],
      [{ ...song(), missing: true, fixable: true }, true, ["releaseDate"]],
      [{ ...song(), streamed: true, fixable: true }, true, ["releaseDate"]],
    ] as const) {
      const entries = itemActions(tracks([item], { playing: true, onlineLookups }));
      assert.deepEqual(
        entries.find((entry) => entry.action === "editSong"),
        { action: "editSong", edits },
      );
      assert.ok(!names(entries).includes("fixSong"));
      assert.ok(!names(entries).includes("releaseDate"));
      assert.equal(names(entries)[names(entries).indexOf("share") - 1], "editSong");
    }
    assert.deepEqual(
      ytSongActions(undefined, { playing: true }).find((entry) => entry.action === "editSong"),
      {
        action: "editSong",
        edits: ["releaseDate"],
      },
    );
    assert.equal(catalogueOf("en").itemActions.labels.editSong, "Edit Song…");
    assert.equal(catalogueOf("pt-BR").itemActions.labels.editSong, "Editar música…");
  });
  test("the playing song leaves starring to Now Playing; list menus and selection keep it", () => {
    for (const favorite of [false, true]) {
      const item = song({ favorite });
      const star = favorite ? "unfavorite" : "favorite";
      const playing = names(itemActions(tracks([item], { playing: true })));
      assert.ok(!playing.includes(star));
      assert.ok(playing.includes("dislike"));
      assert.ok(names(itemActions(tracks([item]))).includes(star));
      assert.ok(
        names(itemActions(tracks([item], { surface: "selection", playing: true }))).includes(star),
      );
      assert.ok(
        !ytSongActions(undefined, { playing: true, favorite }).some(
          (entry) => entry.action === star,
        ),
      );
      assert.ok(ytSongActions(undefined, { favorite }).some((entry) => entry.action === star));
    }
  });
  test("a Library song that's playing keeps its links and sharing beside Party Requests and Edit Song", () => {
    const menu = names(itemActions(tracks([song({ favorite: false })])));
    assert.ok(menu.includes("playNext") && menu.includes("addToQueue"));
    const playing = names(itemActions(tracks([song({ favorite: false })], { playing: true })));
    assert.deepEqual(playing, [
      "partyRequests",
      "magicQueue",
      "addToPlaylist",
      "dislike",
      "goToAlbum",
      "goToArtist",
      "editSong",
      "share",
      "delete",
    ]);
    for (const action of ["addToPlaylist", "magicQueue", "goToAlbum", "goToArtist", "share"])
      assert.ok(playing.includes(action), action);
  });

  test("a streamed song's card leads to its YT Music album, when it has one and YT Music is on", () => {
    const streamed = { streamed: true, artistNames: ["Justice"], ytAlbum: "MPREb_cross" };
    const toAlbum = (
      item: ActionSubject["items"][number],
      rest: Parameters<typeof tracks>[1] = {},
    ) =>
      itemActions(tracks([item], { playing: true, ytMusic: true, ...rest })).filter(
        ({ action }) => action === "goToAlbum",
      );
    assert.deepEqual(toAlbum(streamed), [{ action: "goToAlbum", album: "MPREb_cross" }]);
    for (const ytAlbum of [undefined, null, ""])
      assert.deepEqual(toAlbum({ ...streamed, ytAlbum }), []);
    assert.deepEqual(toAlbum(streamed, { ytMusic: false }), []);
    assert.deepEqual(toAlbum(streamed, { ytAlbumHere: "MPREb_cross" }), []);
  });

  test("a streamed song's card starts a Magic Queue with YT Music on; other menus and selections don't change", () => {
    const streamed = { streamed: true, artistNames: ["Justice"] };
    const offers = (
      item: ActionSubject["items"][number],
      rest: Parameters<typeof tracks>[1],
      count = 1,
    ) => names(itemActions(tracks(Array(count).fill(item), rest))).includes("magicQueue");
    assert.deepEqual(
      names(itemActions(tracks([streamed], { playing: true, ytMusic: true }))).slice(0, 4),
      ["partyRequests", "related", "magicQueue", "addToPlaylist"],
    );
    assert.ok(!offers(streamed, { playing: true, ytMusic: false }));
    assert.ok(!offers(streamed, { ytMusic: true }));
    assert.ok(!offers(streamed, { playing: true, ytMusic: true, surface: "selection" }));
    assert.ok(!offers(streamed, { playing: true, ytMusic: true }, 2));
    // An unsearched entry has no video to grow from, and a missing song only its download.
    assert.ok(!offers({ ...streamed, unsearched: true }, { playing: true, ytMusic: true }));
    assert.ok(!offers({ ...song(), missing: true }, { playing: true, ytMusic: true }));
  });

  test("a YT Music song that's playing keeps its links and sharing beside Party Requests and Edit Song", () => {
    const artists = { kind: "open", target: { kind: "yt", name: "Justice" } } as const;
    const options = { album: "MPREb_cross", ytMusic: true, favorite: false } as const;
    assert.deepEqual(
      ytSongActions(artists, { ...options, playing: true }).map((entry) => entry.action),
      [
        "partyRequests",
        "related",
        "magicQueue",
        "addToPlaylist",
        "goToAlbum",
        "goToArtist",
        "editSong",
        "share",
      ],
    );
    assert.deepEqual(
      ytSongActions(artists, { ...options, playing: false }).map((entry) => entry.action),
      [
        "playNext",
        "addToQueue",
        "magicQueue",
        "addToPlaylist",
        "favorite",
        "goToAlbum",
        "goToArtist",
        "editSong",
        "share",
      ],
    );
  });

  test("desktop playing menus keep Favorite, Fix Song and Release Date instead of the phone Edit Song card", () => {
    assert.deepEqual(
      separateSongEdits(
        ytSongActions(undefined, {
          missingSound: true,
          playing: true,
          favorite: false,
          surface: "desktop",
        }),
      ).map((entry) => entry.action),
      ["partyRequests", "addToPlaylist", "favorite", "fixSong", "releaseDate", "share"],
    );
  });
});

const offersRelated = (entries: readonly { readonly action: string }[]) =>
  entries.some((entry) => entry.action === "related");

describe("Related", () => {
  test("the playing song's card opens it right after Party Requests, with YouTube Music on", () => {
    const playing = names(itemActions(tracks([song()], { playing: true, ytMusic: true })));
    assert.deepEqual(playing.slice(0, 2), ["partyRequests", "related"]);
    const artists = { kind: "open", target: { kind: "yt", name: "Justice" } } as const;
    assert.deepEqual(
      ytSongActions(artists, { ytMusic: true, playing: true })
        .map((entry) => entry.action)
        .slice(0, 2),
      ["partyRequests", "related"],
    );
  });

  test("with YouTube Music off the playing song's card doesn't offer it", () => {
    assert.ok(!offersRelated(itemActions(tracks([song()], { playing: true, ytMusic: false }))));
    assert.ok(!offersRelated(itemActions(tracks([song()], { playing: true }))));
    assert.ok(!offersRelated(ytSongActions(undefined, { playing: true, ytMusic: false })));
    assert.ok(!offersRelated(ytSongActions(undefined, { playing: true })));
  });

  test("songs that aren't playing don't offer it, in a menu or in selection", () => {
    assert.ok(!offersRelated(itemActions(tracks([song()], { ytMusic: true }))));
    assert.ok(
      !offersRelated(
        itemActions(tracks([song(), song()], { surface: "selection", ytMusic: true })),
      ),
    );
    assert.ok(!offersRelated(ytSongActions(undefined, { ytMusic: true, selectable: true })));
    assert.ok(!offersRelated(itemActions({ ...albums([10]), surface: "menu", ytMusic: true })));
  });

  test("its label is the catalogue's Related text", () => {
    assert.equal(ITEM_ACTION_LABELS.related, catalogueOf("en").playbackText.related);
    assert.equal(
      catalogueOf("pt-BR").itemActions.labels.related,
      catalogueOf("pt-BR").playbackText.related,
    );
  });
});

describe("isCollectionKind", () => {
  test("albums, artists, playlists and genres hold songs; tracks and mixed checks don't", () => {
    // A playlist's menu shares it as a playlist (below).
    for (const kind of ["album", "artist", "genre"] as const) {
      assert.equal(isCollectionKind(kind), true, kind);
    }
    for (const kind of ["track", "mixed"] as const) {
      assert.equal(isCollectionKind(kind), false, kind);
    }
  });
});

test("YouTube Music off removes Magic Queue from every Library seed menu", () => {
  for (const kind of ["track", "album", "artist", "playlist"] as const) {
    assert.equal(
      itemActions({
        kind,
        items: [{ favorite: false, albumId: 1, artistIds: [1] }],
        here: "/",
        ytMusic: false,
      }).some((entry) => entry.action === "magicQueue"),
      false,
    );
  }
});

describe("menu labels in Portuguese", () => {
  test("every entry has the glossary's Portuguese, and bar captions stay short", () => {
    const { labels } = catalogueOf("pt-BR").itemActions;
    assert.equal(labels.playNext, "Reproduzir a seguir");
    assert.equal(labels.addToPlaylist, "Adicionar à playlist");
    assert.equal(labels.goToAlbum, "Ir para o álbum");
    assert.equal(labels.removeFromLibrary, "Remover da Biblioteca");
    assert.equal(actionBarLabel("removeFromPlaylist", "pt-BR"), "Remover");
    assert.equal(actionBarLabel("unfavorite", "pt-BR"), "Des\u00adfavoritar");
    assert.equal(actionBarLabel("share", "pt-BR"), "Compartilhar");
  });
});

const offersReleaseDate = (entries: readonly ItemActionEntry[]) =>
  separateSongEdits(entries).some((entry) => entry.action === "releaseDate");

describe("Release Date", () => {
  test("one song's menu offers it, before Share, whatever kind of song it is", () => {
    for (const item of [song(), { missing: true }, { streamed: true }, { unsearched: true }]) {
      const entries = names(separateSongEdits(itemActions(tracks([item]))));
      assert.equal(entries[entries.indexOf("share") - 1], "releaseDate", JSON.stringify(item));
    }
    const yt = separateSongEdits(ytSongActions()).map((entry) => entry.action);
    assert.equal(yt[yt.indexOf("share") - 1], "releaseDate");
  });

  test("several songs, the selection bar and collections don't", () => {
    assert.ok(!offersReleaseDate(itemActions(tracks([song(), song()]))));
    assert.ok(!offersReleaseDate(itemActions(tracks([song()], { surface: "selection" }))));
    assert.ok(!offersReleaseDate(itemActions(albums([1]))));
  });

  test("says so in both languages", () => {
    assert.equal(ITEM_ACTION_LABELS.releaseDate, "Release Date");
    assert.equal(catalogueOf("pt-BR").itemActions.labels.releaseDate, "Data de lançamento");
    // With the date the song has, as precise as it's known (`formatReleaseDate`).
    assert.equal(
      catalogueOf("en").itemActions.releaseDateIs("June 1985"),
      "Release Date · June 1985",
    );
    assert.equal(
      catalogueOf("pt-BR").itemActions.releaseDateIs("junho de 1985"),
      "Data de lançamento · junho de 1985",
    );
  });
});

describe("Dislike", () => {
  const after = (entries: readonly string[], action: string): string | undefined =>
    entries[entries.indexOf(action) + 1];

  test("a Library song's menu offers it after Favorite, by its state", () => {
    assert.equal(after(names(itemActions(tracks([song()]))), "favorite"), "dislike");
    assert.equal(
      after(names(itemActions(tracks([{ ...song(), disliked: true }]))), "favorite"),
      "removeDislike",
    );
    for (const item of [{ missing: true }, { streamed: true }])
      assert.ok(names(itemActions(tracks([item]))).includes("dislike"), JSON.stringify(item));
  });

  test("checked songs offer Remove dislike only when all are disliked", () => {
    const disliked = { ...song(), disliked: true };
    const bar = (...items: ActionSubject["items"]) =>
      names(itemActions(tracks(items, { surface: "selection" })));
    assert.ok(bar(disliked, disliked).includes("removeDislike"));
    assert.ok(bar(disliked, song()).includes("dislike"));
    assert.ok(!bar(disliked, song()).includes("removeDislike"));
  });

  test("an unsearched entry has no song to dislike yet, and collections have none", () => {
    assert.ok(!names(itemActions(tracks([{ unsearched: true }]))).includes("dislike"));
    assert.ok(!names(itemActions(albums([1]))).includes("dislike"));
  });

  test("a YT Music song's menu offers it after Favorite, by its state", () => {
    const yt = (disliked: boolean | undefined) =>
      ytSongActions(undefined, { favorite: false, disliked }).map((entry) => entry.action);
    assert.equal(after(yt(false), "favorite"), "dislike");
    assert.equal(after(yt(true), "favorite"), "removeDislike");
    assert.ok(!yt(undefined).includes("dislike"));
    assert.ok(!yt(undefined).includes("removeDislike"));
  });

  test("says so in both languages", () => {
    assert.equal(ITEM_ACTION_LABELS.dislike, "Dislike");
    assert.equal(ITEM_ACTION_LABELS.removeDislike, "Remove dislike");
    assert.equal(catalogueOf("pt-BR").itemActions.labels.dislike, "Não gostei");
    assert.equal(catalogueOf("pt-BR").itemActions.labels.removeDislike, "Remover não gostei");
  });
});

describe("ytSongMenu", () => {
  const actions = (...args: Parameters<typeof ytSongMenu>) =>
    ytSongMenu(...args).map((entry) => entry.action);

  test("a YT Music song's menu is its song entries, then where its download stands", () => {
    assert.deepEqual(actions(undefined, { favorite: false, disliked: false }, null, false), [
      "playNext",
      "addToQueue",
      "addToPlaylist",
      "favorite",
      "dislike",
      "editSong",
      "share",
      "download",
    ]);
    assert.deepEqual(
      actions(undefined, {}, { kind: "downloading", received: 1, total: 2 }, false).at(-1),
      "cancelDownload",
    );
    assert.deepEqual(
      actions(undefined, {}, { kind: "failed", reason: "failed" }, false).at(-1),
      "retryDownload",
    );
  });

  test("downloaded and still in the Library, it offers no download; deleted since, it does again", () => {
    const done = { kind: "done", path: "/music/a.m4a" } as const;
    assert.ok(!actions(undefined, {}, done, true).includes("download"));
    assert.equal(actions(undefined, {}, done, false).at(-1), "download");
  });

  test("playing, from a list that selects, it keeps Party Requests first and Select before its download", () => {
    assert.deepEqual(actions(undefined, { playing: true, selectable: true }, null, false), [
      "partyRequests",
      "addToPlaylist",
      "editSong",
      "share",
      "select",
      "download",
    ]);
  });
});

describe("Up Next selection", () => {
  const queued = { ...song(), upNext: true };

  test("songs checked in Up Next lead with Remove from Queue and keep the usual bulk actions", () => {
    const entries = names(itemActions(tracks([queued, queued], { surface: "selection" })));
    assert.deepEqual(entries.slice(0, 4), [
      "removeFromQueue",
      "playNext",
      "addToQueue",
      "addToPlaylist",
    ]);
    assert.ok(entries.includes("favorite"));
    assert.equal(ITEM_ACTION_LABELS.removeFromQueue, "Remove from Queue");
    assert.equal(actionBarLabel("removeFromQueue"), "Remove");
  });

  test("Remove from Queue keeps its place on the bar however many actions there are", () => {
    const entries = itemActions(tracks([queued, queued], { surface: "selection" }));
    assert.equal(splitActionBar(entries, 2).bar[0]?.action, "removeFromQueue");
  });

  test("songs checked in Up Next or History from the playlist playing offer Remove from Playlist on the bar", () => {
    const fromPlaylist = { ...queued, inPlaylist: true };
    const upNext = itemActions(tracks([fromPlaylist, fromPlaylist], { surface: "selection" }));
    const { bar } = splitActionBar(upNext, 2);
    assert.deepEqual(
      bar.map((entry) => entry.action).filter((action) => action.startsWith("remove")),
      ["removeFromQueue", "removeFromPlaylist"],
    );
    const played = { ...song(), inPlaylist: true };
    assert.ok(
      names(itemActions(tracks([played, played], { surface: "selection" }))).includes(
        "removeFromPlaylist",
      ),
      "History's checked songs",
    );
    assert.ok(
      !names(itemActions(tracks([fromPlaylist, queued], { surface: "selection" }))).includes(
        "removeFromPlaylist",
      ),
      "one checked song that came another way hides it",
    );
  });

  test("a song's menu and songs checked outside Up Next don't offer Remove from Queue", () => {
    assert.ok(!names(itemActions(tracks([queued]))).includes("removeFromQueue"));
    assert.ok(
      !names(itemActions(tracks([queued, song()], { surface: "selection" }))).includes(
        "removeFromQueue",
      ),
    );
  });
});

describe("Listening History selection", () => {
  const plays = (items: readonly ReturnType<typeof song>[]) =>
    tracks(items, { surface: "selection", plays: true });

  test("checked plays lead with Remove from History, kept on the bar and apart from Delete", () => {
    const entries = itemActions(plays([song(), song()]));
    assert.deepEqual(names(entries).slice(0, 2), ["removeFromHistory", "playNext"]);
    assert.equal(names(entries).at(-1), "delete");
    assert.equal(splitActionBar(entries, 2).bar[0]?.action, "removeFromHistory");
    assert.equal(ITEM_ACTION_LABELS.removeFromHistory, "Remove from History");
    assert.equal(actionBarLabel("removeFromHistory", "pt-BR"), "Remover");
  });

  test("plays with no song left can still be removed, and only that", () => {
    assert.deepEqual(names(itemActions(plays([]))), ["removeFromHistory"]);
  });

  test("a song's menu gains no row, nor do songs checked elsewhere", () => {
    assert.ok(!names(itemActions(tracks([song()], { plays: true }))).includes("removeFromHistory"));
    assert.ok(
      !names(itemActions(tracks([song()], { surface: "selection" }))).includes("removeFromHistory"),
    );
  });
});
