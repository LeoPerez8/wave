import assert from "node:assert/strict";
import { test } from "node:test";
import {
  RECOGNIZE_CARD_ACTION_LABELS,
  recognizeCardActionLabels,
  recognizeCardView,
  recognizeLogLine,
  readPlaylistEntrySong,
  writePlaylistEntrySong,
  recognizePlaylistSong,
  recognizeResultActions,
  recognizeSearchQuery,
  recognizeTileFavorite,
  recognizeTilePlay,
  geniusLyricsResultActions,
  geniusLyricsResultActionLabels,
  catalogueOf,
  resolveRecognizedSong,
  type RecognizedSong,
} from "./index.ts";

const heard: RecognizedSong = {
  title: "Deja Vu (feat. Guest)",
  artist: "Beyonce feat. Guest",
  album: "Heard album",
  coverUrl: "https://shazam/cover",
  isrc: null,
  releaseYear: null,
};
const track = {
  id: 42,
  title: "Déjà Vu",
  artist: "BEYONCÉ",
  album: "Library album",
  durationMs: 99_000,
};

test("recognition prefers the Library by title and a shared artist, without a length tie-break", () => {
  assert.deepEqual(resolveRecognizedSong(heard, [track]), {
    kind: "resolved",
    lookup: "library",
    result: {
      kind: "library",
      track,
      song: {
        title: "Déjà Vu",
        artists: ["BEYONCÉ"],
        album: "Library album",
        durationMs: 99_000,
        artworkUrl: "https://shazam/cover",
      },
    },
  });
});

test("a song outside the Library asks for one title and artist search", () => {
  assert.deepEqual(resolveRecognizedSong(heard, [{ ...track, artist: "Someone else" }]), {
    kind: "search",
    query: "Deja Vu (feat. Guest) Beyonce feat. Guest",
  });
});

const onlineSong = {
  videoId: "found",
  title: "DÉJÀ VU",
  artists: ["Beyoncé"],
  album: "Online album",
  durationMs: 300_000,
  artworkUrl: "https://youtube/cover",
  explicit: false,
};

test("the first matching Songs result wins over unrelated titles and artists and keeps YouTube's cover", () => {
  assert.deepEqual(
    resolveRecognizedSong(heard, [], {
      ok: true,
      songs: [
        { ...onlineSong, videoId: "wrong-title", title: "Other song" },
        { ...onlineSong, videoId: "wrong-artist", artists: ["Other singer"] },
        onlineSong,
        { ...onlineSong, videoId: "later" },
      ],
    }),
    { kind: "resolved", lookup: "match", result: { kind: "stream", song: onlineSong } },
  );
});

test("a completed search without a matching recording keeps an unavailable entry with Shazam's metadata", () => {
  assert.deepEqual(
    resolveRecognizedSong(heard, [], { ok: true, songs: [{ ...onlineSong, title: "Wrong" }] }),
    {
      kind: "resolved",
      lookup: "notFound",
      result: {
        kind: "unavailable",
        song: {
          title: heard.title,
          artists: ["Beyonce", "Guest"],
          album: "Heard album",
          durationMs: null,
          artworkUrl: "https://shazam/cover",
          reason: "notFound",
        },
      },
    },
  );
});

test("failed and disabled searches keep unsearched entries for the background fill", () => {
  for (const [answer, lookup] of [
    [{ ok: false, reason: "failed" }, "failed"],
    ["disabled", "disabled"],
  ] as const) {
    assert.deepEqual(resolveRecognizedSong(heard, [], answer), {
      kind: "resolved",
      lookup,
      result: {
        kind: "unsearched",
        song: {
          title: heard.title,
          artists: ["Beyonce", "Guest"],
          album: "Heard album",
          durationMs: null,
          artworkUrl: "https://shazam/cover",
        },
      },
    });
    const own = resolveRecognizedSong(heard, [track], answer);
    assert.equal(own.kind, "resolved");
    if (own.kind === "resolved") assert.equal(own.result.kind, "library");
  }
});

const resolved = (
  answer?: Parameters<typeof resolveRecognizedSong>[2],
  library = [] as (typeof track)[],
) => {
  const resolution = resolveRecognizedSong(heard, library, answer);
  assert.equal(resolution.kind, "resolved");
  if (resolution.kind !== "resolved") throw new Error("Expected a result");
  return resolution.result;
};

test("a Library or playable YT Music result offers every song action in the menu's order, online ones only with YT Music on", () => {
  const library = resolved(undefined, [track]);
  const stream = resolved({ ok: true, songs: [onlineSong] });
  assert.deepEqual(recognizeResultActions(library, { ytMusic: true, album: true, artist: true }), [
    "play",
    "playNext",
    "addToQueue",
    "magicQueue",
    "addToPlaylist",
    "favorite",
    "goToAlbum",
    "goToArtist",
    "related",
    "releaseDate",
    "share",
    "searchInWave",
    "listenAgain",
  ]);
  assert.deepEqual(recognizeResultActions(library, { ytMusic: false, album: true, artist: true }), [
    "play",
    "playNext",
    "addToQueue",
    "addToPlaylist",
    "favorite",
    "goToAlbum",
    "goToArtist",
    "releaseDate",
    "share",
    "searchInWave",
    "listenAgain",
  ]);
  assert.deepEqual(recognizeResultActions(stream, { ytMusic: true, album: true, artist: true }), [
    "play",
    "playNext",
    "addToQueue",
    "magicQueue",
    "addToPlaylist",
    "favorite",
    "goToAlbum",
    "goToArtist",
    "related",
    "releaseDate",
    "share",
    "searchInWave",
    "download",
    "listenAgain",
  ]);
  // A YT Music song with no album page has no Go to Album.
  assert.equal(recognizeResultActions(stream, { ytMusic: true }).includes("goToAlbum"), false);
  assert.deepEqual(recognizeResultActions(stream, { ytMusic: false, album: true, artist: true }), [
    "addToPlaylist",
    "releaseDate",
    "share",
    "searchInWave",
    "listenAgain",
  ]);
});

test("Go to Album and Go to Artist show only where the song's menu has them now", () => {
  const library = resolved(undefined, [track]);
  const stream = resolved({ ok: true, songs: [onlineSong] });
  for (const result of [library, stream]) {
    const actions = recognizeResultActions(result, { ytMusic: true });
    // No album (or its page is the one you're on), and no artist page to open but this one.
    assert.equal(actions.includes("goToAlbum"), false);
    assert.equal(actions.includes("goToArtist"), false);
    const album = recognizeResultActions(result, { ytMusic: true, album: true });
    assert.equal(album.includes("goToAlbum"), true);
    assert.equal(album.includes("goToArtist"), false);
    const artist = recognizeResultActions(result, { ytMusic: true, artist: true });
    assert.equal(artist.includes("goToAlbum"), false);
    assert.equal(artist.includes("goToArtist"), true);
  }
});

test("a song not found online, or unsearched, offers only Search in Wave and Listen Again", () => {
  for (const result of [resolved({ ok: true, songs: [] }), resolved("disabled")])
    for (const ytMusic of [true, false])
      assert.deepEqual(recognizeResultActions(result, { ytMusic }), [
        "searchInWave",
        "listenAgain",
      ]);
});

test("Search in Wave searches for the song's title and main artist", () => {
  assert.equal(recognizeSearchQuery(resolved(undefined, [track])), "Déjà Vu BEYONCÉ");
  assert.equal(
    recognizeSearchQuery(resolved({ ok: true, songs: [onlineSong] })),
    "DÉJÀ VU Beyoncé",
  );
  assert.equal(
    recognizeSearchQuery(resolved({ ok: true, songs: [] })),
    "Deja Vu (feat. Guest) Beyonce",
  );
});

test("recognized downloads offer cancel or retry from the existing queue status and hide actions while saving", () => {
  const result = resolved({ ok: true, songs: [onlineSong] });
  for (const [status, action] of [
    [{ kind: "queued" }, "cancelDownload"],
    [{ kind: "downloading", received: 50, total: 100 }, "cancelDownload"],
    [{ kind: "failed", reason: "failed" }, "retryDownload"],
    [{ kind: "done", path: "/music/song.mp3" }, "download"],
    [{ kind: "saving" }, null],
  ] as const) {
    assert.deepEqual(recognizeResultActions(result, { ytMusic: true, artist: true, status }), [
      "play",
      "playNext",
      "addToQueue",
      "magicQueue",
      "addToPlaylist",
      "favorite",
      "goToArtist",
      "related",
      "releaseDate",
      "share",
      "searchInWave",
      ...(action === null ? [] : [action]),
      "listenAgain",
    ]);
  }
});

test("a Genius result menu uses the resolved song actions, without Search in Wave or Listen Again, and ends with Open in Genius", () => {
  const library = resolved(undefined, [track]);
  const stream = resolved({ ok: true, songs: [onlineSong] });
  const unavailable = resolved({ ok: true, songs: [] });

  assert.deepEqual(
    geniusLyricsResultActions(library, { ytMusic: true, album: true, artist: true }),
    [
      "play",
      "playNext",
      "addToQueue",
      "magicQueue",
      "addToPlaylist",
      "favorite",
      "goToAlbum",
      "goToArtist",
      "related",
      "releaseDate",
      "share",
      "openInGenius",
    ],
  );
  assert.deepEqual(
    geniusLyricsResultActions(stream, { ytMusic: true, artist: true, starred: true }),
    [
      "play",
      "playNext",
      "addToQueue",
      "magicQueue",
      "addToPlaylist",
      "unfavorite",
      "goToArtist",
      "related",
      "releaseDate",
      "share",
      "download",
      "openInGenius",
    ],
  );
  assert.deepEqual(geniusLyricsResultActions(stream, { ytMusic: false }), [
    "addToPlaylist",
    "releaseDate",
    "share",
    "openInGenius",
  ]);
  assert.deepEqual(geniusLyricsResultActions(unavailable, { ytMusic: true }), ["openInGenius"]);
});

test("a Genius result menu reads its entries in the app language", () => {
  const english = geniusLyricsResultActionLabels();
  assert.equal(english.openInGenius, "Open in Genius");
  assert.equal(english.addToPlaylist, "Add to Playlist");
  const portuguese = geniusLyricsResultActionLabels(catalogueOf("pt-BR"));
  assert.equal(portuguese.openInGenius, "Abrir no Genius");
  assert.equal(portuguese.play, "Reproduzir");
  assert.equal(portuguese.goToAlbum, "Ir para o álbum");
  assert.equal(english.favorite, "Favorite");
  assert.equal(english.unfavorite, "Remove from Favorites");
  assert.equal(portuguese.favorite, "Favoritar");
  assert.equal(portuguese.unfavorite, "Remover das Favoritas");
});

test("a song Wave can play offers Favorite after Add to Playlist, or Remove from Favorites once starred", () => {
  const library = resolved(undefined, [track]);
  const stream = resolved({ ok: true, songs: [onlineSong] });
  const unavailable = resolved({ ok: true, songs: [] });
  const unsearched = resolved("disabled");
  const offered = (result: typeof library, ytMusic: boolean, starred: boolean) =>
    recognizeResultActions(result, { ytMusic, starred }).filter(
      (action) => action === "favorite" || action === "unfavorite",
    );
  for (const ytMusic of [true, false]) {
    assert.deepEqual(offered(library, ytMusic, false), ["favorite"]);
    assert.deepEqual(offered(library, ytMusic, true), ["unfavorite"]);
    for (const starred of [true, false]) {
      assert.deepEqual(offered(unavailable, ytMusic, starred), []);
      assert.deepEqual(offered(unsearched, ytMusic, starred), []);
    }
  }
  assert.deepEqual(offered(stream, true, false), ["favorite"]);
  assert.deepEqual(offered(stream, true, true), ["unfavorite"]);
  assert.deepEqual(offered(stream, false, false), []);
  assert.deepEqual(offered(stream, false, true), []);
  const actions = recognizeResultActions(stream, { ytMusic: true, starred: true });
  assert.equal(actions[actions.indexOf("addToPlaylist") + 1], "unfavorite");
});

test("the tile's match notification offers the star of a song Wave can play, labelled by what a tap does", () => {
  const library = resolved(undefined, [track]);
  const stream = resolved({ ok: true, songs: [onlineSong] });
  assert.deepEqual(recognizeTileFavorite(library, { ytMusic: false }), {
    label: "Favorite",
    on: true,
  });
  assert.deepEqual(recognizeTileFavorite(stream, { ytMusic: true, starred: true }), {
    label: "Remove from Favorites",
    on: false,
  });
  assert.deepEqual(
    recognizeTileFavorite(library, { ytMusic: true, starred: true }, catalogueOf("pt-BR")),
    { label: "Remover das Favoritas", on: false },
  );
  assert.equal(recognizeTileFavorite(stream, { ytMusic: false }), null);
  assert.equal(recognizeTileFavorite(resolved({ ok: true, songs: [] }), { ytMusic: true }), null);
  assert.equal(recognizeTileFavorite(resolved("disabled"), { ytMusic: true }), null);
});

test("the tile's match notification offers Play for a song the card can play", () => {
  const library = resolved(undefined, [track]);
  const stream = resolved({ ok: true, songs: [onlineSong] });
  assert.equal(recognizeTilePlay(library, { ytMusic: false }), "Play");
  assert.equal(recognizeTilePlay(stream, { ytMusic: true }), "Play");
  assert.equal(recognizeTilePlay(library, { ytMusic: true }, catalogueOf("pt-BR")), "Reproduzir");
  assert.equal(recognizeTilePlay(stream, { ytMusic: false }), null);
  assert.equal(recognizeTilePlay(resolved({ ok: true, songs: [] }), { ytMusic: true }), null);
  assert.equal(recognizeTilePlay(resolved("disabled"), { ytMusic: true }), null);
});

test("each recognized kind saves as its existing playlist entry and round-trips without new columns", () => {
  const cases = [
    [resolved(undefined, [track]), { source: "library", trackId: 42 }],
    [resolved({ ok: true, songs: [onlineSong] }), { source: "stream", song: onlineSong }],
    [
      resolved({ ok: true, songs: [] }),
      {
        source: "unavailable",
        song: {
          title: heard.title,
          artists: ["Beyonce", "Guest"],
          album: "Heard album",
          durationMs: null,
          artworkUrl: "https://shazam/cover",
          reason: "notFound",
        },
      },
    ],
    [
      resolved("disabled"),
      {
        source: "unsearched",
        song: {
          title: heard.title,
          artists: ["Beyonce", "Guest"],
          album: "Heard album",
          durationMs: null,
          artworkUrl: "https://shazam/cover",
        },
      },
    ],
  ] as const;
  for (const [result, expected] of cases) {
    const entry = recognizePlaylistSong(result);
    assert.deepEqual(entry, expected);
    if (entry.source !== "library") {
      const saved = readPlaylistEntrySong(writePlaylistEntrySong(entry));
      assert.deepEqual(
        saved,
        expected.source === "stream"
          ? { ...expected, song: { ...expected.song, albumId: null } }
          : expected,
      );
    }
  }
});

test("the result card shows the resolved song without a source label and every result's actions", () => {
  const result = resolved({ ok: true, songs: [onlineSong] });
  assert.deepEqual(
    recognizeCardView({ kind: "resolved", result }, { ytMusic: true, artist: true }),
    {
      title: "DÉJÀ VU",
      lines: ["Beyoncé", "Online album"],
      cover: true,
      coverUrl: "https://youtube/cover",
      searchQuery: "DÉJÀ VU Beyoncé",
      listening: false,
      actions: [
        "play",
        "playNext",
        "addToQueue",
        "magicQueue",
        "addToPlaylist",
        "favorite",
        "goToArtist",
        "related",
        "releaseDate",
        "share",
        "searchInWave",
        "download",
        "listenAgain",
      ],
    },
  );
  assert.equal(RECOGNIZE_CARD_ACTION_LABELS.listenAgain, "Listen Again");
  assert.equal(RECOGNIZE_CARD_ACTION_LABELS.searchInWave, "Search in Wave");
  assert.equal(RECOGNIZE_CARD_ACTION_LABELS.addToQueue, "Add to Queue");
  assert.equal(recognizeCardActionLabels(catalogueOf("pt-BR")).searchInWave, "Buscar no Wave");
});

test("a recognition log includes the lookup outcome without song metadata", () => {
  assert.equal(
    recognizeLogLine({
      source: "microphone",
      heardMs: 4000,
      outcome: { kind: "match", song: heard },
      lookup: "notFound",
    }),
    "Recognize through the microphone: a match after 4.0 s, YT Music lookup: notFound",
  );
});

test("the Library result displays the Track's written credit", () => {
  const result = resolved(undefined, [{ ...track, artist: "Beyoncé feat. Guest" }]);
  assert.deepEqual(recognizeCardView({ kind: "resolved", result }).lines, [
    "Beyoncé feat. Guest",
    "Library album",
  ]);
});

test("a finished download stops offering Download once its song is in the Library", () => {
  const result = resolved({ ok: true, songs: [onlineSong] });
  assert.deepEqual(
    recognizeResultActions(result, {
      ytMusic: true,
      status: { kind: "done", path: "/music/song.m4a" },
      inLibrary: true,
      artist: true,
    }),
    [
      "play",
      "playNext",
      "addToQueue",
      "magicQueue",
      "addToPlaylist",
      "favorite",
      "goToArtist",
      "related",
      "releaseDate",
      "share",
      "searchInWave",
      "listenAgain",
    ],
  );
});

test("a Songs result by Shazam's artist with a title one letter off is the match once no exact one is", () => {
  const ware: RecognizedSong = {
    title: "The Way I Ware",
    artist: "Timbaland",
    album: "",
    coverUrl: null,
    isrc: null,
    releaseYear: null,
  };
  const are = {
    videoId: "are",
    title: "The Way I Are",
    artists: ["Timbaland (feat. Keri Hilson & D.O.E.)"],
    album: "Shock Value",
    durationMs: 179_000,
    artworkUrl: null,
    explicit: false,
  };
  const match = (songs: (typeof are & { videoType?: string })[]) =>
    resolveRecognizedSong(ware, [], { ok: true, songs });
  assert.deepEqual(
    match([{ ...are, videoId: "other", title: "Apologize" }, are, { ...are, videoId: "later" }]),
    {
      kind: "resolved",
      lookup: "match",
      result: { kind: "stream", song: are },
    },
  );
  const exact = { ...are, videoId: "exact", title: "The Way I Ware" };
  assert.deepEqual(match([are, exact]), {
    kind: "resolved",
    lookup: "match",
    result: { kind: "stream", song: exact },
  });
  for (const songs of [
    [{ ...are, videoType: "MUSIC_VIDEO_TYPE_UGC" }],
    [{ ...are, artists: ["Someone else"] }],
    [{ ...are, title: "The Way I Was" }],
    [{ ...are, title: "Way I Are" }],
  ]) {
    const resolution = match(songs);
    assert.equal(resolution.kind === "resolved" && resolution.lookup, "notFound");
  }
});

test("a near title needs one word one letter off, not a short or numbered title", () => {
  const heardAs = (title: string, ytTitle: string) =>
    resolveRecognizedSong({ ...heard, title, artist: "Band" }, [], {
      ok: true,
      songs: [{ ...onlineSong, title: ytTitle, artists: ["Band"] }],
    });
  const lookup = (title: string, ytTitle: string) => {
    const r = heardAs(title, ytTitle);
    return r.kind === "resolved" ? r.lookup : r.kind;
  };
  assert.equal(lookup("Fun", "Run"), "notFound");
  assert.equal(lookup("Song Part 2", "Song Part 3"), "notFound");
  assert.equal(lookup("Midnight Citty", "Midnight City"), "match");
  assert.equal(lookup("Midnight Cty Lights", "Midnight City Light"), "notFound");
});

test("a near title isn't a singular and plural of one word", () => {
  const lookup = (title: string, ytTitle: string) => {
    const r = resolveRecognizedSong({ ...heard, title, artist: "Band" }, [], {
      ok: true,
      songs: [{ ...onlineSong, title: ytTitle, artists: ["Band"] }],
    });
    return r.kind === "resolved" ? r.lookup : r.kind;
  };
  assert.equal(lookup("Bad Girls", "Bad Girl"), "notFound");
  assert.equal(lookup("Bad Girl", "Bad Girls"), "notFound");
  assert.equal(lookup("Slow Dances", "Slow Dance"), "notFound");
  assert.equal(lookup("The Way I Ware", "The Way I Are"), "match");
  assert.equal(lookup("Bad Gurls", "Bad Girls"), "match");
});
