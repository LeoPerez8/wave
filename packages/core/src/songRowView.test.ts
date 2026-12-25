import assert from "node:assert/strict";
import { test } from "node:test";

import {
  songRowShape,
  songRowTrackId,
  songRowView,
  type SongRowSource,
  type YtDownloadStatus,
} from "./index.ts";

const librarySong = {
  id: 42,
  title: "One More Time",
  artist: "Daft Punk",
  durationMs: 320000,
  path: "/music/one.flac",
  thumbPath: "/art/one-thumb.jpg",
  explicit: "clean" as const,
};

test("a Library row keeps its credit, length, downloaded badge and spoken order", () => {
  const view = songRowView({ kind: "library", song: librarySong });
  assert.equal(view.key, "42");
  assert.equal(view.recycleType, "librarySong");
  assert.equal(view.title, "One More Time");
  assert.equal(view.secondLine, "Daft Punk");
  assert.equal(view.trailingText, "5:20");
  assert.deepEqual(view.badges, { explicit: false, downloaded: true });
  assert.deepEqual(view.artwork, { kind: "file", files: { thumbPath: "/art/one-thumb.jpg" } });
  assert.equal(view.accessibilityLabel, "One More Time, Daft Punk, downloaded");
  assert.equal(view.disabled, false);
  assert.equal(view.dimmed, false);
});

test("missing songs stay dimmed through every download stage, with credit before download speech", () => {
  const stages: readonly [YtDownloadStatus | null, string | null, number | null][] = [
    [null, null, null],
    [{ kind: "queued" }, "Waiting to download", null],
    [{ kind: "downloading", received: 1, total: null }, "Downloading", null],
    [{ kind: "downloading", received: 25, total: 100 }, "Downloading · 25%", 0.25],
    [{ kind: "downloading", received: 200, total: 100 }, "Downloading · 100%", 1],
    [
      { kind: "downloading", received: 0, total: null, phase: "queued" },
      "Waiting to download",
      null,
    ],
    [
      { kind: "downloading", received: 0, total: null, phase: "validating" },
      "Checking the download",
      null,
    ],
    [{ kind: "saving" }, "Saving to the Library", null],
    [{ kind: "failed", reason: "offline" }, "Download failed: offline", null],
    [{ kind: "failed", reason: "notFound" }, "Not found online", null],
    [{ kind: "done", path: "/music/new.m4a" }, "In the Library", null],
  ];
  for (const [download, line, progress] of stages) {
    for (const source of [
      { kind: "missing", song: librarySong },
      { kind: "library", song: { ...librarySong, path: null } },
      { kind: "librarySummary", song: { ...librarySong, hasFile: false } },
    ] as const) {
      const view = songRowView(source, { download });
      assert.equal(view.secondLine, line ?? "Daft Punk");
      assert.equal(view.downloadLine, line);
      assert.equal(view.progress, progress);
      assert.equal(view.dimmed, true);
      assert.equal(view.disabled, false);
      assert.equal(view.badges.downloaded, false);
      assert.equal(
        view.accessibilityLabel,
        `One More Time, Daft Punk, ${line ?? "not downloaded"}`,
      );
    }
  }
});

test("YT and unsearched rows speak their download line instead of credit; album numbering keeps artists only", () => {
  const source = { kind: "ytMusic", song: ytSong } as const;
  const numbered = songRowView(source, {
    leading: { kind: "trackNumber", number: 3 },
    kindLine: true,
  });
  assert.equal(numbered.secondLine, "Song · Daft Punk & Guest");
  const ranked = songRowView(source, { leading: { kind: "rank", number: 3 } });
  assert.equal(ranked.secondLine, "Daft Punk & Guest · Discovery");
  for (const kind of ["ytMusic", "unsearched"] as const) {
    const view = songRowView(
      { kind, song: ytSong },
      { download: { kind: "queued" }, kindLine: true },
    );
    assert.equal(view.secondLine, "Waiting to download");
    assert.equal(
      view.accessibilityLabel,
      kind === "ytMusic"
        ? "One More Time, Waiting to download, explicit"
        : "One More Time, Waiting to download",
    );
  }
});

test("file not found disables a row, replaces its second line and moves its icon with the leading cell", () => {
  const source = { kind: "library", song: librarySong } as const;
  const view = songRowView(source, { fileNotFound: true });
  assert.equal(view.secondLine, "File not found");
  assert.equal(view.disabled, true);
  assert.equal(view.fileNotFound, true);
  assert.equal(view.fileNotFoundIcon, "trailing");
  assert.equal(view.badges.downloaded, false);
  assert.equal(view.accessibilityLabel, "One More Time, Daft Punk");
  const numbered = songRowView(source, {
    fileNotFound: true,
    leading: { kind: "trackNumber", number: 1 },
  });
  assert.equal(numbered.fileNotFoundIcon, "leading");
  // A ranking with covers keeps its rank; the mark goes after the text, as in a Songs list.
  const rankedCover = songRowView(source, {
    fileNotFound: true,
    leading: { kind: "rankedCover", number: 1 },
  });
  assert.equal(rankedCover.fileNotFoundIcon, "trailing");
});

const ytSong = {
  videoId: "video-1",
  title: "One More Time",
  artists: ["Daft Punk", "Guest"],
  album: "Discovery",
  durationMs: null,
  artworkUrl: "https://img/one.jpg",
  explicit: true,
};

test("each source preserves its current row's text and spoken label", () => {
  const cases: readonly [SongRowSource, string, string, string, string][] = [
    [
      { kind: "librarySummary", song: { ...librarySong, hasFile: true } },
      "42",
      "librarySong",
      "Daft Punk",
      "One More Time, Daft Punk, downloaded",
    ],
    [
      { kind: "missing", song: librarySong },
      "42",
      "librarySong",
      "Daft Punk",
      "One More Time, Daft Punk, not downloaded",
    ],
    [
      { kind: "ytMusic", song: ytSong },
      "yt:video-1",
      "ytSong",
      "Daft Punk & Guest · Discovery",
      "One More Time, Daft Punk & Guest · Discovery, explicit",
    ],
    [
      { kind: "unsearched", song: ytSong },
      'unsearched:["One More Time",["Daft Punk","Guest"],"Discovery",null]',
      "ytSong",
      "Daft Punk & Guest · Discovery",
      "One More Time, Daft Punk & Guest · Discovery",
    ],
    [
      { kind: "unavailable", song: { ...ytSong, reason: "notFound" } },
      'unavailable:["One More Time",["Daft Punk","Guest"],"Discovery",null]',
      "unavailableEntry",
      "Not found online",
      "One More Time, Not found online, unavailable",
    ],
    [
      { kind: "queue", entry: { key: "q:7", trackId: "42" }, track: librarySong },
      "q:7",
      "queueSong",
      "Daft Punk",
      "One More Time, Daft Punk, downloaded",
    ],
    [
      {
        kind: "history",
        id: 9,
        trackId: "42",
        title: "Original title",
        artist: "Original credit",
        durationMs: 320000,
      },
      "play:9",
      "librarySong",
      "Original credit",
      "Original title, Original credit, downloaded",
    ],
  ];
  for (const [source, key, type, secondLine, label] of cases) {
    const view = songRowView(source);
    assert.equal(view.key, key, source.kind);
    assert.equal(view.recycleType, type, source.kind);
    assert.equal(view.secondLine, secondLine, source.kind);
    assert.equal(view.accessibilityLabel, label, source.kind);
  }
});

test("headers, loading rows and unavailable rows stay in separate recycle pools", () => {
  const disc = songRowView({ kind: "discHeader", key: "disc:2", label: "Disc 2" });
  const loading = songRowView({ kind: "loading", key: "42" });
  assert.equal(disc.recycleType, "discHeader");
  assert.equal(disc.accessibilityLabel, "Disc 2");
  assert.equal(disc.accessibilityRole, "header");
  const timed = songRowView({
    kind: "discHeader",
    key: "disc:2",
    label: "Disc 2 · 46 min",
    spokenLabel: "Disc 2, 46 minutes",
  });
  assert.equal(timed.title, "Disc 2 · 46 min");
  assert.equal(timed.accessibilityLabel, "Disc 2, 46 minutes");
  assert.equal(timed.accessibilityRole, "header");
  assert.equal(loading.recycleType, "loadingRow");
  assert.equal(loading.accessibilityLabel, "Loading song");
  assert.equal(loading.disabled, true);
});

test("playing, stars, selection, leading cells and trailing overrides preserve the row's meaning", () => {
  const source = { kind: "library", song: { ...librarySong, explicit: "explicit" } } as const;
  const view = songRowView(source, {
    playing: true,
    starred: true,
    selection: "checked",
    kindLine: true,
    leading: { kind: "rank", number: 1 },
    countedPlays: 12,
  });
  assert.equal(view.playing, true);
  assert.equal(view.starred, true);
  assert.equal(view.secondLine, "Song · Daft Punk");
  assert.equal(view.trailingText, "12×");
  assert.deepEqual(view.leading, { kind: "rank", number: 1, top: true });
  assert.equal(view.leading.kind === "rank" && view.leading.top, true);
  assert.equal(
    view.accessibilityLabel,
    "One More Time, Song · Daft Punk, explicit, 12 plays, downloaded, now playing",
  );
  assert.equal(view.accessibilityRole, "checkbox");
  assert.deepEqual(view.accessibilityState, { disabled: false, checked: true });
  for (const [selection, expected] of [
    ["off", { disabled: false, selected: true }],
    ["checked", { disabled: false, checked: true }],
    ["unchecked", { disabled: false, checked: false }],
    ["disabled", { disabled: true, checked: false }],
  ] as const) {
    const row = songRowView(source, { selection, playing: true });
    assert.deepEqual(row.accessibilityState, expected);
    assert.equal(row.disabled, selection === "disabled");
    assert.equal(row.selecting, selection !== "off");
  }
  for (const leading of [
    { kind: "artwork" },
    { kind: "cover" },
    { kind: "trackNumber", number: 7 },
    { kind: "trackNumber" },
    { kind: "rank", number: 2 },
    { kind: "rankedCover", number: 2 },
    { kind: "rankedCover" },
  ] as const) {
    const row = songRowView(source, { leading });
    assert.deepEqual(
      row.leading,
      leading.kind === "rank" || leading.kind === "rankedCover"
        ? { ...leading, top: false }
        : leading,
    );
  }
  assert.deepEqual(songRowView(source, { leading: { kind: "rankedCover", number: 1 } }).leading, {
    kind: "rankedCover",
    number: 1,
    top: true,
  });
  const override = songRowView(source, { trailingLabel: "9:41 AM", countedPlays: 1 });
  assert.equal(override.trailingText, "9:41 AM");
  // The override replaces the plays cell, so TalkBack says the time and not the plays.
  assert.equal(
    override.accessibilityLabel,
    "One More Time, Daft Punk, 9:41 AM, explicit, downloaded",
  );
});

test("keys survive state changes and distinguish repeated songs and unavailable entries", () => {
  const source = { kind: "ytMusic", song: ytSong } as const;
  assert.equal(songRowView(source, { playing: true, starred: true }).key, "yt:video-1");
  assert.equal(songRowView({ ...source, occurrence: 1 }).key, "yt:video-1:occurrence:1");
  assert.equal(songRowView({ ...source, key: "playlist-item:81" }).key, "playlist-item:81");
  const first = { kind: "unavailable", song: { ...ytSong, reason: "localFile" } } as const;
  assert.equal(songRowView(first).secondLine, "Local file on Spotify");
  assert.notEqual(
    songRowView(first).key,
    songRowView({ ...first, song: { ...first.song, artists: ["Other"] } }).key,
  );
});

test("rows hand every local cover file over for the app's one picker, and hide remote covers when requested", () => {
  for (const [files, expected] of [
    [
      { thumbPath: "/thumb", mediumPath: "/medium", artworkPath: "/original" },
      {
        kind: "file",
        files: { thumbPath: "/thumb", mediumPath: "/medium", artworkPath: "/original" },
      },
    ],
    [
      { thumbPath: null, mediumPath: "/medium", artworkPath: "/original" },
      { kind: "file", files: { mediumPath: "/medium", artworkPath: "/original" } },
    ],
    [
      { thumbPath: null, artworkPath: "/original" },
      { kind: "file", files: { artworkPath: "/original" } },
    ],
    [{ thumbPath: null }, { kind: "placeholder" }],
  ] as const) {
    assert.deepEqual(
      songRowView({ kind: "library", song: { ...librarySong, ...files } }).artwork,
      expected,
    );
  }
  assert.deepEqual(songRowView({ kind: "ytMusic", song: ytSong }).artwork, {
    kind: "remote",
    url: "https://img/one.jpg",
    size: "thumbnail",
  });
  assert.deepEqual(
    songRowView({ kind: "ytMusic", song: ytSong }, { remoteArtwork: false }).artwork,
    { kind: "placeholder" },
  );
});

test("an Up Next song from a collaborative playlist says who added it", () => {
  const source = {
    kind: "queue" as const,
    entry: { key: "q:4", trackId: "42" },
    track: librarySong,
    addedBy: "Ana Souza",
  };
  assert.equal(
    songRowView(source).accessibilityLabel,
    "One More Time, Daft Punk, downloaded, Added by Ana Souza",
  );
  assert.equal(
    songRowView(source, { language: "pt-BR" }).accessibilityLabel,
    "One More Time, Daft Punk, baixada, Adicionada por Ana Souza",
  );
});

test("Queue History, unresolved Queue songs and removed listening-history songs retain today's labels", () => {
  const queue = songRowView({
    kind: "queue",
    entry: { key: "q:2", trackId: "42" },
    track: librarySong,
    history: true,
  });
  assert.equal(queue.recycleType, "queueHistory");
  assert.equal(queue.dimmed, true);
  assert.equal(queue.trailingText, "");
  assert.equal(queue.accessibilityLabel, "One More Time, Daft Punk, downloaded");
  const unresolved = songRowView({ kind: "queue", entry: { key: "q:3", trackId: "42" } });
  assert.equal(unresolved.title, " ");
  assert.equal(unresolved.badges.downloaded, false);
  assert.equal(unresolved.accessibilityLabel, "Song, ");
  const removed = songRowView(
    {
      kind: "history",
      id: 3,
      title: "Old song",
      artist: "Old credit",
      durationMs: null,
      unavailable: true,
      disabled: true,
    },
    { trailingLabel: "9:41 AM" },
  );
  assert.equal(removed.disabled, true);
  assert.equal(removed.dimmed, true);
  assert.equal(removed.trailingText, "9:41 AM");
  assert.equal(removed.accessibilityLabel, "Old song, Old credit, 9:41 AM, unavailable");
});

test("a row's song goes by its queue id; a deleted song's queue entry and a non-song slot by none", () => {
  assert.equal(songRowTrackId({ kind: "library", song: librarySong }), "42");
  assert.equal(
    songRowTrackId({
      kind: "queue",
      entry: { key: "q1", trackId: "42" },
      track: { title: "One More Time", artist: "Daft Punk" },
    }),
    "42",
  );
  assert.equal(
    songRowTrackId({ kind: "queue", entry: { key: "q1", trackId: "42" }, track: undefined }),
    "",
  );
  assert.equal(songRowTrackId({ kind: "loading", key: "3" }), null);
});

test("Library rows read in Portuguese: unavailable entries, song cards and loading rows", () => {
  const unavailable = songRowView(
    { kind: "unavailable", song: { ...ytSong, reason: "localFile" } },
    { language: "pt-BR" },
  );
  assert.equal(unavailable.secondLine, "Arquivo local no Spotify");
  assert.equal(
    unavailable.accessibilityLabel,
    "One More Time, Arquivo local no Spotify, indisponível",
  );
  const card = songRowView(
    { kind: "ytMusic", song: ytSong },
    { leading: { kind: "trackNumber", number: 3 }, kindLine: true, language: "pt-BR" },
  );
  assert.equal(card.secondLine, "Música · Daft Punk & Guest");
  assert.equal(
    songRowView({ kind: "loading", key: "42" }, { language: "pt-BR" }).accessibilityLabel,
    "Carregando música",
  );
});

test("Search's lead song keeps its credit and says under it its kind, whether it isn't downloaded, then its length", () => {
  const lead = { leading: { kind: "lead" }, kindLine: true } as const;
  const saved = songRowView({ kind: "library", song: librarySong }, lead);
  assert.equal(saved.secondLine, "Daft Punk");
  assert.equal(saved.leadLine, "Song · 5:20");
  assert.equal(saved.accessibilityLabel, "One More Time, Song · Daft Punk, downloaded");
  const missing = songRowView(
    { kind: "library", song: { ...librarySong, path: null } },
    { ...lead, language: "pt-BR" },
  );
  assert.equal(missing.secondLine, "Daft Punk");
  assert.equal(missing.leadLine, "Música · Não baixada · 5:20");
  assert.equal(missing.dimmed, true);
  const fetching = songRowView(
    { kind: "ytMusic", song: { ...ytSong, durationMs: 320000 } },
    { ...lead, download: { kind: "downloading", received: 25, total: 100 } },
  );
  assert.equal(fetching.secondLine, "Daft Punk & Guest · Discovery");
  assert.equal(fetching.leadLine, "Song · Downloading · 25% · 5:20");
  assert.equal(
    songRowView({ kind: "library", song: librarySong }, { ...lead, fileNotFound: true }).leadLine,
    "Song · File not found · 5:20",
  );
});

test("only Search's lead song has a lead line", () => {
  assert.equal(songRowView({ kind: "library", song: librarySong }).leadLine, null);
});

test("a ranking by plays shows its counted plays compact and speaks them in full", () => {
  const source = { kind: "library", song: librarySong } as const;
  const ranked = songRowView(source, { leading: { kind: "rank", number: 1 }, countedPlays: 5 });
  assert.equal(ranked.trailingText, "5×");
  assert.equal(ranked.accessibilityLabel, "One More Time, Daft Punk, 5 plays, downloaded");
  assert.equal(
    songRowView(source, { countedPlays: 1 }).accessibilityLabel.includes("1 play,"),
    true,
  );
  assert.equal(songRowView(source, { countedPlays: 1234 }).trailingText, "1,234×");
  const portuguese = songRowView(source, { countedPlays: 1234, language: "pt-BR" });
  assert.equal(portuguese.trailingText, "1.234×");
  assert.equal(
    portuguese.accessibilityLabel,
    "One More Time, Daft Punk, 1.234 reproduções, baixada",
  );
});

test("Library › Songs shows the credit alone while TalkBack still says the kind and the whole credit", () => {
  const collaboration = { ...librarySong, artist: "Zedd, Bahari", explicit: "explicit" as const };
  const songs = songRowView({ kind: "library", song: collaboration }, { kindLine: "spoken" });
  assert.equal(songs.secondLine, "Zedd, Bahari");
  assert.deepEqual(songs.badges, { explicit: true, downloaded: true });
  assert.equal(
    songs.accessibilityLabel,
    "One More Time, Song · Zedd, Bahari, explicit, downloaded",
  );
  const portuguese = songRowView(
    { kind: "library", song: collaboration },
    { kindLine: "spoken", language: "pt-BR" },
  );
  assert.equal(portuguese.secondLine, "Zedd, Bahari");
  assert.match(portuguese.accessibilityLabel, /^One More Time, Música · Zedd, Bahari, /);
  const searched = songRowView({ kind: "library", song: collaboration }, { kindLine: true });
  assert.equal(searched.secondLine, "Song · Zedd, Bahari");
  assert.equal(searched.accessibilityLabel, songs.accessibilityLabel);
});

test("a genre only probable for the song ends its credit, and TalkBack says it", () => {
  const state = { kindLine: "spoken", probableGenre: true } as const;
  const row = songRowView({ kind: "library", song: librarySong }, state);
  assert.deepEqual([row.secondLine, row.secondLineNote], ["Daft Punk", "Probable"]);
  assert.equal(row.accessibilityLabel, "One More Time, Song · Daft Punk, Probable, downloaded");
  const portuguese = songRowView(
    { kind: "library", song: librarySong },
    { ...state, language: "pt-BR" },
  );
  assert.equal(portuguese.secondLineNote, "Provável");
  assert.match(portuguese.accessibilityLabel, /, Provável, baixada$/);
  // A line that says something else ends as it does anywhere; the mark is still spoken.
  const queued = songRowView(
    { kind: "library", song: { ...librarySong, path: null } },
    { ...state, download: { kind: "queued" } },
  );
  assert.equal(queued.secondLineNote, null);
  assert.match(queued.accessibilityLabel, /, Probable, /);
  assert.equal(songRowView({ kind: "library", song: librarySong }).secondLineNote, null);
});

test("a Songs row without its file keeps the download and file-not-found lines", () => {
  const missing = { ...librarySong, path: null };
  const queued = songRowView(
    { kind: "library", song: missing },
    { kindLine: "spoken", download: { kind: "queued" } },
  );
  assert.equal(queued.secondLine, "Waiting to download");
  assert.equal(queued.dimmed, true);
  assert.equal(queued.accessibilityLabel, "One More Time, Song · Daft Punk, Waiting to download");
  const gone = songRowView(
    { kind: "library", song: librarySong },
    { kindLine: "spoken", fileNotFound: true },
  );
  assert.equal(gone.secondLine, "File not found");
});

test("Favorites' streamed, unsearched and unavailable rows also show the credit alone and speak the kind", () => {
  for (const kind of ["ytMusic", "unsearched"] as const) {
    const view = songRowView({ kind, song: ytSong }, { kindLine: "spoken" });
    assert.equal(view.secondLine, "Daft Punk & Guest · Discovery");
    assert.match(view.accessibilityLabel, /^One More Time, Song · Daft Punk & Guest · Discovery/);
    const queued = songRowView(
      { kind, song: ytSong },
      { kindLine: "spoken", download: { kind: "queued" } },
    );
    assert.equal(queued.secondLine, "Waiting to download");
  }
  const gone = songRowView(
    { kind: "unavailable", song: { ...ytSong, reason: "notFound" } },
    { kindLine: "spoken" },
  );
  assert.equal(gone.secondLine, "Not found online");
  assert.equal(gone.accessibilityLabel, "One More Time, Song · Not found online, unavailable");
});

const albumTrack = { ...librarySong, artist: "Supercombo", title: "Matagal" };
const onAlbum = (credit: string, compilation = false) =>
  ({ leading: { kind: "trackNumber", number: 1 }, album: { credit, compilation } }) as const;

test("an album's track credited exactly as the album shows on one line, its credit still heard", () => {
  const view = songRowView({ kind: "library", song: albumTrack }, onAlbum("Supercombo"));
  assert.equal(view.oneLine, true);
  assert.equal(view.secondLine, "");
  assert.equal(view.accessibilityLabel, "Matagal, Supercombo, downloaded");
});

test("a track with features, another order or another credit keeps its two lines", () => {
  for (const [artist, album] of [
    ["Supercombo feat. Lucas Silveira", "Supercombo"],
    ["Supercombo (feat. Lucas Silveira)", "Supercombo"],
    ["Fresno & Supercombo", "Supercombo & Fresno"],
    ["Fresno", "Supercombo"],
    ["supercombo", "Supercombo"],
  ] as const) {
    const view = songRowView({ kind: "library", song: { ...albumTrack, artist } }, onAlbum(album));
    assert.equal(view.oneLine, false, artist);
    assert.equal(view.secondLine, artist);
  }
});

test("a compilation's tracks keep two lines even when credited as the album", () => {
  const view = songRowView(
    { kind: "library", song: { ...albumTrack, artist: "Various Artists" } },
    onAlbum("Various Artists", true),
  );
  assert.equal(view.oneLine, false);
  assert.equal(view.secondLine, "Various Artists");
});

test("rows off an album's page keep two lines", () => {
  const view = songRowView({ kind: "library", song: albumTrack });
  assert.equal(view.oneLine, false);
  assert.equal(view.secondLine, "Supercombo");
});

test("an album's streamed song credited as the album shows on one line", () => {
  const song = {
    videoId: "abc",
    title: "Menino",
    artists: ["Supercombo"],
    album: "Amianto",
    durationMs: 160000,
    artworkUrl: null,
    explicit: false,
  };
  assert.equal(songRowView({ kind: "ytMusic", song }, onAlbum("Supercombo")).oneLine, true);
  assert.equal(
    songRowView(
      { kind: "ytMusic", song: { ...song, artists: ["Supercombo", "Fresno"] } },
      onAlbum("Supercombo"),
    ).oneLine,
    false,
  );
});

test("a one-line track keeps its height and shows a download or a missing file under its title", () => {
  const downloading = songRowView(
    { kind: "missing", song: albumTrack },
    { ...onAlbum("Supercombo"), download: { kind: "downloading", received: 25, total: 100 } },
  );
  assert.equal(downloading.oneLine, true);
  assert.equal(downloading.secondLine, "Downloading · 25%");
  const gone = songRowView(
    { kind: "library", song: albumTrack },
    { ...onAlbum("Supercombo"), fileNotFound: true },
  );
  assert.equal(gone.oneLine, true);
  assert.equal(gone.secondLine, "File not found");
});

test("an album's track that can't play now keeps its credit on a second line", () => {
  const view = songRowView(
    { kind: "library", song: albumTrack },
    { ...onAlbum("Supercombo"), unavailable: true },
  );
  assert.equal(view.oneLine, false);
  assert.equal(view.secondLine, "Supercombo");
});

test("a one-line track's downloaded mark sits beside its title, a two-line row's on its second line", () => {
  const one = songRowView({ kind: "library", song: albumTrack }, onAlbum("Supercombo"));
  assert.equal(one.badges.downloaded, true);
  assert.equal(one.downloadedMark, "title");
  const two = songRowView({ kind: "library", song: albumTrack });
  assert.equal(two.downloadedMark, "secondLine");
  const gone = songRowView(
    { kind: "library", song: albumTrack },
    { ...onAlbum("Supercombo"), fileNotFound: true },
  );
  assert.equal(gone.downloadedMark, null);
});

// A list sizes and pools every row of a long playlist up front (#2399): the shape alone, no text.
test("a row's shape is its recycle pool and whether it's one line, as its view says", () => {
  const yt = {
    videoId: "abc",
    title: "Get Lucky",
    artists: ["Daft Punk", "Pharrell Williams"],
    album: "Random Access Memories",
    durationMs: 248000,
    artworkUrl: null,
    explicit: false,
  };
  const album = { credit: "Daft Punk", compilation: false };
  assert.deepEqual(songRowShape({ kind: "library", song: librarySong }), {
    recycleType: "librarySong",
    oneLine: false,
  });
  assert.deepEqual(songRowShape({ kind: "library", song: librarySong }, { album }), {
    recycleType: "librarySong",
    oneLine: true,
  });
  // On a compilation, or with the kind on its second line, a track names its artist.
  assert.equal(
    songRowShape({ kind: "library", song: librarySong }, { album: { ...album, compilation: true } })
      .oneLine,
    false,
  );
  assert.equal(
    songRowShape({ kind: "library", song: librarySong }, { album, kindLine: true }).oneLine,
    false,
  );
  assert.equal(
    songRowShape({ kind: "library", song: librarySong }, { album, unavailable: true }).oneLine,
    false,
  );
  assert.equal(
    songRowShape({ kind: "library", song: librarySong }, { album, leading: { kind: "lead" } })
      .oneLine,
    false,
  );
  assert.deepEqual(songRowShape({ kind: "ytMusic", song: yt }), {
    recycleType: "ytSong",
    oneLine: false,
  });
  // A streamed track numbered on its album page is credited by its artists alone, not its album.
  const solo = { ...yt, artists: ["Daft Punk"] };
  assert.equal(songRowShape({ kind: "ytMusic", song: solo }, { album }).oneLine, false);
  assert.equal(
    songRowShape(
      { kind: "ytMusic", song: solo },
      { album, leading: { kind: "trackNumber", number: 1 } },
    ).oneLine,
    true,
  );
  assert.deepEqual(
    songRowShape({
      kind: "unavailable",
      song: { ...yt, reason: "notFound" },
    }),
    { recycleType: "unavailableEntry", oneLine: false },
  );
  assert.deepEqual(songRowShape({ kind: "discHeader", key: "disc:2", label: "Disc 2" }), {
    recycleType: "discHeader",
    oneLine: false,
  });
  assert.deepEqual(songRowShape({ kind: "loading", key: "42" }), {
    recycleType: "loadingRow",
    oneLine: false,
  });
  assert.deepEqual(
    songRowShape({ kind: "queue", entry: { key: "q1", trackId: "42" }, history: true }),
    { recycleType: "queueHistory", oneLine: false },
  );
  assert.deepEqual(
    songRowShape(
      {
        kind: "queue",
        entry: { key: "q1", trackId: "42" },
        track: { title: "A", artist: "Daft Punk" },
      },
      { album },
    ),
    { recycleType: "queueSong", oneLine: false },
  );
});
