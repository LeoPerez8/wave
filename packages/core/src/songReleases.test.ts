import assert from "node:assert/strict";
import { test } from "node:test";

import {
  foundRelease,
  missingTags,
  songReleasePlace,
  songReleasesToRead,
  type SongLookup,
  type SongRelease,
} from "./index.ts";

const song: SongLookup = {
  title: "Maré Alta",
  artist: "Trio Cais",
  album: "Verão Total 2019",
  durationMs: 200_000,
};

const release = (over: Partial<SongRelease> = {}): SongRelease => ({
  title: "Maré Alta",
  artist: "Trio Cais",
  durationMs: 200_000,
  album: "Cais do Porto",
  albumArtist: "Trio Cais",
  year: 2004,
  trackNumber: 3,
  discNumber: null,
  ...over,
});

const place = (
  over: Partial<SongLookup>,
  releases: readonly SongRelease[],
  { own = null, misplaced = false }: { own?: SongRelease | null; misplaced?: boolean } = {},
) => songReleasePlace({ ...song, ...over }, { own, releases, misplaced });

const kept = (trackNumber: number | null, year: number | null) => ({
  trackNumber,
  discNumber: null,
  year,
});

const moved = (over: Partial<SongRelease> = {}) => {
  const { album, albumArtist, trackNumber, discNumber, year } = release(over);
  return { album, albumArtist, trackNumber, discNumber, year };
};

test("an album named another way gives the number, and the year only of the same edition", () => {
  const live = release({ album: "Cais do Porto (Ao Vivo)", durationMs: 206_000 });
  assert.deepEqual(place({ album: "Cais do Porto: O Disco" }, [live]), kept(3, null));
  assert.deepEqual(place({ album: "Cais do Porto" }, [release()]), kept(3, 2004));
  // Another cut of the song there, or another version, isn't the file's.
  assert.equal(place({ album: "Cais do Porto" }, [release({ durationMs: 215_000 })]), null);
  const remix = release({ title: "Maré Alta (Remix)", durationMs: 205_000 });
  assert.equal(place({ album: "Cais do Porto" }, [remix]), null);
});

test("on its own album, a title spelled another way is the song when the length says so", () => {
  const spelled = release({ title: "Maré Alta 1, 2", durationMs: 200_400 });
  const own = { title: "Maré Alta Um, Dois", album: "Cais do Porto" };
  assert.deepEqual(place(own, [spelled]), kept(3, 2004));
  assert.equal(place(own, [{ ...spelled, durationMs: 203_000 }]), null);
  assert.equal(place({ ...own, album: "Outro" }, [spelled], { misplaced: true }), null);
});

test("titles in two scripts, glued words and an artist's name in brackets still match", () => {
  const titles: [string, string][] = [
    ["Night Tide", "밤바다 Night Tide"],
    ["Tide2", "Tide 2 (feat. Lua) [Extended]"],
    ["Night Tide", "Night Tide (Ooh) (Live at Arena(SP), 2012)"],
  ];
  for (const [title, listed] of titles) {
    const found = place({ title, album: "Cais do Porto", artist: "Trio Cais(트리오)" }, [
      release({ title: listed }),
    ]);
    assert.equal(found?.trackNumber, 3, listed);
  }
});

test("a loose file named as its song is a single's, dated from the song's first release", () => {
  const loose = { album: "Maré Alta", durationMs: 330_000 };
  assert.deepEqual(place(loose, []), kept(1, null));
  assert.deepEqual(place(loose, [release({ year: 2010 }), release()]), kept(1, 2004));
  // A release of that name says which track it is, whatever the length.
  assert.deepEqual(
    place(loose, [release({ album: "Maré Alta EP", trackNumber: 2 })]),
    kept(2, 2004),
  );
  // A reissue's year isn't the song's.
  const reissue = release({ album: "Cais do Porto (Remastered)", year: 2015 });
  assert.deepEqual(
    place(loose, [reissue, release({ album: "Sucessos", year: 2012 })]),
    kept(1, null),
  );
});

test("the file's own video says its album, and the song moves there whole", () => {
  assert.deepEqual(place({}, [], { own: release() }), moved());
  assert.equal(place({}, [], { own: release({ trackNumber: null }) }), null);
});

test("a song its album doesn't have moves to a release with the same recording", () => {
  const first = release();
  const hits = release({ album: "Festa", albumArtist: "Vários", year: 2001 });
  const later = release({ album: "Sucessos", year: 2012 });
  assert.equal(place({}, [first]), null, "its album may have it");
  assert.deepEqual(place({}, [later, hits, first], { misplaced: true }), moved());
  assert.equal(place({}, [release({ durationMs: 210_000 })], { misplaced: true }), null);
  assert.equal(place({}, [release({ artist: "Outro" })], { misplaced: true }), null);
  assert.equal(place({}, [release({ year: null })], { misplaced: true }), null);
});

test("an album tag that only repeats the artist, or a video's title, is no album", () => {
  const longer = release({ durationMs: 230_000 });
  assert.deepEqual(place({ album: "Trio Cais" }, [longer]), moved());
  assert.deepEqual(place({ album: 'Trio Cais "Maré Alta" M/V' }, [longer]), moved());
  assert.equal(place({ album: "Trio Cais no Porto" }, [longer]), null);
});

test("a live recording whose file doesn't say so needs no studio one beside it", () => {
  const live = release({ title: "Maré Alta (Ao Vivo)", durationMs: 201_000 });
  const own = { album: "Trio Cais" };
  assert.deepEqual(place(own, [live]), moved());
  assert.equal(place(own, [{ ...live, durationMs: 204_000 }]), null);
  const studio = release({ durationMs: 260_000, album: "Estúdio" });
  assert.equal(place(own, [live, studio])?.album, "Estúdio");
});

const result = (over: object = {}) => ({
  videoId: "v1",
  title: "Maré Alta",
  artists: ["Trio Cais"],
  album: "Cais do Porto",
  albumId: "a1",
  durationMs: 200_000,
  artworkUrl: null,
  explicit: false,
  ...over,
});

test("a search's releases to read are the song's, one per album, its own album's first", () => {
  const ids = (results: ReturnType<typeof result>[]) =>
    songReleasesToRead(song, results).map(({ albumId }) => albumId);
  const own = result({ album: "Verão Total 2019", albumId: "own" });
  assert.deepEqual(
    ids([result(), result({ videoId: "v2" }), result({ title: "Outra", albumId: "a2" }), own]),
    ["own", "a1"],
  );
  assert.deepEqual(ids([result({ artists: ["Outro"] }), result({ albumId: null })]), []);
  assert.equal(ids(["a", "b", "c", "d", "e"].map((albumId) => result({ albumId }))).length, 4);
});

test("a result takes its number from its album's page", () => {
  const page = {
    title: "Cais do Porto",
    artists: ["Trio Cais", "Lua"],
    year: 2004,
    artworkUrl: null,
    tracks: [
      { videoId: "x", title: "Maré Alta (Inst.)", trackNumber: 7 },
      { videoId: "y", title: "Maré Alta", trackNumber: 3, discNumber: 2 },
    ],
  };
  const found = foundRelease(result(), page);
  assert.deepEqual([found.trackNumber, found.discNumber], [3, 2]);
  assert.equal(found.albumArtist, "Trio Cais & Lua");
  assert.equal(foundRelease(result({ videoId: "x" }), page).trackNumber, 7);
  const twice = [page.tracks[1]!, { ...page.tracks[1]!, videoId: "z", trackNumber: 9 }];
  assert.equal(foundRelease(result(), { ...page, tracks: twice }).trackNumber, null);
});

test("a song that moves takes its new album's place whole; one that stays keeps its values", () => {
  const has = {
    hasLyrics: true,
    genre: "Pop",
    trackNumber: 9,
    year: null,
    explicit: "clean",
  } as const;
  const found = {
    lyrics: null,
    genre: null,
    explicit: "unknown",
    trackNumber: 3,
    discNumber: null,
    year: 2004,
  } as const;
  const stays = missingTags(found, has);
  assert.deepEqual([stays.trackNumber, stays.year, stays.album], [null, 2004, undefined]);
  const moves = missingTags({ ...found, album: "Cais", albumArtist: "Trio Cais" }, has);
  assert.deepEqual(
    [moves.trackNumber, moves.year, moves.album, moves.albumArtist],
    [3, 2004, "Cais", "Trio Cais"],
  );
});
