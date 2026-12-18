import assert from "node:assert/strict";
import { test } from "node:test";

import {
  YT_SEARCH_NO_LIBRARY,
  stepYtSection,
  ytSearchSingleToRead,
  ytSearchVideoAudioTrack,
  ytSectionView,
  type YtArtistAlbum,
  type YtSong,
} from "./index.ts";

// A tester's signed-in answers to "be your love" (#1955), from her app log.

const song = (videoId: string, title: string, artist: string, videoType?: string): YtSong => ({
  videoId,
  title,
  artists: [artist],
  album: null,
  durationMs: 200_000,
  artworkUrl: null,
  explicit: false,
  ...(videoType === undefined ? {} : { videoType }),
});

const release = (
  browseId: string,
  title: string,
  artist: string,
  releaseType: "single" | "ep" | "album" | null = "single",
): YtArtistAlbum => ({
  kind: "album",
  releaseType,
  browseId,
  title,
  artists: [artist],
  year: null,
  artworkUrl: null,
});

const QUERY = "be your love";

const OTHER_SONGS = [
  song("OzrFLN_RWqk", "Piece Of Your Love", "Rod Wave"),
  song("MagjVpk4KIU", "Waiting For Your Love", "Stevie B"),
  song("ykMAlFSyaYY", "Its Your Love", "Naresh Iyer"),
  song("PQBN518hkpo", "Might Be Your Love", "America"),
];
const COMPILATION_COPY = song("8HfJu1U4tj8", "Be Your Love", "Various Artists");
const VIDEOS = [
  song("DsK0U7LlTAU", "'Your Love' By The Outfield | Cover", "A Show", "MUSIC_VIDEO_TYPE_UGC"),
  song("meH877ddGeo", "O Poder do Teu Amor (Ao Vivo)", "Sarah Beatriz", "MUSIC_VIDEO_TYPE_OMV"),
];
const SINGLE = release("MPREb_IENQCQgXmlf", "Be Your Love", "Bishop Briggs");
const ALBUMS = [
  SINGLE,
  release("MPREb_JEiz5NSVCAt", "Your Love is a River", "Dali"),
  release("MPREb_dCiTOvTVUbj", "Be Your Love", "SLAPKISS"),
];
/** The single's page, as the app reads it (Core's `ytAlbumSongs`). */
const SINGLE_PAGE = [
  { ...song("u7bqoqr2wM8", "Be Your Love", "Bishop Briggs"), album: "Be Your Love" },
];

/** What Online shows for [query] once YT Music answers, with the single's page when it was read. */
const shown = (
  songs: readonly YtSong[],
  albums: readonly YtArtistAlbum[],
  single?: readonly YtSong[],
  videos: readonly YtSong[] = VIDEOS,
  query = QUERY,
) => {
  const loading = stepYtSection<YtSong>(
    { status: "idle", pick: null },
    { type: "typed", query, enabled: true, libraryHasResults: false },
  );
  const found = stepYtSection(loading, {
    type: "found",
    query,
    songs,
    videos,
    artists: [],
    albums,
    ...(single === undefined ? {} : { single }),
  });
  return ytSectionView(found, YT_SEARCH_NO_LIBRARY);
};

test("with no song the query names, the single named after it is read", () => {
  const read = ytSearchSingleToRead(QUERY, { songs: OTHER_SONGS, videos: VIDEOS, albums: ALBUMS });
  assert.equal(read?.browseId, "MPREb_IENQCQgXmlf");
});

test("the single's track the query names is the top result, not the single", () => {
  const view = shown(OTHER_SONGS, ALBUMS, SINGLE_PAGE);
  assert.deepEqual(view?.top, { kind: "song", song: SINGLE_PAGE[0] });
  assert.equal(view?.songs[0]?.videoId, "u7bqoqr2wM8");
});

test("a compilation's copy doesn't count as the song: the single is read, its track goes above", () => {
  const songs = [OTHER_SONGS[0]!, COMPILATION_COPY, ...OTHER_SONGS.slice(1)];
  const read = ytSearchSingleToRead(QUERY, { songs, videos: VIDEOS, albums: ALBUMS });
  assert.equal(read?.browseId, "MPREb_IENQCQgXmlf");
  const view = shown(songs, ALBUMS, SINGLE_PAGE);
  assert.equal(view?.top?.kind === "song" && view.top.song.videoId, "u7bqoqr2wM8");
  assert.ok(view?.songs.some((s) => s.videoId === COMPILATION_COPY.videoId));
});

test("nothing is read when a song the query names already shows", () => {
  const own = song("own", "Be Your Love", "Bishop Briggs");
  assert.equal(
    ytSearchSingleToRead(QUERY, { songs: [...OTHER_SONGS, own], videos: VIDEOS, albums: ALBUMS }),
    null,
  );
  // Her "skyfall": Adele's official video stands in, so none of the "Skyfall" singles is read.
  const skyfallSongs = [
    song("097drRaidI4", "Skyfall", "Nada Semesta Official"),
    song("b-M6U-nszis", "007 Skyfall", "Rosy Valença"),
  ];
  const skyfallVideos = [song("H6ven_YN_nI", "Skyfall", "Adele", "MUSIC_VIDEO_TYPE_OMV")];
  const skyfallSingles = [release("MPREb_7L8LyAbUZXN", "Skyfall", "Jack District")];
  assert.equal(
    ytSearchSingleToRead("skyfall", {
      songs: skyfallSongs,
      videos: skyfallVideos,
      albums: skyfallSingles,
    }),
    null,
  );
});

// The owner's signed-in answers (#1986), from his app log: Songs hold two other artists'
// "Be Your Love", far down, and no Bishop Briggs.
const OWNER_SONGS = [
  song("xAUgsYhqSMc", "Be My Love", "Starla Edney"),
  song("57ELqxThvYg", "Waiting For Your Love", "Stevie B"),
  song("7wH0QbMqcKI", "Be Your Luve", "BUILD"),
  song("IOXEm5OObB0", "BE YOUR LOVE", "杜德偉"),
  song("bT6kGVVReYI", "Wanna Be Your Lover (Extended Mix)", "Young Deenay"),
  song("hF3phQ986Nc", "Be Your Love", "Airi Suzuki"),
];
const OWNER_VIDEOS = [
  song(
    "8UAET17Tn_w",
    "The Outfield - Your Love (Countdown, 1986)",
    "Countdown",
    "MUSIC_VIDEO_TYPE_UGC",
  ),
  song("EHrt-gFgvXo", "Bring Your Love", "Madonna", "MUSIC_VIDEO_TYPE_OMV"),
];
const OWNER_ALBUMS = [SINGLE, release("MPREb_8DlezuUgMEM", "Your Love Is", "정창룡")];

test("other artists' songs of that title don't stop the read when Songs' first isn't one", () => {
  const read = ytSearchSingleToRead(QUERY, {
    songs: OWNER_SONGS,
    videos: OWNER_VIDEOS,
    albums: OWNER_ALBUMS,
  });
  assert.equal(read?.browseId, "MPREb_IENQCQgXmlf");
  const view = shown(OWNER_SONGS, OWNER_ALBUMS, SINGLE_PAGE, OWNER_VIDEOS);
  assert.deepEqual(view?.top, { kind: "song", song: SINGLE_PAGE[0] });
});

test("nothing is read when Songs' first is a song the query names", () => {
  const [first, ...rest] = OWNER_SONGS;
  const songs = [OWNER_SONGS[3]!, first!, ...rest.filter((s) => s !== OWNER_SONGS[3])];
  assert.equal(
    ytSearchSingleToRead(QUERY, { songs, videos: OWNER_VIDEOS, albums: OWNER_ALBUMS }),
    null,
  );
});

test("the owner's skyfall reads none of the other artists' singles: Adele's video stands in", () => {
  const songs = [
    song("XPwK7MSOoZg", "Skyfall", "Adam Mendoza"),
    song("fnu38-RJITc", "Skyfall (Acoustic Slowed & Reverb)", "slowroom"),
    song("DisPOQb18fs", "007 Skyfall Meets Metal", "Erock"),
  ];
  const videos = [
    song("DeumyOzKqgI", "Skyfall (Official Lyric Video)", "Adele", "MUSIC_VIDEO_TYPE_OMV"),
    song(
      "AddkYA5maXI",
      "CBUM x SKYFALL ( 2026 WORKOUT MOTIVATION )",
      "RED ISOLATED",
      "MUSIC_VIDEO_TYPE_UGC",
    ),
  ];
  const albums = [
    release("MPREb_0kBsLH5baaA", "Skyfall", "VEENMOL"),
    release("MPREb_OImWsSu7pLS", "SKYFALL", "Zeroboros"),
  ];
  assert.equal(ytSearchSingleToRead("skyfall", { songs, videos, albums }), null);
  const view = shown(songs, albums, undefined, videos, "skyfall");
  assert.equal(view?.top?.kind === "song" && view.top.song.videoId, "DeumyOzKqgI");
});

test("only a single or EP named after the query is read, not an album or another title", () => {
  const read = (albums: readonly YtArtistAlbum[]) =>
    ytSearchSingleToRead(QUERY, { songs: OTHER_SONGS, videos: VIDEOS, albums })?.browseId ?? null;
  assert.equal(read([release("a", "Be Your Love", "Someone", "album")]), null);
  assert.equal(read([release("t", "Be Your Love", "Someone", null)]), null);
  assert.equal(read([release("r", "Your Love is a River", "Dali")]), null);
  assert.equal(read([release("e", "Be Your Love", "Someone", "ep")]), "e");
});

test("without the single's page, or with none of its tracks named, the answer is as YT Music gave it", () => {
  const unread = shown(OTHER_SONGS, ALBUMS);
  assert.equal(unread?.top?.kind, "album");
  const remix = [song("rmx", "Something Else", "Bishop Briggs")];
  assert.deepEqual(
    shown(OTHER_SONGS, ALBUMS, remix)?.songs.map((s) => s.videoId),
    OTHER_SONGS.map((s) => s.videoId),
  );
});

test("only a missing official recording calls for a Songs search by clean title and artist", () => {
  const videos = [song("clip", "Skyfall (Official Lyric Video)", "Adele", "MUSIC_VIDEO_TYPE_OMV")];
  assert.equal(ytSearchVideoAudioTrack("skyfall", [], videos)?.query, "skyfall Adele");
  assert.equal(
    ytSearchVideoAudioTrack("skyfall", [song("audio", "Skyfall", "Adele")], videos),
    null,
  );
  assert.equal(ytSearchVideoAudioTrack("skyfall", [], VIDEOS), null);
});

test("the album track replaces the music video at the top only when the recording matches", () => {
  const query = "dr. sabe tudo";
  const artist = "Ana Frango Elétrico";
  const videos = [
    song("clip", "Dr. Sabe Tudo (Official Music Video)", artist, "MUSIC_VIDEO_TYPE_OMV"),
  ];
  const lookup = ytSearchVideoAudioTrack(query, OTHER_SONGS, videos);
  assert.ok(lookup);
  assert.equal(lookup.query, "dr sabe tudo " + artist);
  const other = song("other", "Dr. Sabe Tudo", "Another artist");
  const audio = song("audio", "Dr. Sabe Tudo", artist);
  const view = shown(lookup.resolve([other, audio]), [], undefined, videos, query);
  assert.equal(view?.top?.kind === "song" && view.top.song.videoId, "audio");
  assert.equal(view?.songs[0]?.videoId, "audio");
  assert.ok(!view?.songs.some((item) => item.videoId === "clip"));
  const fallback = shown(lookup.resolve([other]), [], undefined, videos, query);
  assert.equal(fallback?.songs[0]?.videoId, "clip");
});

test("a partial query also recovers the recording of a displayed music video", () => {
  const videos = [song("clip", "Skyfall (Official Lyric Video)", "Adele", "MUSIC_VIDEO_TYPE_OMV")];
  const lookup = ytSearchVideoAudioTrack("skyf", [], videos);
  assert.ok(lookup);
  assert.equal(lookup.query, "skyfall Adele");
  const audio = song("audio", "Skyfall", "Adele");
  const view = shown(lookup.resolve([audio]), [], undefined, videos, "skyf");
  assert.deepEqual(
    view?.songs.map((item) => item.videoId),
    ["audio"],
  );
});
