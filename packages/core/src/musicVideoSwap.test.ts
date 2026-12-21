import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  COLLABORATIVE_TEXT_MAX_LENGTH,
  ORIGINAL_SEARCH_AGAIN_MS,
  catalogueOf,
  downloadedVideoType,
  entryMusicVideos,
  entrySwapOf,
  entrySwapsDue,
  entryVideoType,
  originalAmong,
  originalRunLine,
  originalSearchDue,
  originalSearchQuery,
  originalSearchesDue,
  readEntrySwapMark,
  swapsNewestFirst,
  swapsOnItsOwn,
  undoEntrySwap,
  writePlaylistYtSong,
  writeSwappedEntrySong,
  type EntrySwap,
  type OriginalSearch,
  inferredTrackVideoType,
  isMusicVideo,
  readPlaylistImports,
  readPlaylistYtSong,
  recordedVideoType,
  resolveRecognizedSong,
  searchRecording,
  settleUnsearched,
  writePlaylistEntrySong,
  writePlaylistImports,
  type YtAlbumSong,
} from "./index.ts";

describe("video types", () => {
  it("records YouTube Music's kinds", () => {
    assert.equal(recordedVideoType("MUSIC_VIDEO_TYPE_ATV"), "song");
    assert.equal(recordedVideoType("MUSIC_VIDEO_TYPE_OMV"), "omv");
    assert.equal(recordedVideoType("MUSIC_VIDEO_TYPE_UGC"), "ugc");
    assert.equal(recordedVideoType("MUSIC_VIDEO_TYPE_PODCAST_EPISODE"), null);
    assert.equal(recordedVideoType(undefined), null);
  });

  it("infers a video for a file with a video id that came without an album", () => {
    assert.equal(inferredTrackVideoType({ videoType: null, albumless: "video" }), "video");
    assert.equal(inferredTrackVideoType({ videoType: null, albumless: "song" }), null);
    assert.equal(inferredTrackVideoType({ videoType: null, albumless: null }), null);
    assert.equal(inferredTrackVideoType({ videoType: "song", albumless: "video" }), "song");
  });

  it("infers an official video for an entry the video fallback matched", () => {
    assert.equal(entryVideoType({}, true), "omv");
    assert.equal(entryVideoType({}), null);
    assert.equal(entryVideoType({ videoType: "MUSIC_VIDEO_TYPE_ATV" }, true), "song");
  });

  it("counts official, user and inferred videos as music videos", () => {
    assert.deepEqual((["song", "omv", "ugc", "video", null] as const).map(isMusicVideo), [
      false,
      true,
      true,
      true,
      false,
    ]);
  });
});

describe("a download's video type", () => {
  const omv = { videoId: "omv", videoType: "MUSIC_VIDEO_TYPE_OMV" };

  it("is what YouTube said of the video it served", () => {
    assert.equal(downloadedVideoType("atv", omv, "MUSIC_VIDEO_TYPE_ATV"), "song");
    assert.equal(downloadedVideoType("omv", omv, "MUSIC_VIDEO_TYPE_UGC"), "ugc");
  });

  it("is the song's listed kind when YouTube said none and the video is the song's own", () => {
    assert.equal(downloadedVideoType("omv", omv, null), "omv");
    assert.equal(downloadedVideoType("omv", omv, undefined), "omv");
  });

  it("is unknown for another video YouTube said nothing of", () =>
    assert.equal(downloadedVideoType("atv", omv, null), null));

  it("is none without a video (a Soulseek download)", () =>
    assert.equal(downloadedVideoType(null, omv, "MUSIC_VIDEO_TYPE_OMV"), null));
});

/** The kind of [song] once a playlist stored it and read it back. */
const stored = (song: YtAlbumSong) =>
  entryVideoType(readPlaylistYtSong(writePlaylistEntrySong({ source: "stream", song }))!);

describe("an entry keeps YouTube Music's kind in its stored song", () => {
  const wanted = { title: "Skyfall", artists: ["Adele"], album: null, durationMs: 286_000 };
  const official: YtAlbumSong = {
    ...wanted,
    videoId: "DeumyOzKqgI",
    title: "Skyfall (Official Lyric Video)",
    albumId: null,
    durationMs: 290_000,
    artworkUrl: null,
    explicit: false,
    videoType: "MUSIC_VIDEO_TYPE_OMV",
  };

  it("from Search's song", () => assert.equal(stored(official), "omv"));

  it("from the official music video fallback", async () => {
    const song = { ...wanted, artworkUrl: null };
    const answer = await searchRecording(song, async (kind) => ({
      ok: true,
      songs: kind === "songs" ? [] : [official],
    }));
    assert.ok(answer?.ok);
    const settled = settleUnsearched(song, answer);
    assert.equal(settled.kind, "found");
    if (settled.kind === "found" && settled.becomes.source === "stream")
      assert.equal(stored(settled.becomes.song), "omv");
  });

  it("from Recognize", () => {
    const heard = { title: "Skyfall", artist: "Adele", album: null, coverUrl: null };
    const answer = { ok: true, songs: [official] } as const;
    const recognized = resolveRecognizedSong(
      { ...heard, isrc: null, releaseYear: null },
      [],
      answer,
    );
    assert.equal(recognized.kind, "resolved");
    if (recognized.kind === "resolved" && recognized.result.kind === "stream")
      assert.equal(stored(recognized.result.song), "omv");
    else assert.fail("Recognize found no stream");
  });

  it("from an import kept while Wave is closed", () => {
    const kept = readPlaylistImports(
      writePlaylistImports([
        {
          playlistId: 1,
          name: "Mix",
          service: "spotify",
          songs: [{ ...wanted, artworkUrl: null }],
          finds: [{ kind: "ytMusic", song: official }],
          leftOut: [],
          added: 0,
          state: { kind: "importing" },
          cut: null,
        },
      ]),
    );
    const find = kept[0]?.finds[0];
    assert.equal(find?.kind === "ytMusic" ? stored(find.song) : null, "omv");
  });
});

const yt = (videoId: string, over: Partial<YtAlbumSong> = {}): YtAlbumSong => ({
  videoId,
  title: "Like A Villain",
  artists: ["Bad Omens"],
  album: null,
  albumId: null,
  durationMs: 250_000,
  artworkUrl: null,
  explicit: false,
  ...over,
});
const omv = yt("omv", {
  title: "Like A Villain (Official Video)",
  videoType: "MUSIC_VIDEO_TYPE_OMV",
});
const ugc = yt("ugc", { videoType: "MUSIC_VIDEO_TYPE_UGC" });
const original = yt("orig", {
  videoType: "MUSIC_VIDEO_TYPE_ATV",
  album: "The Death Of Peace Of Mind",
  durationMs: 238_000,
});

describe("searching for a music video's original", () => {
  const now = 1_800_000_000_000;
  it("searches what was never searched", () => assert.equal(originalSearchDue(null, now), true));
  it("waits 30 days after a miss", () => {
    assert.equal(
      originalSearchDue({ at: now - ORIGINAL_SEARCH_AGAIN_MS + 1, found: null }, now),
      false,
    );
    assert.equal(originalSearchDue({ at: now - ORIGINAL_SEARCH_AGAIN_MS, found: null }, now), true);
  });
  it("never searches a found original again", () =>
    assert.equal(originalSearchDue({ at: 0, found: original }, now), false));

  it("asks for the title without its video note, then the artists", () =>
    assert.equal(originalSearchQuery(omv), "like a villain Bad Omens"));

  it("takes the same recording's audio track, the video up to 60 s longer", () => {
    assert.equal(originalAmong(omv, [omv, ugc, original])?.videoId, "orig");
    assert.equal(originalAmong({ ...omv, durationMs: 300_000 }, [original]), null);
    assert.equal(originalAmong({ ...omv, durationMs: 234_000 }, [original]), null);
    assert.equal(originalAmong(omv, [{ ...original, title: "Like A Villain (Live)" }]), null);
  });

  it("searches each video due once, skipping found ones and misses under 30 days", () => {
    const searches = new Map<string, OriginalSearch>([
      ["found", { at: 0, found: original }],
      ["recent", { at: now - 1000, found: null }],
      ["old", { at: now - ORIGINAL_SEARCH_AGAIN_MS, found: null }],
    ]);
    const videos = ["found", "recent", "old", "new", "new"].map((id) => yt(id));
    assert.deepEqual(
      originalSearchesDue(videos, searches, now).map((video) => video.videoId),
      ["old", "new"],
    );
  });
});

describe("playlist entries swapped on their own", () => {
  const found = new Map<string, OriginalSearch>([
    ["omv", { at: 1, found: original }],
    ["ugc", { at: 1, found: { ...original, videoId: "orig2" } }],
  ]);
  const entry = (itemId: number, song: YtAlbumSong) => ({
    itemId,
    ytSong: writePlaylistYtSong(song),
  });

  it("swaps official and user-uploaded videos once an original is found", () => {
    assert.equal(swapsOnItsOwn(omv, original, false), true);
    assert.equal(swapsOnItsOwn(ugc, original, false), true);
    assert.equal(swapsOnItsOwn({ videoId: "v" }, original, false, true), true);
  });
  it("leaves a video with no original, a song's own audio, and an undone swap", () => {
    assert.equal(swapsOnItsOwn(omv, null, false), false);
    assert.equal(swapsOnItsOwn(original, yt("other"), false), false);
    assert.equal(swapsOnItsOwn(omv, original, true), false);
  });

  it("writes the original in the entry, keeping the video for Undo", () => {
    const [write] = entrySwapsDue([entry(7, omv)], found, 42);
    assert.equal(write?.itemId, 7);
    assert.equal(readPlaylistYtSong(write!.ytSong)?.videoId, "orig");
    assert.deepEqual(readEntrySwapMark(write!.ytSong), { kind: "swapped", video: omv, at: 42 });
    assert.deepEqual(entrySwapOf("e7", 3, write!.ytSong), {
      entry: "e7",
      playlistId: 3,
      video: omv,
      original,
      at: 42,
    });
  });

  it("writes the same original whichever phone swaps", () => {
    const a = entrySwapsDue([entry(7, omv)], found, 1)[0]!;
    const b = entrySwapsDue([entry(7, omv)], found, 2)[0]!;
    assert.equal(readPlaylistYtSong(a.ytSong)?.videoId, readPlaylistYtSong(b.ytSong)?.videoId);
  });

  it("swaps nothing without an original, a song, an entry swapped already or one undone", () => {
    const swapped = entrySwapsDue([entry(1, omv)], found, 5)[0]!;
    const undone = undoEntrySwap(entrySwapOf("e1", 1, swapped.ytSong)!);
    assert.deepEqual(
      entrySwapsDue(
        [
          entry(2, yt("unknown", { videoType: "MUSIC_VIDEO_TYPE_OMV" })),
          entry(3, original),
          { itemId: 4, ytSong: swapped.ytSong },
          { itemId: 5, ytSong: undone.ytSong },
          { itemId: 6, ytSong: '{"unsearched":true,"title":"x"}' },
        ],
        found,
        9,
      ),
      [],
    );
    assert.deepEqual(
      entryMusicVideos([
        entry(1, omv),
        entry(2, original),
        { itemId: 5, ytSong: undone.ytSong },
        entry(3, ugc),
      ]).map((video) => video.videoId),
      ["omv", "ugc"],
    );
  });

  it("undo brings the video back to the same entry, marked so it stays", () => {
    const write = entrySwapsDue([entry(7, omv)], found, 42)[0]!;
    const undone = undoEntrySwap(entrySwapOf("e7", 3, write.ytSong)!);
    assert.equal(undone.entry, "e7");
    assert.deepEqual(readPlaylistYtSong(undone.ytSong), omv);
    assert.deepEqual(readEntrySwapMark(undone.ytSong), { kind: "undone" });
    assert.equal(entrySwapOf("e7", 3, undone.ytSong), null);
    assert.equal(readEntrySwapMark(writePlaylistYtSong(omv)), null);
    assert.equal(readEntrySwapMark("not json"), null);
  });

  it("reads the kept video within the bounds a collaborative playlist keeps", () => {
    const long = "x".repeat(COLLABORATIVE_TEXT_MAX_LENGTH + 1);
    const cut = "x".repeat(COLLABORATIVE_TEXT_MAX_LENGTH);
    const video = {
      ...omv,
      title: long,
      artists: [long],
      album: long,
      artworkUrl: "https://example.com/a.jpg",
    };
    const mark = readEntrySwapMark(writeSwappedEntrySong(original, video, 42));
    assert.deepEqual(mark, {
      kind: "swapped",
      video: { ...omv, title: cut, artists: [cut], album: cut, artworkUrl: null },
      at: 42,
    });
    const undone = undoEntrySwap(entrySwapOf("e7", 3, writeSwappedEntrySong(original, video, 42))!);
    assert.equal(readPlaylistYtSong(undone.ytSong)?.title, cut);
    assert.equal(readPlaylistYtSong(undone.ytSong)?.artworkUrl, null);
  });

  it("lists swaps newest first", () => {
    const swap = (entryId: string, at: number): EntrySwap => ({
      entry: entryId,
      playlistId: 1,
      video: omv,
      original,
      at,
    });
    assert.deepEqual(
      swapsNewestFirst([swap("a", 1), swap("b", 2), swap("c", 2)]).map((s) => s.entry),
      ["b", "c", "a"],
    );
  });

  it("a swapped entry reads as the original's stored song", () =>
    assert.deepEqual(readPlaylistYtSong(writeSwappedEntrySong(original, omv, 1)), original));

  it("logs a run's counts in one line", () => {
    assert.equal(
      originalRunLine({ pass: true, asked: 3, found: 2, notFound: 1, swapped: 4 }),
      "The one-time pass over every playlist asked 3, found 2, swapped 4 entries, not found 1",
    );
    assert.match(
      originalRunLine({ pass: false, asked: 0, found: 0, notFound: 0, swapped: 0 }),
      /^A search for music videos' originals asked 0/,
    );
  });
});

describe("Swapped for You's text", () => {
  it("names the list, counts the swaps and lines each one in both languages", () => {
    const en = catalogueOf("en").libraryHealth.swapped;
    const pt = catalogueOf("pt-BR").libraryHealth.swapped;
    assert.equal(en.title, "Swapped for You");
    assert.equal(pt.title, "Trocadas sozinhas");
    assert.equal(en.count(1), "1 song");
    assert.equal(pt.count(1_234), "1.234 músicas");
    assert.equal(pt.line("Bad Omens", "Metal"), "Bad Omens · Metal");
    assert.equal(pt.undoFor("Like A Villain"), "Desfazer a troca de “Like A Villain”");
    assert.match(pt.note, /Desfazer traz o videoclipe de volta/);
  });
});
