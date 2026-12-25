import assert from "node:assert/strict";
import { test } from "node:test";
import {
  foundByLyrics,
  geniusLyricsSearchRequest,
  isLyricPhraseQuery,
  namedTopSource,
  playableGeniusHits,
  queryNamesSong,
  queryNearlyNamesTitle,
  topNamedSong,
  type GeniusHitFound,
} from "./index.ts";

const tryMyLuck = { title: "Try My Luck", artists: ["WayV"] };

test("a song's title plus its artist names the song, in either order", () => {
  assert.equal(queryNamesSong("try my luck wayV", tryMyLuck), true);
  assert.equal(queryNamesSong("wayV try my luck", tryMyLuck), true);
  assert.equal(queryNamesSong("  TRY my LUCK   WayV ", tryMyLuck), true);
});

test("the title or the artist alone doesn't name the song", () => {
  assert.equal(queryNamesSong("try my luck", tryMyLuck), false);
  assert.equal(queryNamesSong("wayv", tryMyLuck), false);
  assert.equal(queryNamesSong("", tryMyLuck), false);
});

test("the title has to be the song's whole title, kept together", () => {
  assert.equal(queryNamesSong("try my wayv", tryMyLuck), false);
  assert.equal(queryNamesSong("try wayv my luck", tryMyLuck), false);
  assert.equal(queryNamesSong("try my luck again wayv", tryMyLuck), false);
});

test("the artist's words are whole words of an artist", () => {
  assert.equal(queryNamesSong("try my luck way", tryMyLuck), false);
  assert.equal(queryNamesSong("try my luck nct", tryMyLuck), false);
  const kun = { title: "Kick Back", artists: ["Kenshi Yonezu"] };
  assert.equal(queryNamesSong("kick back yonezu", kun), true);
  assert.equal(queryNamesSong("kenshi yonezu kick back", kun), true);
  assert.equal(queryNamesSong("kick back kenshi yonezu", kun), true);
  assert.equal(queryNamesSong("kick back yon", kun), false);
});

test("any of the song's artists counts, and an artist split by punctuation may be written as one word", () => {
  const song = { title: "Highway to Hell", artists: ["AC/DC", "Someone Else"] };
  assert.equal(queryNamesSong("highway to hell acdc", song), true);
  assert.equal(queryNamesSong("highway to hell ac dc", song), true);
  assert.equal(queryNamesSong("highway to hell else", song), true);
  const library = { title: "Moonlight", artists: ["Ariana Grande feat. Someone"] };
  assert.equal(queryNamesSong("moonlight grande", library), true);
});

test("case, accents and punctuation are ignored, as Search ignores them", () => {
  const song = { title: "Don't Stop Me Now", artists: ["Beyoncé"] };
  assert.equal(queryNamesSong("dont stop me now beyonce", song), true);
  assert.equal(queryNamesSong("BEYONCÉ don't stop me now!", song), true);
});

test("a title's featuring or version note and a leading article may be left out", () => {
  assert.equal(
    queryNamesSong("try my luck wayv", { title: "Try My Luck (feat. Someone)", artists: ["WayV"] }),
    true,
  );
  assert.equal(
    queryNamesSong("try my luck wayv", { title: "Try My Luck - Remastered", artists: ["WayV"] }),
    true,
  );
  assert.equal(
    queryNamesSong("scientist coldplay", { title: "The Scientist", artists: ["Coldplay"] }),
    true,
  );
});

test("topNamedSong picks the first song the query names", () => {
  const songs = [
    { id: 1, title: "Luck", artist: "WayV" },
    { id: 2, title: "Try My Luck", artist: "Other" },
    { id: 3, title: "Try My Luck", artist: "WayV" },
    { id: 4, title: "Try My Luck", artist: "WayV" },
  ];
  const describe = (song: (typeof songs)[number]) => ({
    title: song.title,
    artists: [song.artist],
  });
  assert.equal(topNamedSong("try my luck wayv", songs, describe)?.id, 3);
  assert.equal(topNamedSong("under a pink moon", songs, describe), null);
});

test("three or more words are a lyric phrase unless the query names a song", () => {
  assert.equal(isLyricPhraseQuery("under a pink moon", false), true);
  assert.equal(isLyricPhraseQuery("pink moon", false), false);
  assert.equal(isLyricPhraseQuery("try my luck wayv", true), false);
});

test("Genius isn't asked for a query that names a song", () => {
  assert.notEqual(geniusLyricsSearchRequest("try my luck wayv", true), null);
  assert.equal(geniusLyricsSearchRequest("try my luck wayv", true, true), null);
  assert.equal(
    geniusLyricsSearchRequest("under a pink moon", true, false)?.query,
    "under a pink moon",
  );
});

test("three or more words one letter off a title nearly name the song (#2882)", () => {
  const heaven = { title: "Stranger Than Heaven", artists: ["Snoop Dogg"] };
  assert.equal(queryNearlyNamesTitle("strange than heaven", heaven), true);
  assert.equal(queryNearlyNamesTitle("strange than heaven snoop dogg", heaven), true);
  assert.equal(queryNearlyNamesTitle("strange than heavens gate", heaven), false);
  assert.equal(queryNearlyNamesTitle("strnge thn heaven", heaven), false);
  assert.equal(queryNearlyNamesTitle("bad blook", { title: "Bad Blood", artists: [] }), false);
});

test("an exact name wins over one a letter off", () => {
  const near = { title: "Love Me Not", artists: ["Ravyn Lenae"] };
  const exact = { title: "Love Me Now", artists: ["John Legend"] };
  const top = (songs: (typeof near)[], best: string | null = null) =>
    topNamedSong(
      "love me now",
      songs,
      (song) => song,
      () => best,
    );
  assert.equal(top([near, exact]), exact);
  assert.equal(top([near]), near);
  assert.equal(top([near], "Love Me Now"), null);
  assert.equal(namedTopSource("love me now", near, exact), "online");
  assert.equal(namedTopSource("love me now", near, null), "library");
});

test("Genius's songs titled as typed weren't found by their lyrics", () => {
  const hit = (id: number, title: string, artist: string) => ({
    id,
    title,
    artist,
    credit: artist,
    url: "https://genius.com/1",
    artworkUrl: null,
  });
  const hits = [
    hit(1, "STRANGER THAN HEAVEN", "Lorien"),
    hit(2, "Strange Than Heaven", "Someone"),
    hit(3, "Another Song", "Someone"),
  ];
  assert.deepEqual(
    foundByLyrics("strange than heaven", hits).map(({ id }) => id),
    [3],
  );
});

test("only Genius's songs that play show, joining at the end as they're found", () => {
  const hits = Array.from({ length: 8 }, (_, index) => ({
    id: index + 1,
    title: "Song",
    artist: "Artist",
    credit: "Artist",
    url: "https://genius.com/1",
    artworkUrl: null,
  }));
  const split = (
    found: Readonly<Record<number, GeniusHitFound>>,
    options: { all?: boolean; library?: number; mayAsk?: boolean } = {},
  ) => {
    const answer = playableGeniusHits(hits, {
      found: ({ id }) => found[id],
      all: options.all ?? false,
      inLibrary: ({ id }) => id === options.library,
      mayAsk: options.mayAsk ?? true,
    });
    const ids = (list: readonly { readonly id: number }[]) => list.map(({ id }) => id);
    return { ...answer, hits: ids(answer.hits), wanted: ids(answer.wanted) };
  };
  const nothing = { hits: [], wanted: [], more: false, failed: false };
  assert.deepEqual(split({}), { ...nothing, wanted: [1, 2, 3, 4, 5], more: true });
  // The third plays, but waits for the second so it isn't pushed down later.
  const waiting = split({ 1: "playable", 3: "playable" });
  assert.deepEqual([waiting.hits, waiting.wanted], [[1], [2, 4, 5]]);
  // Missing songs give their places to the next, so later ones never become unreachable.
  const gone = { 1: "missing", 2: "missing", 3: "missing", 4: "missing", 5: "missing" } as const;
  assert.deepEqual(split(gone), { ...nothing, wanted: [6, 7, 8] });
  assert.deepEqual(split({ 1: "playable" }, { all: true }).wanted, [2, 3, 4, 5, 6, 7, 8]);
  // Failures keep theirs: a dead connection isn't asked for the whole list.
  const down = { 1: "failed", 2: "failed", 3: "failed", 4: "failed", 5: "failed" } as const;
  assert.deepEqual(split(down), { ...nothing, more: true, failed: true });
  assert.deepEqual(split({}, { library: 7, mayAsk: false }), { ...nothing, hits: [7] });
});
