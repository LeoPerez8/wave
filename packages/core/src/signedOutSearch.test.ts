import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";

import {
  YT_SEARCH_NO_LIBRARY,
  YT_SECTION_HIDDEN,
  stepYtSection,
  ytSearchSingleToRead,
  ytSectionView,
  type YtArtistAlbum,
  type YtArtistCandidate,
  type YtSearchLibrary,
  type YtSong,
} from "./index.ts";

interface Answer {
  readonly songs: readonly YtSong[];
  readonly videos: readonly YtSong[];
  readonly artists: readonly YtArtistCandidate[];
  readonly albums: readonly YtArtistAlbum[];
  readonly single?: readonly YtSong[];
}

// YouTube Music's signed-out answers to the queries #2005 was checked against
// (fixtures/signed-out-searches.md).
const ANSWERS: Record<string, Answer> = JSON.parse(
  readFileSync(new URL("./fixtures/signed-out-searches.json", import.meta.url), "utf8"),
);

/** What Search shows for [query] from its saved answer, with [library] holding what it holds. */
const view = (query: string, library: YtSearchLibrary<YtSong> = YT_SEARCH_NO_LIBRARY) => {
  const answer = ANSWERS[query];
  assert.ok(answer !== undefined, query);
  const single =
    ytSearchSingleToRead(query, answer) === null ? undefined : (answer.single ?? undefined);
  const loading = stepYtSection(YT_SECTION_HIDDEN, {
    type: "typed",
    query,
    enabled: true,
    always: true,
    libraryHasResults: false,
  });
  const found = stepYtSection(loading, {
    type: "found",
    query,
    songs: answer.songs,
    videos: answer.videos,
    artists: answer.artists,
    albums: answer.albums,
    single,
    playlists: [],
  });
  const shown = ytSectionView(found, library);
  assert.ok(shown !== null);
  return shown;
};

/** The top result's song, as "title · first artist". */
const topSong = (query: string): string => {
  const { top } = view(query);
  assert.equal(top?.kind, "song", query);
  return top.kind === "song" ? `${top.song.title} · ${top.song.artists[0]}` : "";
};

describe("Search's top result from YouTube Music's signed-out answers (#2005)", () => {
  test("a query naming the song by its title, with or without its artist", () => {
    assert.equal(topSong("confident demi"), "Confident · Demi Lovato");
    assert.equal(topSong("manchild"), "Manchild · Sabrina Carpenter");
    assert.equal(topSong("manchild sabrina"), "Manchild · Sabrina Carpenter");
    assert.equal(topSong("be your love"), "Be Your Love · Bishop Briggs");
    assert.equal(topSong("rolling in the deep"), "Rolling in the Deep · Adele");
  });

  test("a typo YouTube reads as the song", () => {
    assert.equal(topSong("mainchild"), "Manchild · Sabrina Carpenter");
    assert.equal(topSong("mainchild sabrina"), "Manchild · Sabrina Carpenter");
  });

  test("a song played more than an official video of its title is watched keeps the top", () => {
    // Steffany Gretzinger's video (14M views) comes first among Videos in this answer; Justin
    // Bieber's track has 1B plays.
    assert.equal(topSong("confident"), "Confident (feat. Chance The Rapper) · Justin Bieber");
  });

  test("an official video still stands in for a recording Songs lack", () => {
    // Adele's lyric video (847M views) against Edgar Hopp's "Skyfall" (804K plays).
    const { top } = view("skyfall");
    assert.equal(top?.kind === "song" ? top.song.videoType : null, "MUSIC_VIDEO_TYPE_OMV");
    assert.equal(top?.kind === "song" ? top.song.artists[0] : null, "Adele");
  });
});

describe("YouTube's best match is a song the Library has (#2006)", () => {
  const manchildInLibrary: YtSearchLibrary<YtSong> = {
    ...YT_SEARCH_NO_LIBRARY,
    hasSong: (song) => song.title === "Manchild" && song.artists.includes("Sabrina Carpenter"),
  };

  test("a typo the Library's search can't read puts the Library's copy on top", () => {
    for (const query of ["mainchild", "mainchild sabrina", "manchild"]) {
      const shown = view(query, manchildInLibrary);
      assert.equal(shown.namedInLibrary?.title, "Manchild", query);
      assert.equal(shown.top, null, query);
    }
  });

  test("the tester's signed-in answer to the typo no longer tops another artist's song", () => {
    // Her app log's "mainchild" Songs answer (1.41.0-ti): Sabrina Carpenter's track first.
    const yt = (videoId: string, title: string, artist: string): YtSong => ({
      videoId,
      title,
      artists: [artist],
      album: null,
      durationMs: null,
      artworkUrl: null,
      explicit: false,
    });
    const songs = [
      yt("DntZ3-yCaFs", "Manchild", "Sabrina Carpenter"),
      yt("YgH8k6f-5lY", "Soul Possessed", "Old Man's Child"),
      yt("Yagqor9SR90", "Towards Eternity", "Old Man's Child"),
      yt("iiLG_-D1zE8", "Fall of Man", "Old Man's Child"),
    ];
    const loading = stepYtSection(YT_SECTION_HIDDEN, {
      type: "typed",
      query: "mainchild",
      enabled: true,
      always: true,
      libraryHasResults: false,
    });
    const found = stepYtSection(loading, {
      type: "found",
      query: "mainchild",
      songs,
      artists: [],
      albums: [],
    });
    const shown = ytSectionView(found, manchildInLibrary);
    assert.equal(shown?.namedInLibrary?.videoId, "DntZ3-yCaFs");
    assert.equal(shown?.top, null);
  });
});
