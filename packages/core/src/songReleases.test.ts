import assert from "node:assert/strict";
import { test } from "node:test";

import {
  albumListing,
  foundRelease,
  missingTags,
  songReleasePlace,
  songReleasesToRead,
  type AlbumListing,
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
  {
    own = null,
    listing = "with",
    alone = true,
    known = null,
  }: {
    own?: SongRelease | null;
    listing?: AlbumListing;
    alone?: boolean;
    known?: number | null;
  } = {},
) => songReleasePlace({ ...song, ...over }, { own, releases, listing, alone, known });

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
  const deluxe = release({ album: "Cais do Porto (Deluxe)", durationMs: 202_000 });
  assert.deepEqual(place({ album: "Cais do Porto: O Disco" }, [deluxe]), kept(3, null));
  assert.deepEqual(
    place({ album: "Cais do Porto" }, [release({ durationMs: 208_000 })]),
    kept(3, 2004),
  );
  // Another cut of the song there, or another version, isn't the file's.
  assert.equal(place({ album: "Cais do Porto" }, [release({ durationMs: 215_000 })]), null);
  const remix = release({ title: "Maré Alta (Remix)", durationMs: 205_000 });
  assert.equal(place({ album: "Cais do Porto" }, [remix]), null);
});

test("the album's own edition numbers the song before another, and a live album only its own recordings", () => {
  const own = { album: "Cais do Porto" };
  const near = release({ durationMs: 200_300 });
  const deluxe = release({ album: "Cais do Porto (Deluxe)", trackNumber: 14 });
  const live = release({ album: "Cais do Porto Ao Vivo", trackNumber: 11, year: 2010 });
  assert.deepEqual(place(own, [deluxe, live, near]), kept(3, 2004));
  assert.deepEqual(place(own, [deluxe]), kept(14, null));
  // Out live only, at the same length: that recording, whose tag doesn't say live.
  assert.deepEqual(place(own, [live]), kept(11, null));
  assert.equal(place(own, [{ ...live, durationMs: 203_000 }]), null);
  const studio = release({ album: "Outro", durationMs: 240_000 });
  assert.deepEqual(place(own, [live, studio], { listing: "missing" }), kept(11, null));
  // A studio cut almost as close: either may be the file's, so it stays put.
  assert.equal(place(own, [live, release({ durationMs: 205_000 })]), null);
  const close = { ...studio, durationMs: 202_900 };
  assert.equal(place(own, [live, close], { listing: "missing" }), null);
  assert.deepEqual(
    place(
      own,
      [
        { ...live, durationMs: 201_000 },
        { ...studio, durationMs: 200_000 },
      ],
      {
        listing: "missing",
      },
    ),
    moved({ album: "Outro" }),
  );
});

test("on its own album, numbers spelled another way are the same title when the length agrees", () => {
  const spelled = release({ title: "1, 2 Ondas (feat. Lua)", durationMs: 200_400 });
  const own = { title: "Um, Dois Ondas", album: "Cais do Porto" };
  assert.deepEqual(place(own, [spelled]), kept(3, 2004));
  assert.equal(place(own, [{ ...spelled, durationMs: 203_000 }]), null);
  assert.equal(place({ ...own, album: "Outro" }, [spelled], { listing: "without" }), null);
  assert.equal(place({ ...own, title: "Dois, Dois Ondas" }, [spelled]), null);
  assert.equal(place({ ...own, title: "Um, Dois Ventos" }, [spelled]), null);
  const stray = release({ title: "Ventania *o*" });
  assert.deepEqual(place({ ...own, title: "Ventania" }, [stray]), kept(3, 2004));
  for (const [title, listed] of [
    ["Plano A", "Plano B"],
    ["Um Plano A", "Um Plano B"],
    ["愛", "夢"],
  ] as const)
    assert.equal(place({ ...own, title }, [release({ title: listed })]), null, title);
});

test("another part, or someone else's edit, is another song", () => {
  const without = { listing: "without" } as const;
  const pairs = [
    ["Maré (Part 1)", "Maré (Part 2)"],
    ["Maré (Part A)", "Maré (Part B)"],
    ["Maré (Parte Seis)", "Maré (Part Seven)"],
    ["Maré", "Maré (Interlude)"],
    ["Maré (Kaito Edit)", "Maré (Zed Edit)"],
    ["Maré - Kaito Remix", "Maré (Zed Remix)"],
  ] as const;
  for (const [title, listed] of pairs)
    assert.equal(place({ title }, [release({ title: listed })], without), null, listed);
  const second = release({ title: "Maré (Part 2)" });
  assert.deepEqual(place({ title: "Maré (Pt. II)" }, [second], without), moved());
  // "Part." credits a guest.
  const guest = release({ title: "Maré (feat. Lua)" });
  for (const title of [
    "Maré (Part. Lua)",
    "Maré (Part. Aécio)",
    "Maré (Part. J Lua)",
    "Maré (Part. J. Lua)",
  ])
    assert.deepEqual(place({ title }, [guest], without), moved(), title);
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
  const missing = { listing: "missing" } as const;
  assert.deepEqual(place(loose, [], missing), kept(1, null));
  assert.deepEqual(place(loose, [release({ year: 2010 }), release()], missing), kept(1, 2004));
  // Another version's release says neither.
  const remix = release({
    title: "Maré Alta (Kaito Remix)",
    album: "Maré Alta (Remixes)",
    trackNumber: 4,
  });
  assert.deepEqual(place(loose, [remix, release()], missing), kept(1, 2004));
  // A number the song has must be the release's that dates it.
  const listed = release({ album: "Maré Alta", trackNumber: 6, year: 2009 });
  assert.equal(place(loose, [release()], { ...missing, known: 6 }), null);
  assert.deepEqual(place(loose, [release(), listed], { ...missing, known: 6 }), kept(6, 2009));
  // A reissue's year isn't the song's.
  const reissue = release({ album: "Cais do Porto (Remastered)", year: 2015 });
  const hits = release({ album: "Sucessos", year: 2012 });
  assert.deepEqual(place(loose, [reissue, hits], missing), kept(1, null));
});

test("an album's title track isn't a single", () => {
  const titled = { album: "Maré Alta" };
  const track = release({ album: "Maré Alta", trackNumber: 5 });
  assert.deepEqual(place(titled, [track, release({ year: 2003 })]), kept(5, 2004));
  // Another edition numbers it and doesn't date it.
  const deluxe = { ...track, album: "Maré Alta (Deluxe)", year: 2014 };
  assert.deepEqual(place(titled, [deluxe]), kept(5, null));
  // Other songs on the album, or no answer about it: it may be anywhere on it.
  assert.equal(place(titled, [release()], { alone: false }), null);
  assert.equal(place(titled, [release()], { listing: null }), null);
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
  assert.deepEqual(place({}, [later, hits, first], { listing: "without" }), moved());
  assert.equal(place({}, [release({ durationMs: 210_000 })], { listing: "without" }), null);
  assert.equal(place({}, [release({ artist: "Outro" })], { listing: "without" }), null);
  assert.equal(place({}, [release({ year: null })], { listing: "without" }), null);
});

test("an album tag that only repeats the artist, or a video's title, is no album", () => {
  const longer = release({ durationMs: 230_000 });
  const missing = { listing: "missing" } as const;
  assert.deepEqual(place({ album: "Trio Cais" }, [longer], missing), moved());
  assert.deepEqual(place({ album: 'Trio Cais "Maré Alta" M/V' }, [longer], missing), moved());
  assert.equal(place({ album: "Trio Cais no Porto" }, [longer], missing), null);
  // The artist's album of that name has it, or couldn't be looked up.
  assert.equal(place({ album: "Trio Cais" }, [longer]), null);
  assert.equal(place({ album: "Trio Cais" }, [longer], { listing: null }), null);
  assert.equal(place({ album: "Trio Cais" }, [longer], { listing: "without" }), null);
  const hits = { ...longer, albumArtist: "Vários" };
  assert.equal(place({ album: "Trio Cais" }, [hits], missing), null);
  // Loose files of the artist share it; another album with more songs may just not be found.
  const shared = { ...missing, alone: false };
  assert.deepEqual(place({ album: "Trio Cais" }, [longer], shared), moved());
  assert.equal(place({ album: "Verão" }, [release()], shared), null);
});

test("a live recording whose file doesn't say so needs no studio one beside it", () => {
  const live = release({ title: "Maré Alta (Ao Vivo)", durationMs: 201_000 });
  const own = { album: "Trio Cais" };
  const missing = { listing: "missing" } as const;
  assert.deepEqual(place(own, [live], missing), moved());
  assert.equal(place(own, [{ ...live, durationMs: 204_000 }], missing), null);
  const studio = release({ durationMs: 260_000, album: "Estúdio" });
  assert.equal(place(own, [live, studio], missing)?.album, "Estúdio");
});

test("an album page that lists the song twice still has it", () => {
  const page = (album: string, ...titles: string[]) => [
    { title: album, tracks: titles.map((title) => ({ videoId: title, title, trackNumber: 1 })) },
  ];
  const pages = (...titles: string[]) => page("Verão Total 2019", ...titles);
  assert.equal(albumListing(song, []), "missing");
  assert.equal(albumListing(song, pages("Outra", "Maré Alta (Interlude)")), "without");
  assert.equal(albumListing(song, pages("Maré Alta", "Maré Alta (Ao Vivo)")), "with");
  assert.equal(albumListing({ ...song, title: "Um, Dois Ondas" }, pages("1, 2 Ondas")), "with");
  // A live album of that name isn't a studio song's.
  const live = page("Verão Total 2019 (Ao Vivo)", "Maré Alta (Ao Vivo)");
  assert.equal(albumListing(song, live), "missing");
  assert.equal(albumListing({ ...song, title: "Maré Alta (Ao Vivo)" }, live), "with");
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
