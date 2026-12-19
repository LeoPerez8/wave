import assert from "node:assert/strict";
import { test } from "node:test";

import {
  stepYtSection,
  ytSearchAsksVideos,
  ytSearchVideoAudioTrack,
  ytSectionView,
  type YtSong,
} from "./index.ts";

const song = (videoId: string, title: string, artists: string[], videoType?: string): YtSong => ({
  videoId,
  title,
  artists,
  album: null,
  durationMs: 290_000,
  artworkUrl: null,
  explicit: false,
  ...(videoType === undefined ? {} : { videoType }),
});

const official = song(
  "DeumyOzKqgI",
  "Skyfall (Official Lyric Video)",
  ["Adele"],
  "MUSIC_VIDEO_TYPE_OMV",
);
const upload = song("upload", "Skyfall Adele cover", ["Someone"], "MUSIC_VIDEO_TYPE_UGC");
const otherSong = song("other", "Skyfall Beats", ["Producer"], "MUSIC_VIDEO_TYPE_ATV");
const NOTHING_IN_LIBRARY = {
  hasSong: () => false,
  hasArtist: () => false,
  hasAlbum: () => false,
};

/** What Online shows for "Skyfall Adele" once YT Music answers with [songs] and [videos]. */
const shown = (query: string, songs: readonly YtSong[], videos?: readonly YtSong[]) => {
  const loading = stepYtSection<YtSong>(
    { status: "idle", pick: null },
    { type: "typed", query, enabled: true, libraryHasResults: false },
  );
  const found = stepYtSection(loading, {
    type: "found",
    query,
    songs,
    artists: [],
    albums: [],
    ...(videos === undefined ? {} : { videos }),
  });
  return ytSectionView(found, NOTHING_IN_LIBRARY);
};

test("Online asks for videos only when no song result matches the query", () => {
  assert.equal(ytSearchAsksVideos("Skyfall Adele", [otherSong]), true);
  assert.equal(ytSearchAsksVideos("Skyfall Adele", []), true);
  const audio = song("audio", "Skyfall", ["Adele"], "MUSIC_VIDEO_TYPE_ATV");
  assert.equal(ytSearchAsksVideos("Skyfall Adele", [otherSong, audio]), false);
});

test("Skyfall Adele shows its official music video, first, when no song result matches", () => {
  const view = shown("Skyfall Adele", [otherSong], [upload, official]);
  assert.deepEqual(
    view?.songs.map((s) => s.videoId),
    ["DeumyOzKqgI", "other"],
  );
  assert.equal(view?.top?.kind === "song" && view.top.song.videoId, "DeumyOzKqgI");
});

test("a query a song result matches shows no video", () => {
  const audio = song("audio", "Skyfall", ["Adele"], "MUSIC_VIDEO_TYPE_ATV");
  const view = shown("Skyfall Adele", [audio], [official]);
  assert.deepEqual(
    view?.songs.map((s) => s.videoId),
    ["audio"],
  );
});

test("user uploads, untyped videos and videos that don't match the query never show", () => {
  const untyped = song("untyped", "Skyfall", ["Adele"]);
  const unrelated = song("unrelated", "Hello (Official Video)", ["Adele"], "MUSIC_VIDEO_TYPE_OMV");
  const ugcAdele = song("ugc", "Skyfall", ["Adele"], "MUSIC_VIDEO_TYPE_UGC");
  const view = shown("Skyfall Adele", [], [upload, untyped, unrelated, ugcAdele]);
  assert.deepEqual(view?.songs, []);
  assert.equal(view?.note, "noMatches");
});

test("no video answer leaves the songs as they were", () => {
  assert.deepEqual(
    shown("Skyfall Adele", [otherSong])?.songs.map((s) => s.videoId),
    ["other"],
  );
});

test("Skyfall Adele asks for and shows the OMV despite karaoke, cover and tribute Songs", () => {
  for (const title of [
    "Skyfall (In the Style of Adele) [Karaoke Version]",
    "Skyfall (In the Style of Adele)",
    "Skyfall Adele Cover",
    "Skyfall (Tribute to Adele)",
  ]) {
    const imitation = song("imitation", title, ["Studio Singers"], "MUSIC_VIDEO_TYPE_ATV");
    assert.equal(ytSearchAsksVideos("Skyfall Adele", [imitation]), true, title);
    assert.deepEqual(shown("Skyfall Adele", [imitation], [upload, official])?.songs, [
      { ...official, title: "Skyfall" },
      imitation,
    ]);
  }
});

test("Skyfall Adele asks for the OMV when the songs it names are all karaoke, whatever else matches", () => {
  // YT Music's Songs for "skyfall adele" in Brazil: Adele's recording isn't among them.
  const onAlbum = (videoId: string, title: string, artists: string[], album: string): YtSong => ({
    ...song(videoId, title, artists, "MUSIC_VIDEO_TYPE_ATV"),
    album,
  });
  const songs = [
    onAlbum("groban", "Skyfall", ["Josh Groban"], "Skyfall"),
    onAlbum("karaoke", "Skyfall - Adele (Piano Karaoke)", ["KaraoKeysPH"], "Skyfall - Adele"),
    onAlbum("rumour", "Rumour Has It", ["Adele"], "21"),
    onAlbum("bossa", "Skyfall", ["Natalie Renoir", "Sixth Finger"], "Bossa N' Adele"),
    onAlbum("tribute", "Skyfall", ["Skyfall"], "Tribute to Adele"),
  ];
  assert.equal(ytSearchAsksVideos("skyfall adele", songs), true);
  const cover = song("sherlock", "Skyfall Adele Allie Sherlock Cover", ["Allie Sherlock"]);
  const view = shown("skyfall adele", songs, [
    official,
    { ...cover, videoType: "MUSIC_VIDEO_TYPE_OMV" },
  ]);
  assert.equal(view?.songs[0]?.videoId, "DeumyOzKqgI");
  assert.equal(view?.top?.kind === "song" && view.top.song.videoId, "DeumyOzKqgI");
});

test("a query naming an original song asks for no video", () => {
  const audio = song("audio", "Skyfall", ["Adele"], "MUSIC_VIDEO_TYPE_ATV");
  const karaoke = song("karaoke", "Skyfall - Adele (Piano Karaoke)", ["KaraoKeysPH"]);
  assert.equal(ytSearchAsksVideos("skyfall adele", [karaoke, audio]), false);
});

test("Skyfall: an official video whose artist has no audio of that title stands in, first and on top", () => {
  // YT Music's Songs for "skyfall" in Brazil: others' Skyfalls, none of Adele's.
  const songs = [
    song("night", "Night Vibe", ["skyfall beats"], "MUSIC_VIDEO_TYPE_ATV"),
    song("nada", "Skyfall", ["Nada Semesta Official"], "MUSIC_VIDEO_TYPE_ATV"),
    song("brass", "Skyfall", ["Brass Band Regensburg"], "MUSIC_VIDEO_TYPE_ATV"),
  ];
  const another = song("another", "Skyfall", ["Adele"], "MUSIC_VIDEO_TYPE_OMV");
  const tribute = song(
    "tribute",
    "Avengers Tribute - Skyfall",
    ["Chumbo Lad"],
    "MUSIC_VIDEO_TYPE_UGC",
  );
  assert.equal(ytSearchAsksVideos("skyfall", songs), false);
  const view = shown("skyfall", songs, [official, tribute, another]);
  // One per artist and title, with its music video note set aside, as the album lists it.
  assert.deepEqual(
    view?.songs.map((s) => [s.videoId, s.title]),
    [
      ["DeumyOzKqgI", "Skyfall"],
      ["night", "Night Vibe"],
      ["nada", "Skyfall"],
      ["brass", "Skyfall"],
    ],
  );
  assert.equal(view?.top?.kind === "song" && view.top.song.videoId, "DeumyOzKqgI");
});

test("an official video whose artist has the song's audio doesn't stand in", () => {
  const audio = song("audio", "Skyfall", ["Adele"], "MUSIC_VIDEO_TYPE_ATV");
  const view = shown("skyfall", [audio], [official]);
  assert.deepEqual(
    view?.songs.map((s) => s.videoId),
    ["audio"],
  );
});

test("an official video the query doesn't name by its title doesn't stand in", () => {
  const hello = song("hello", "Hello (Official Video)", ["Adele"], "MUSIC_VIDEO_TYPE_OMV");
  const audio = song("rumour", "Rumour Has It", ["Adele"], "MUSIC_VIDEO_TYPE_ATV");
  assert.deepEqual(
    shown("adele", [audio], [hello])?.songs.map((s) => s.videoId),
    ["rumour"],
  );
});

test("only the first official video the query names may stand in, so covers' videos stay out", () => {
  const adele = song(
    "adele",
    "Rolling in the Deep (Official Music Video)",
    ["Adele"],
    "MUSIC_VIDEO_TYPE_OMV",
  );
  const cover = song("cover", "Rolling in the Deep", ["Boyce Avenue"], "MUSIC_VIDEO_TYPE_OMV");
  const audio = song("audio", "Rolling in the Deep", ["Adele"], "MUSIC_VIDEO_TYPE_ATV");
  assert.deepEqual(
    shown("rolling in the deep", [audio], [adele, cover])?.songs.map((s) => s.videoId),
    ["audio"],
  );
});

test("of official videos sharing a title and an artist, the most watched stands in for the song", () => {
  // A signed-in account's Videos search can list reuploads YouTube marks official and credits to
  // the artist ahead of the artist's own video: "skyfall" listed two of them before Adele's.
  const viewed = (videoId: string, title: string, views: number | null): YtSong => ({
    ...song(videoId, title, ["Adele"], "MUSIC_VIDEO_TYPE_OMV"),
    views,
  });
  const reupload = viewed("H6ven_YN_nI", "Skyfall", 7_300_000);
  const another = viewed("Chuchh9jwJg", "Skyfall", 2_700_000);
  const adeles = viewed("DeumyOzKqgI", "Skyfall (Official Lyric Video)", 847_000_000);
  const others = [song("097drRaidI4", "Skyfall", ["Nada Semesta Official"])];
  for (const videos of [
    [reupload, another, upload, adeles],
    [adeles, upload, another, reupload],
  ]) {
    const view = shown("skyfall", others, videos);
    assert.deepEqual(
      view?.songs.filter((s) => s.artists.includes("Adele")).map((s) => s.videoId),
      ["DeumyOzKqgI"],
    );
    assert.equal(view?.top?.kind === "song" && view.top.song.videoId, "DeumyOzKqgI");
  }
  // Without counts, YouTube's order decides, as before.
  const unknown = [viewed("first", "Skyfall", null), viewed("second", "Skyfall", null)];
  assert.equal(shown("skyfall", others, unknown)?.songs[0]?.videoId, "first");
});

// #1915: YT Music's Songs answer can leave out a song's album track while Videos has its official
// video; one more Songs search by the video's clean title and artist finds the track.

test("only an official video with no track of it by its artist calls for a Songs search", () => {
  assert.equal(ytSearchVideoAudioTrack("skyfall", [], [official])?.query, "skyfall Adele");
  const track = song("audio", "Skyfall", ["Adele"], "MUSIC_VIDEO_TYPE_ATV");
  assert.equal(ytSearchVideoAudioTrack("skyfall", [track], [official]), null);
  assert.equal(ytSearchVideoAudioTrack("skyfall", [], [upload]), null);
  assert.equal(ytSearchVideoAudioTrack("skyfall", [], undefined), null);
});

test("a music video's title cleans down to the song's title for the Songs search", () => {
  const clip = song(
    "clip",
    "Dr. Sabe Tudo (Official Music Video)",
    ["Ana Frango Elétrico"],
    "MUSIC_VIDEO_TYPE_OMV",
  );
  assert.equal(
    ytSearchVideoAudioTrack("dr. sabe tudo", [], [clip])?.query,
    "dr sabe tudo Ana Frango Elétrico",
  );
});

test("the album track the extra search finds is the top result and first song, with no video", () => {
  const query = "dr. sabe tudo";
  const artist = ["Ana Frango Elétrico"];
  const clip = {
    ...song("clip", "Dr. Sabe Tudo (Official Music Video)", artist, "MUSIC_VIDEO_TYPE_OMV"),
    durationMs: 203_000,
  };
  const unrelated = [song("u1", "Sabe Tudo", ["Someone"]), song("u2", "Doutor", ["Another"])];
  const lookup = ytSearchVideoAudioTrack(query, unrelated, [clip]);
  assert.ok(lookup);
  const cover = song("cover", "Dr. Sabe Tudo", ["Another artist"], "MUSIC_VIDEO_TYPE_ATV");
  const track = {
    ...song("audio", "Dr. Sabe Tudo", artist, "MUSIC_VIDEO_TYPE_ATV"),
    durationMs: 199_000,
  };
  const view = shown(query, lookup.resolve([cover, track]), [clip]);
  assert.equal(view?.top?.kind === "song" && view.top.song.videoId, "audio");
  assert.equal(view?.songs[0]?.videoId, "audio");
  assert.ok(!view?.songs.some((item) => item.videoId === "clip"));
  // No track of the video's artist: the video stays first, as before.
  assert.equal(shown(query, lookup.resolve([cover]), [clip])?.songs[0]?.videoId, "clip");
});

test("a lyric video longer than its track still finds it, for a partial query too", () => {
  const lookup = ytSearchVideoAudioTrack("skyf", [], [official]);
  assert.ok(lookup);
  assert.equal(lookup.query, "skyfall Adele");
  const track = {
    ...song("audio", "Skyfall", ["Adele"], "MUSIC_VIDEO_TYPE_ATV"),
    durationMs: 286_000,
  };
  assert.deepEqual(
    shown("skyf", lookup.resolve([track]), [official])?.songs.map((item) => item.videoId),
    ["audio"],
  );
});
