import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  linkSong,
  recordingKey,
  recordingKeyAlias,
  songAliases,
  songCreditOf,
  songIndex,
  songPlaySource,
  takesSongCredit,
  titleAliasRange,
} from "./index.ts";
import type { SongCandidate } from "./index.ts";

/** A Library file as the client offers it: its tags make its recording key. */
const file = (
  trackId: number,
  tags: {
    title: string;
    artist: string;
    album: string | null;
    albumArtist?: string;
    trackNumber?: number | null;
    durationMs: number | null;
    videoId?: string;
  },
): SongCandidate => {
  const albumArtist = tags.albumArtist ?? tags.artist;
  return {
    trackId,
    videoIds: tags.videoId === undefined ? [] : [tags.videoId],
    recordingKey: recordingKey({
      title: tags.title,
      album: tags.album,
      albumArtist,
      discNumber: null,
      trackNumber: tags.trackNumber ?? null,
    }),
    title: tags.title,
    artist: tags.artist,
    album: tags.album,
    albumArtist,
    durationMs: tags.durationMs,
  };
};

/** A streamed song as the client offers it: its key takes the first artist as album artist, no track number. */
const stream = (
  videoId: string,
  song: { title: string; artists: string[]; album: string | null; durationMs: number | null },
): SongCandidate => ({
  videoIds: [videoId],
  recordingKey: recordingKey({
    title: song.title,
    album: song.album,
    albumArtist: song.artists[0] ?? "",
    discNumber: null,
    trackNumber: null,
  }),
  title: song.title,
  artist: song.artists.join(", "),
  album: song.album,
  albumArtist: song.artists[0] ?? "",
  durationMs: song.durationMs,
});

describe("song identity", () => {
  test("a stream and its download are one song through the video", () => {
    const songs = songIndex();
    const streamed = songs.link(
      stream("vid-1", {
        title: "Night Drive",
        artists: ["Mira Vale", "Odd Pilot"],
        album: "Low Lights",
        durationMs: 214_000,
      }),
    );
    const downloaded = songs.link(
      file(7, {
        title: "Night Drive",
        artist: "Mira Vale feat. Odd Pilot",
        album: "Low Lights",
        albumArtist: "Various Artists",
        trackNumber: 4,
        durationMs: 213_400,
        videoId: "vid-1",
      }),
    );
    assert.equal(downloaded, streamed);
    assert.equal(songs.songs().length, 1);
  });

  test("the download found first and the stream later still make one song", () => {
    const songs = songIndex();
    const downloaded = songs.link(
      file(7, {
        title: "Night Drive",
        artist: "Mira Vale",
        album: "Low Lights",
        albumArtist: "Various Artists",
        trackNumber: 4,
        durationMs: 213_400,
        videoId: "vid-1",
      }),
    );
    const streamed = songs.link(
      stream("vid-1", {
        title: "Night Drive",
        artists: ["Mira Vale"],
        album: "Low Lights",
        durationMs: 214_000,
      }),
    );
    assert.equal(streamed, downloaded);
  });

  test("a stream joins a file of the same recording by key even without a shared video", () => {
    const songs = songIndex();
    const fromFile = songs.link(
      file(3, {
        title: "Paper Moons",
        artist: "Mira Vale",
        album: "Low Lights",
        trackNumber: 2,
        durationMs: 180_000,
      }),
    );
    const streamed = songs.link(
      stream("vid-9", {
        title: "Paper Moons",
        artists: ["Mira Vale"],
        album: "Low Lights",
        durationMs: 181_000,
      }),
    );
    assert.equal(streamed, fromFile);
  });

  test("two files with one key stay two songs when their lengths are 10 s apart", () => {
    const songs = songIndex();
    const tags = { title: "Glass", artist: "Odd Pilot", album: "Shore", trackNumber: 1 };
    const first = songs.link(file(1, { ...tags, durationMs: 200_000 }));
    const second = songs.link(file(2, { ...tags, durationMs: 210_000 }));
    assert.notEqual(second, first);
  });

  test("two files with one key are one song when their lengths are within 3 s", () => {
    const songs = songIndex();
    const tags = { title: "Glass", artist: "Odd Pilot", album: "Shore", trackNumber: 1 };
    const first = songs.link(file(1, { ...tags, durationMs: 200_000 }));
    const second = songs.link(file(2, { ...tags, durationMs: 202_500 }));
    assert.equal(second, first);
  });

  test("a length unknown on either side doesn't keep one key apart", () => {
    const songs = songIndex();
    const tags = { title: "Glass", artist: "Odd Pilot", album: "Shore", trackNumber: 1 };
    const first = songs.link(file(1, { ...tags, durationMs: 200_000 }));
    const second = songs.link(file(2, { ...tags, durationMs: null }));
    assert.equal(second, first);
  });

  test("a live take and the original stay separate songs", () => {
    const songs = songIndex();
    const base = { artist: "Odd Pilot", album: "Shore", durationMs: 200_000 };
    const original = songs.link(file(1, { ...base, title: "Glass" }));
    const live = songs.link(file(2, { ...base, title: "Glass (Live)" }));
    assert.notEqual(live, original);
  });

  test("a remaster and a featured credit are the same recording", () => {
    const songs = songIndex();
    const base = { artist: "Odd Pilot", album: "Shore", durationMs: 200_000 };
    const original = songs.link(file(1, { ...base, title: "Glass" }));
    const remaster = songs.link(file(2, { ...base, title: "Glass (Remastered 2011)" }));
    const featuring = songs.link(
      stream("vid-2", {
        title: "Glass (feat. Mira Vale)",
        artists: ["Odd Pilot", "Mira Vale"],
        album: "Shore",
        durationMs: 201_000,
      }),
    );
    assert.equal(remaster, original);
    assert.equal(featuring, original);
  });

  test("a download sharing a stream's video and a file's key merges the two songs", () => {
    const songs = songIndex();
    const streamed = songs.link(
      stream("vid-1", {
        title: "Night Drive",
        artists: ["Mira Vale"],
        album: "Low Lights",
        durationMs: 214_000,
      }),
    );
    const oldFile = songs.link(
      file(5, {
        title: "Night Drive",
        artist: "Mira Vale & Odd Pilot",
        album: "Low Lights",
        albumArtist: "Various Artists",
        trackNumber: 4,
        durationMs: 213_000,
      }),
    );
    assert.notEqual(oldFile, streamed);
    const downloaded = songs.link(
      file(6, {
        title: "Night Drive",
        artist: "Mira Vale & Odd Pilot",
        album: "Low Lights",
        albumArtist: "Various Artists",
        trackNumber: 4,
        durationMs: 213_500,
        videoId: "vid-1",
      }),
    );
    assert.equal(downloaded, streamed);
    assert.equal(songs.resolve(oldFile), streamed);
    assert.equal(songs.songs().length, 1);
  });

  test("linking the same file again changes nothing", () => {
    const songs = songIndex();
    const candidate = file(1, {
      title: "Glass",
      artist: "Odd Pilot",
      album: "Shore",
      durationMs: 1,
    });
    const first = songs.link(candidate);
    assert.deepEqual(linkSong(candidate, songs.hits(candidate)), {
      kind: "join",
      songId: first,
      aliases: songAliases(candidate),
    });
  });
});

describe("tag edits", () => {
  const before = { title: "Glass", artist: "Odd Pilot", album: "Shore", durationMs: 200_000 };

  test("a retagged file keeps its song and adds its new key", () => {
    const songs = songIndex();
    const song = songs.link(file(1, before));
    const retagged = file(1, { ...before, title: "Glass Houses" });
    assert.equal(songs.link(retagged), song);
    const pulledPlay: SongCandidate = {
      recordingKey: retagged.recordingKey ?? null,
      durationMs: null,
    };
    assert.equal(songs.link(pulledPlay), song);
    const oldKeyPlay: SongCandidate = {
      recordingKey: file(1, before).recordingKey ?? null,
      durationMs: null,
    };
    assert.equal(songs.link(oldKeyPlay), song);
  });

  test("retagging into another song's key merges the two, the file's song kept", () => {
    const songs = songIndex();
    const song = songs.link(file(1, before));
    const other = songs.link(
      stream("vid-4", {
        title: "Tide",
        artists: ["Odd Pilot"],
        album: "Shore",
        durationMs: 201_000,
      }),
    );
    assert.notEqual(other, song);
    const link = linkSong(
      file(1, { ...before, title: "Tide" }),
      songs.hits(file(1, { ...before, title: "Tide" })),
    );
    assert.equal(link.kind, "merge");
    assert.equal(link.songId, song);
    assert.deepEqual(link.kind === "merge" ? link.merged : [], [other]);
  });
});

describe("plays with no recording key", () => {
  const snapshot = (title: string, artist: string, album: string | null): SongCandidate => ({
    title,
    artist,
    album,
    durationMs: null,
  });

  test("snapshot-only plays of one song become one song", () => {
    const songs = songIndex();
    const first = songs.link(snapshot("Glass", "Odd Pilot", "Shore"));
    const second = songs.link(snapshot("glass", "Odd Pilot", "Shore"));
    const elsewhere = songs.link(snapshot("Glass", "Odd Pilot", "Harbour"));
    assert.equal(second, first);
    assert.notEqual(elsewhere, first);
  });

  test("a snapshot-only play joins the song with the same title, artist and album", () => {
    const songs = songIndex();
    const song = songs.link(
      file(1, { title: "Glass", artist: "Odd Pilot", album: "Shore", durationMs: 200_000 }),
    );
    assert.equal(songs.link(snapshot("Glass", "Odd Pilot", "Shore")), song);
  });

  test("plays whose snapshot kept no title or artist don't make one song of different songs", () => {
    // What the listening history's upgrade kept for files deleted before it: no credit at all.
    const songs = songIndex();
    const first = songs.link({ ...snapshot("Unknown song", "", null), recordingKey: "a" });
    const second = songs.link({ ...snapshot("Unknown song", "", null), recordingKey: "b" });
    const untitled = songs.link(snapshot("Unknown song", "Odd Pilot", "Shore"));
    const nobody = songs.link(snapshot("Glass", "", null));
    const alsoNobody = songs.link(snapshot("Glass", "", null));
    assert.equal(new Set([first, second, untitled, nobody, alsoNobody]).size, 5);
  });
});

describe("pulled plays", () => {
  test("a pulled play joins by its recording key when the lengths agree", () => {
    const tags = { title: "Glass", artist: "Odd Pilot", album: "Shore", trackNumber: 3 };
    const song = file(1, { ...tags, durationMs: 200_000 });
    const key = song.recordingKey ?? "";
    const hits = [{ songId: 4, alias: recordingKeyAlias(key), durationMs: 200_000 }];
    assert.equal(linkSong({ recordingKey: key, durationMs: 201_000 }, hits).kind, "join");
    assert.equal(linkSong({ recordingKey: key, durationMs: 230_000 }, hits).kind, "new");
  });

  test("a hit on an alias the candidate doesn't offer is ignored", () => {
    const link = linkSong({ recordingKey: "a", durationMs: null }, [
      { songId: 1, alias: recordingKeyAlias("b"), durationMs: null },
    ]);
    assert.equal(link.kind, "new");
  });
});

describe("a song's credit and what it plays", () => {
  test("a file's credit wins over a stream's, a stream's over a play's", () => {
    assert.equal(takesSongCredit("stream", "file"), true);
    assert.equal(takesSongCredit("file", "stream"), false);
    assert.equal(takesSongCredit("play", "stream"), true);
    assert.equal(takesSongCredit("file", "file"), true);
    assert.equal(takesSongCredit(null, "play"), true);
  });

  test("a merged song keeps the best credit, the survivor's on a tie", () => {
    const credits = [
      { source: "stream" as const, title: "Survivor" },
      { source: "play" as const, title: "Snapshot" },
      { source: "stream" as const, title: "Merged" },
    ];
    assert.equal(songCreditOf(credits)?.title, "Survivor");
    assert.equal(
      songCreditOf([...credits, { source: "file" as const, title: "File" }])?.title,
      "File",
    );
  });

  test("a song plays its file, else its video, else a search", () => {
    const song = { title: "Glass", artist: "Odd Pilot" };
    assert.deepEqual(songPlaySource({ ...song, trackId: 9, videoIds: ["vid-1"] }), {
      kind: "file",
      trackId: 9,
    });
    assert.deepEqual(songPlaySource({ ...song, trackId: null, videoIds: ["vid-1"] }), {
      kind: "stream",
      videoId: "vid-1",
    });
    assert.deepEqual(songPlaySource({ ...song, trackId: null, videoIds: [] }), {
      kind: "search",
      query: "Glass Odd Pilot",
    });
  });

  test("a title's range holds its credits on every album, and no other title's", () => {
    const { from, to } = titleAliasRange("Glass (feat. Someone)")!;
    const inRange = (title: string, artist: string, album: string | null) =>
      songAliases({ title, artist, album, durationMs: null }).some(
        (alias) => alias >= from && alias < to,
      );
    assert.ok(inRange("Glass", "Odd Pilot", "Night"));
    assert.ok(inRange("Glass", "Zebra", null));
    for (const title of ["Glass (Live)", "Glass House", "Glas", "Glasses"])
      assert.ok(!inRange(title, "Odd Pilot", "Night"), title);
    assert.equal(titleAliasRange(""), null);
  });
});
