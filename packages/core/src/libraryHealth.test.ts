import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  bestCopy,
  duplicatesResolved,
  duplicatesToTrash,
  copyFormat,
  coverAlbums,
  freedBytes,
  healthCount,
  healthFixIds,
  healthLeftCount,
  healthMark,
  healthMarkBuckets,
  HEALTH_MARK_BUCKETS,
  readHealthMarkBucket,
  storedHealthMarkBucket,
  SYNCED_VALUE_MAX,
  healthLeaveChoices,
  healthLeftSongs,
  markHealth,
  unmarkHealth,
  healthAfterChange,
  healthBarPercent,
  healthContext,
  healthFixStarted,
  healthHeader,
  healthHeaderKind,
  healthPatch,
  healthRow,
  healthSourceLine,
  healthRunEnded,
  healthSummary,
  healthToFix,
  libraryHealth,
  liveHealthMarks,
  NO_HEALTH_RUN,
  type DuplicateCopy,
  type HealthContext,
  type HealthSong,
} from "./index.ts";
import { en } from "./catalogueEn.ts";
import { ptBR } from "./cataloguePtBr.ts";

const song = (id: number, over: Partial<HealthSong> = {}): HealthSong => ({
  id,
  path: `/music/${id}.mp3`,
  albumId: 1,
  recordingKey: `album\u001fsong ${id}\u001f1.${id}`,
  durationMs: 200_000,
  hasLyrics: true,
  genre: "Rock",
  trackNumber: id,
  year: 2001,
  explicit: "clean",
  thumbPath: "/thumbs/1.jpg",
  albumless: null,
  ...over,
});

const copy = (id: number, over: Partial<DuplicateCopy> = {}): DuplicateCopy => ({
  id,
  path: `/music/${id}.mp3`,
  bitrateKbps: 320,
  sizeBytes: 10_000_000,
  plays: 0,
  favorite: false,
  playlists: [],
  ...over,
});

const QUIET: HealthContext = {
  online: true,
  lookupsOn: true,
  run: null,
  lookedUp: [],
  stopped: null,
};

describe("libraryHealth", () => {
  it("counts each problem by Fix Songs' criteria and the share in order, rounded down", () => {
    const health = libraryHealth([
      song(1),
      song(2, { hasLyrics: false }),
      song(3, { genre: null, thumbPath: null }),
      song(4, { year: null }),
      song(5),
      song(6),
    ]);
    assert.deepEqual(health.counts.lyrics.ids, [2]);
    assert.deepEqual(health.counts.genre.ids, [3]);
    assert.deepEqual(health.counts.cover.ids, [3]);
    assert.deepEqual(health.counts.place.ids, [4]);
    assert.equal(health.inOrder, 3);
    assert.equal(health.percent, 50);
  });

  it("never says 100% with something left", () => {
    const songs = Array.from({ length: 1000 }, (_, i) => song(i + 1));
    const health = libraryHealth([...songs, song(1001, { hasLyrics: false })]);
    assert.equal(health.percent, 99);
  });

  it("takes a song left as is out of that problem's count only", () => {
    const instrumental = song(2, { hasLyrics: false, genre: null });
    const health = libraryHealth(
      [song(1), instrumental],
      new Set([healthMark("lyrics", instrumental)]),
    );
    assert.deepEqual(health.counts.lyrics.ids, []);
    assert.deepEqual(health.counts.lyrics.left, [2]);
    assert.deepEqual(health.counts.genre.ids, [2]);
    assert.equal(healthLeftCount(health), 1);
  });

  it("finds the same recording on the same album within 3 s, not on another album", () => {
    const key = "album\u001fintro\u001f1.1";
    const health = libraryHealth([
      song(1, { recordingKey: key, durationMs: 128_000 }),
      song(2, { recordingKey: key, durationMs: 130_500, path: "/music/2.flac" }),
      song(3, { recordingKey: key, durationMs: 190_000 }),
      song(4, { recordingKey: "single\u001fintro" }),
    ]);
    assert.deepEqual(health.duplicates, [{ ids: [1, 2] }]);
    assert.equal(healthCount(health, "duplicates"), 1);
    // The copy that would stay is in order; the other isn't.
    assert.equal(health.inOrder, 3);
  });

  it("spares the copy Keep the Best would keep, not the group's first", () => {
    const key = "album\u001fintro\u001f1.1";
    // A comes first but has no cover; B (lossless) is the copy that stays.
    const songs = [
      song(1, { recordingKey: key, thumbPath: null }),
      song(2, { recordingKey: key, path: "/music/2.flac" }),
      song(3),
    ];
    const copies = new Map([
      [1, copy(1)],
      [2, copy(2, { path: "/music/2.flac" })],
    ]);
    const health = libraryHealth(songs, new Set(), copies);
    assert.equal(bestCopy([copy(1), copy(2, { path: "/music/2.flac" })]).keep.id, 2);
    assert.equal(health.total - health.inOrder, 1, "A is not in order, once; B is");
    assert.equal(health.percent, 66);
    // Before the copies are read, the group's first stands in for the copy that stays.
    assert.equal(libraryHealth(songs).total - libraryHealth(songs).inOrder, 2);
  });

  it("sends every online problem's songs to one Fix Songs run, each once", () => {
    const health = libraryHealth([
      song(1, { hasLyrics: false, genre: null }),
      song(2, { thumbPath: null }),
      song(3),
    ]);
    assert.deepEqual(healthFixIds(health).toSorted(), [1, 2]);
  });

  it("lists missing covers by album, most songs first", () => {
    const songs = [
      song(1, { thumbPath: null, albumId: 7 }),
      song(2, { thumbPath: null, albumId: 9 }),
      song(3, { thumbPath: null, albumId: 9 }),
    ];
    assert.deepEqual(coverAlbums(libraryHealth(songs), songs), [
      { albumId: 9, songs: 2 },
      { albumId: 7, songs: 1 },
    ]);
  });

  it("drops a mark once its problem is gone", () => {
    const now = song(1);
    const marks = new Set([healthMark("lyrics", now)]);
    assert.deepEqual([...liveHealthMarks([now], marks)], []);
    const still = song(1, { hasLyrics: false });
    assert.deepEqual([...liveHealthMarks([still], marks)], [healthMark("lyrics", still)]);
  });

  it("keeps the marks of recordings not on this phone, and of problems it doesn't count", () => {
    const here = song(1);
    const elsewhere = song(2, { hasLyrics: false, recordingKey: "another phone's" });
    const newer = `tempo\u001f${here.recordingKey}`;
    const marks = new Set([healthMark("lyrics", elsewhere), healthMark("cover", here), newer]);
    assert.deepEqual([...liveHealthMarks([here], marks)].toSorted(), [
      healthMark("lyrics", elsewhere),
      newer,
    ]);
  });
});

it("No Genre leaves out a song with a genre beside its missing tag, and the share follows", () => {
  const songs = [
    song(1, { genre: null }),
    song(2, { genre: null, besideGenre: "Shoegaze" }),
    song(3, { besideGenre: "Nu Metal" }),
    // A tag Wave wrote wrongly still has its replacement offered.
    song(4, { besideGenre: "Dance", genreReplacement: "Dance" }),
  ];
  const health = libraryHealth(songs);
  assert.deepEqual(health.counts.genre.ids, [1, 4]);
  assert.equal(health.percent, 50);
});

describe("Leave as Is", () => {
  it("marks one problem of one recording: out of that count and the share, the file untouched", () => {
    const songs = [song(1), song(2, { hasLyrics: false, genre: null })];
    const before = libraryHealth(songs);
    const marks = markHealth(new Set(), "lyrics", [songs[1]!]);
    const after = libraryHealth(songs, marks);
    assert.deepEqual(after.counts.lyrics, { ids: [], left: [2] });
    assert.deepEqual(after.counts.genre.ids, [2]);
    assert.equal(before.inOrder, 1);
    assert.equal(after.inOrder, 1);
    const instrumental = libraryHealth([song(1), song(2, { hasLyrics: false })], marks);
    assert.equal(instrumental.percent, 100);
  });

  it("holds by recording, so another file of it (another phone's) is left as is too", () => {
    const here = song(2, { hasLyrics: false });
    const there = song(9, {
      hasLyrics: false,
      path: "/other/2.mp3",
      recordingKey: here.recordingKey,
    });
    const marks = markHealth(new Set(), "lyrics", [here]);
    assert.deepEqual(libraryHealth([there], marks).counts.lyrics.left, [9]);
  });

  it("offers the album when another song of that album has the same problem", () => {
    const songs = [
      song(1, { hasLyrics: false, albumId: 4 }),
      song(2, { hasLyrics: false, albumId: 4 }),
      song(3, { hasLyrics: false, albumId: 5 }),
      song(4, { albumId: 5, genre: null }),
    ];
    const health = libraryHealth(songs);
    assert.deepEqual(healthLeaveChoices(health, songs, "lyrics", 1), { song: [1], album: [1, 2] });
    assert.deepEqual(healthLeaveChoices(health, songs, "lyrics", 3), { song: [3], album: null });
    // A song already left as is on the album doesn't count as another.
    const left = libraryHealth(songs, markHealth(new Set(), "lyrics", [songs[1]!]));
    assert.deepEqual(healthLeaveChoices(left, songs, "lyrics", 1), { song: [1], album: null });
  });

  it("lists the songs left as they are, each with its problems in the page's order", () => {
    const songs = [
      song(1, { hasLyrics: false, thumbPath: null }),
      song(2, { year: null }),
      song(3),
    ];
    let marks = markHealth(new Set(), "lyrics", [songs[0]!]);
    marks = markHealth(marks, "cover", [songs[0]!]);
    marks = markHealth(marks, "place", [songs[1]!]);
    assert.deepEqual(healthLeftSongs(libraryHealth(songs, marks)), [
      { id: 1, problems: ["cover", "lyrics"] },
      { id: 2, problems: ["place"] },
    ]);
  });

  it("undoes every problem a song was left as is for, and only that song's", () => {
    const songs = [song(1, { hasLyrics: false, thumbPath: null }), song(2, { hasLyrics: false })];
    let marks = markHealth(new Set(), "lyrics", songs);
    marks = markHealth(marks, "cover", [songs[0]!]);
    const undone = unmarkHealth(marks, songs[0]!);
    assert.deepEqual([...undone], [healthMark("lyrics", songs[1]!)]);
    assert.equal(marks.size, 3);
  });

  it("says the problem first, then the artist, in both languages", () => {
    assert.equal(en.libraryHealth.leftLine(["lyrics"], "Muse"), "No Lyrics · Muse");
    assert.equal(
      ptBR.libraryHealth.leftLine(["cover", "lyrics"], "Muse"),
      "Sem capa · Sem letra · Muse",
    );
    assert.equal(ptBR.libraryHealth.undoFor("Hysteria"), "Desfazer Deixar como está de “Hysteria”");
    assert.equal(en.libraryHealth.undoFor("Hysteria"), "Undo Leave as Is for “Hysteria”");
  });
});

describe("bestCopy", () => {
  it("keeps lossless, then the higher bitrate, plays, a star, then the oldest", () => {
    assert.equal(bestCopy([copy(1), copy(2, { path: "/m/2.flac", bitrateKbps: 900 })]).keep.id, 2);
    assert.equal(bestCopy([copy(1, { bitrateKbps: 128 }), copy(2)]).keep.id, 2);
    assert.equal(bestCopy([copy(1), copy(2, { plays: 3 })]).keep.id, 2);
    assert.equal(bestCopy([copy(1), copy(2, { favorite: true })]).keep.id, 2);
    assert.equal(bestCopy([copy(2), copy(1)]).keep.id, 1);
  });

  it("merges the star, plays and playlists of the copy that goes, none twice", () => {
    const choice = bestCopy([
      copy(1, { path: "/m/1.flac", playlists: [4] }),
      copy(2, { plays: 3, favorite: true, playlists: [4, 9] }),
    ]);
    assert.deepEqual(choice.drop[0]?.merge, {
      star: true,
      movePlays: true,
      repoint: [9],
      remove: [4],
    });
  });

  it("hands each copy that goes to the one that stays as it stands after the copies before", () => {
    const choice = bestCopy([
      copy(1, { path: "/m/1.flac" }),
      copy(2, { favorite: true, playlists: [4] }),
      copy(3, { plays: 2, favorite: true, playlists: [4, 7] }),
    ]);
    assert.deepEqual(
      choice.drop.map((d) => d.merge),
      [
        { star: true, movePlays: false, repoint: [4], remove: [] },
        // Playlist 4 holds the copy that stays now, and it is starred.
        { star: false, movePlays: true, repoint: [7], remove: [4] },
      ],
    );
  });

  it("hands nothing when the copy that goes has nothing", () => {
    assert.equal(bestCopy([copy(1, { path: "/m/1.flac" }), copy(2)]).drop[0]?.merge, null);
  });

  it("keeps the copy chosen by a tap", () => {
    assert.equal(bestCopy([copy(1, { path: "/m/1.flac" }), copy(2)], 2).keep.id, 2);
  });

  it("names a copy's format and frees the size of every copy that goes", () => {
    assert.equal(copyFormat(copy(1, { path: "/m/a song.flac" })), "FLAC");
    assert.equal(copyFormat(copy(1, { path: "/m/no extension" })), "");
    const choice = bestCopy([
      copy(1, { path: "/m/1.flac", sizeBytes: 30 }),
      copy(2, { sizeBytes: 8 }),
      copy(3, { sizeBytes: 5 }),
    ]);
    assert.equal(freedBytes([choice, choice]), 26);
  });
});

describe("healthRow", () => {
  it("offers Fix online, See for duplicates and nothing at zero", () => {
    assert.deepEqual(healthRow("lyrics", 3, QUIET), {
      source: "lrclib",
      action: "fix",
      disabled: false,
    });
    assert.deepEqual(healthRow("duplicates", 2, { ...QUIET, online: false }), {
      source: "bestCopy",
      action: "see",
      disabled: false,
    });
    assert.deepEqual(healthRow("cover", 0, QUIET), {
      source: "none",
      action: null,
      disabled: false,
    });
  });

  it("dims Fix offline, drops it with lookups off and shows a run's progress", () => {
    assert.equal(healthRow("genre", 3, { ...QUIET, online: false }).disabled, true);
    assert.equal(healthRow("genre", 3, { ...QUIET, lookupsOn: false }).action, null);
    assert.equal(
      healthRow("lyrics", 3, { ...QUIET, run: { fixing: ["cover"], queued: ["lyrics"] } }).source,
      "queued",
    );
  });

  it("says Not found with See after a run, and Try again after it stopped", () => {
    assert.deepEqual(healthRow("cover", 3, { ...QUIET, lookedUp: ["cover"] }), {
      source: "notFound",
      action: "see",
      disabled: false,
    });
    const stopped = healthRow("genre", 3, {
      ...QUIET,
      stopped: { problem: "genre", service: "Deezer" },
    });
    assert.equal(stopped.action, "retry");
    assert.equal(healthSourceLine(stopped, en.libraryHealth), "Stopped: Deezer didn't answer");
    assert.equal(healthSourceLine(stopped, ptBR.libraryHealth), "Parou: o Deezer não respondeu");
    assert.equal(
      healthSourceLine(healthRow("lyrics", 3, QUIET), en.libraryHealth),
      "Look up on LRCLIB",
    );
  });
});

describe("healthSummary", () => {
  it("says the share in order and what's left, all in order, or waits for the scan", () => {
    const health = libraryHealth([song(1), song(2, { hasLyrics: false })]);
    assert.equal(healthSummary(health, false), "50% in order · 1 song to check");
    assert.equal(healthSummary(libraryHealth([song(1)]), false, ptBR), "Tudo em ordem");
    assert.equal(healthSummary(health, true, ptBR), "Esperando a verificação");
  });
});

describe("healthHeader", () => {
  const health = libraryHealth([song(1), song(2, { hasLyrics: false })]);
  const quiet = { run: null, online: true, lookupsOn: true };

  it("says the total and the share in order, or just the total with everything in order", () => {
    assert.equal(healthHeader(health, quiet, ptBR), "2 músicas · 50% em ordem");
    const tidy = libraryHealth(Array.from({ length: 2339 }, (_, i) => song(i + 1)));
    assert.equal(healthHeader(tidy, quiet, ptBR), "2.339 músicas");
    assert.equal(healthHeader(tidy, quiet), "2,339 songs");
  });

  it("follows a run in place of the line, and says when the phone is offline", () => {
    assert.equal(
      healthHeader(health, { ...quiet, run: { done: 212, total: 595 } }, ptBR),
      "Corrigindo músicas… 212 de 595",
    );
    assert.equal(
      healthHeader(health, { ...quiet, online: false }, ptBR),
      "Sem conexão. Corrigir volta quando o celular estiver online.",
    );
    // Offline only matters while there is something Fix would do.
    assert.equal(
      healthHeader(health, { ...quiet, online: false, lookupsOn: false }, ptBR),
      "2 músicas · 50% em ordem",
    );
  });

  it("counts while nothing is in memory yet", () => {
    assert.equal(healthHeader(null, quiet, ptBR), "Contando…");
  });

  it("fills the bar with the share in order, or with the run's progress while it runs", () => {
    assert.equal(healthBarPercent(health, null), 50);
    assert.equal(healthBarPercent(health, { done: 1, total: 3 }), 33);
    assert.equal(healthBarPercent(null, null), 0);
  });
});

describe("a Fix run from Library Health", () => {
  const songs = [
    song(1, { thumbPath: null }),
    song(2, { hasLyrics: false }),
    song(3, { hasLyrics: false, genre: null }),
    song(4),
  ];
  const health = libraryHealth(songs);
  const live = { online: true, lookupsOn: true, running: true };

  it("sends the problems' songs, the first row with songs fixing and the others queued", () => {
    const { state, ids } = healthFixStarted(NO_HEALTH_RUN, health, ["lyrics", "cover"]);
    assert.deepEqual([...ids].toSorted(), [1, 2, 3]);
    assert.deepEqual(healthContext(state, health, live).run, {
      fixing: ["cover"],
      queued: ["lyrics"],
    });
    // Covers done: the next row with songs is the one fixing.
    const covered = libraryHealth(songs.map((s) => (s.id === 1 ? song(1) : s)));
    assert.deepEqual(healthContext(state, covered, live).run, {
      fixing: ["lyrics"],
      queued: [],
    });
    assert.equal(healthContext(state, health, { ...live, running: false }).run, null);
  });

  it("says Not found for what a finished run left, until a song it never saw comes in", () => {
    const { state } = healthFixStarted(NO_HEALTH_RUN, health, ["lyrics"]);
    const after = libraryHealth([song(1, { thumbPath: null }), song(2, { hasLyrics: false })]);
    const ended = healthRunEnded(state, after, "done");
    assert.deepEqual(healthContext(ended, after, live).lookedUp, ["lyrics"]);
    assert.equal(healthRow("lyrics", 1, healthContext(ended, after, live)).action, "see");
    assert.deepEqual(healthToFix(after, healthContext(ended, after, live)), ["cover"]);
    const downloaded = libraryHealth([...songs, song(9, { hasLyrics: false })]);
    assert.deepEqual(healthContext(ended, downloaded, live).lookedUp, []);
  });

  it("offers Fix again when a song already looked up gets a genre to replace its own", () => {
    const before = libraryHealth([song(1, { genre: null })]);
    const { state } = healthFixStarted(NO_HEALTH_RUN, before, ["genre"]);
    const ended = healthRunEnded(state, before, "done");
    assert.deepEqual(healthContext(ended, before, live).lookedUp, ["genre"]);
    const found = libraryHealth([song(1, { genre: "Rock", genreReplacement: "Funk" })]);
    const context = healthContext(ended, found, { ...live, running: false });
    assert.equal(healthRow("genre", 1, context).action, "fix");
    assert.deepEqual(healthToFix(found, context), ["genre"]);
  });

  it("stops on the row it was fixing, and a cancelled run leaves the rows as they were", () => {
    const { state } = healthFixStarted(NO_HEALTH_RUN, health, ["cover", "lyrics"]);
    const stopped = healthRunEnded(state, health, { unreachable: ["Deezer", "LRCLIB"] });
    assert.deepEqual(stopped.stopped, { problem: "cover", service: "Deezer" });
    assert.equal(healthRow("cover", 1, healthContext(stopped, health, live)).source, "stopped");
    assert.equal(healthRow("lyrics", 2, healthContext(stopped, health, live)).action, "fix");
    const cancelled = healthRunEnded(state, health, "cancelled");
    assert.deepEqual(healthContext(cancelled, health, live).lookedUp, []);
    assert.equal(cancelled.stopped, null);
    // Try Again clears the stop.
    assert.equal(healthFixStarted(stopped, health, ["cover"]).state.stopped, null);
  });

  it("offers Fix again for a song that failed, also one an earlier run looked up", () => {
    const { state } = healthFixStarted(NO_HEALTH_RUN, health, ["lyrics"]);
    const failed = healthRunEnded(state, health, "done", { failed: { lyrics: [2] } });
    const context = healthContext(failed, health, { ...live, running: false });
    assert.equal(healthRow("lyrics", 2, context).action, "fix");
    assert.ok(healthToFix(health, context).includes("lyrics"));
    const found = healthRunEnded(state, health, "done");
    const again = healthRunEnded(
      healthFixStarted(found, health, ["lyrics"]).state,
      health,
      "done",
      { failed: { lyrics: [3] } },
    );
    assert.deepEqual(again.lookedUp.lyrics, [2]);
  });

  it("keeps what another run was sent while the ended one was counted", () => {
    const { state } = healthFixStarted(NO_HEALTH_RUN, health, ["cover"]);
    const ended = healthRunEnded(state, health, "done", {
      since: { cover: [1], lyrics: [2, 3] },
    });
    assert.deepEqual(ended.sent, { cover: [1], lyrics: [2, 3] });
    assert.deepEqual(Object.keys(ended.lookedUp), ["cover"]);
    const stopped = healthRunEnded(
      state,
      health,
      { unreachable: ["Deezer"] },
      { since: { cover: [1] } },
    );
    assert.equal(stopped.stopped, null, "it is being tried again");
  });

  it("stops on the row whose service didn't answer, and names that service", () => {
    const { state } = healthFixStarted(NO_HEALTH_RUN, health, ["cover", "lyrics"]);
    // Deezer answered; LRCLIB didn't.
    const stopped = healthRunEnded(state, health, { unreachable: ["LRCLIB"] });
    assert.deepEqual(stopped.stopped, { problem: "lyrics", service: "LRCLIB" });
    const row = healthRow("lyrics", 2, healthContext(stopped, health, live));
    assert.equal(healthSourceLine(row, en.libraryHealth), "Stopped: LRCLIB didn't answer");
    assert.equal(healthRow("cover", 1, healthContext(stopped, health, live)).source, "deezer");
  });
});

describe("when Library Health counts again", () => {
  it("counts after a download, waits for a scan's end and patches a run's songs", () => {
    assert.equal(healthAfterChange({ kind: "tracks", ids: [4], burst: true }, false), "count");
    assert.equal(
      healthAfterChange({ kind: "tracks", ids: [4], burst: true, scanned: true }, false),
      "stale",
    );
    assert.equal(healthAfterChange({ kind: "tracks", ids: [4] }, true), "patch");
    assert.equal(healthAfterChange({ kind: "tracks", ids: [4] }, false), "stale");
    assert.equal(healthAfterChange({ kind: "tracks" }, true), "stale");
    assert.equal(healthAfterChange({ kind: "plays", ids: [4] }, false), "none");
  });

  it("patches the songs read again in place, drops the gone and adds the new", () => {
    const files = [song(1), song(2), song(3)];
    const patched = healthPatch(files, [song(2, { hasLyrics: false }), song(5)], [2, 3, 5]);
    assert.deepEqual(
      patched.map((f) => [f.id, f.hasLyrics]),
      [
        [1, true],
        [2, false],
        [5, true],
      ],
    );
  });
});

describe("Library Health's header line", () => {
  const context = { run: null, online: true, lookupsOn: true };
  const missing = (count: number) =>
    libraryHealth(Array.from({ length: 4 }, (_, id) => song(id + 1, { hasLyrics: id >= count })));
  it("is about the same thing while a count or a run only moves on", () => {
    assert.equal(healthHeaderKind(missing(3), context), healthHeaderKind(missing(1), context));
    const running = (done: number) =>
      healthHeaderKind(missing(3), { ...context, run: { done, total: 3 } });
    assert.equal(running(0), "running");
    assert.equal(running(2), "running");
  });
  it("changes with what it says", () => {
    assert.equal(healthHeaderKind(null, context), "counting");
    assert.equal(healthHeaderKind(missing(1), context), "share");
    assert.equal(healthHeaderKind(missing(1), { ...context, online: false }), "offline");
    assert.equal(
      healthHeaderKind(missing(1), { ...context, online: false, lookupsOn: false }),
      "share",
    );
    assert.equal(healthHeaderKind(missing(0), { ...context, online: false }), "clear");
  });
});

describe("Library Health's rows", () => {
  it("name year and track number shortly in both languages", () => {
    assert.equal(ptBR.libraryHealth.problems.place, "Sem ano ou faixa");
    assert.equal(healthHeader(null, { run: null, online: true, lookupsOn: true }), "Counting…");
    assert.equal(en.libraryHealth.problems.place, "No Year or Track");
  });
});

describe("Leave as Is marks sync", () => {
  const marked = (n: number, problems: readonly ("lyrics" | "cover")[] = ["lyrics"]) => {
    let marks = new Set<string>();
    for (let i = 0; i < n; i++)
      for (const problem of problems)
        marks = markHealth(marks, problem, [
          song(i, { recordingKey: `album ${i}\u001ftitle ${i}` }),
        ]);
    return marks;
  };

  it("spreads the marks over a fixed few values that read back as the same marks", () => {
    const marks = marked(500, ["lyrics", "cover"]);
    const buckets = healthMarkBuckets(marks);
    assert.ok(buckets !== null);
    assert.equal(buckets.length, HEALTH_MARK_BUCKETS);
    const back = new Set<string>();
    for (const bucket of buckets) {
      const stored = storedHealthMarkBucket(bucket);
      assert.ok(stored === null || stored.length <= SYNCED_VALUE_MAX);
      for (const mark of readHealthMarkBucket(stored)) back.add(mark);
    }
    assert.deepEqual([...back].toSorted(), [...marks].toSorted());
  });

  it("keeps a recording's marks in one value, always the same, so a change touches it alone", () => {
    const marks = marked(40);
    const before = healthMarkBuckets(marks)!;
    const extra = song(7, { recordingKey: "album 7\u001ftitle 7" });
    const after = healthMarkBuckets(markHealth(marks, "cover", [extra]))!;
    const changed = after.flatMap((bucket, i) =>
      storedHealthMarkBucket(bucket) === storedHealthMarkBucket(before[i]!) ? [] : [i],
    );
    assert.equal(changed.length, 1);
    assert.ok(after[changed[0]!]!.has(healthMark("lyrics", extra)));
    assert.ok(after[changed[0]!]!.has(healthMark("cover", extra)));
  });

  it("refuses marks one value can't hold, and stores nothing for none", () => {
    assert.equal(healthMarkBuckets(marked(HEALTH_MARK_BUCKETS * 1000)), null);
    assert.deepEqual(
      healthMarkBuckets(new Set())!.map(storedHealthMarkBucket),
      Array.from({ length: HEALTH_MARK_BUCKETS }, () => null),
    );
  });

  it("reads what a newer Wave marks and leaves out what isn't a mark", () => {
    const stored = JSON.stringify({ a: ["lyrics", "tempo"], b: "lyrics", c: [3] });
    assert.deepEqual([...readHealthMarkBucket(stored)].toSorted(), [
      "lyrics\u001fa",
      "tempo\u001fa",
    ]);
    assert.deepEqual([...readHealthMarkBucket("not json")], []);
  });
});

describe("resolving duplicates", () => {
  const choices = [
    bestCopy([
      copy(1, { path: "/m/1.flac", sizeBytes: 30_000_000 }),
      copy(2, { sizeBytes: 9_000_000 }),
    ]),
    bestCopy([
      copy(5, { path: "/m/5.flac" }),
      copy(6, { path: "/m/6.mp3", sizeBytes: 26_000_000 }),
      copy(7, { path: "/m/7.mp3", sizeBytes: 26_000_000 }),
    ]),
  ];

  it("asks Android to trash every copy that goes", () => {
    assert.deepEqual(duplicatesToTrash(choices), ["/music/2.mp3", "/m/6.mp3", "/m/7.mp3"]);
  });

  it("takes the copies that go out of the Library once Android trashed them, and says what it freed", () => {
    assert.deepEqual(duplicatesResolved(choices, "granted", "en"), {
      undo: false,
      leave: [2, 6, 7],
      toast: "2 duplicates resolved · 61 MB freed",
    });
    assert.equal(
      duplicatesResolved(choices.slice(0, 1), "granted", "pt-BR").toast,
      "1 duplicada resolvida · 9 MB liberados",
    );
  });

  it("undoes the merge and keeps every file when Android says no or can't ask", () => {
    for (const answer of ["denied", "failed"] as const)
      assert.deepEqual(duplicatesResolved(choices, answer, "pt-BR"), {
        undo: true,
        leave: [],
        toast: "Nenhum arquivo foi apagado",
      });
  });

  it("deletes nothing when no group could be merged", () => {
    assert.deepEqual(duplicatesResolved([], "granted", "en"), {
      undo: false,
      leave: [],
      toast: "No file was deleted",
    });
  });
});
