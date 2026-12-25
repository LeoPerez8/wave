import assert from "node:assert/strict";
import { test } from "node:test";
import {
  splitCredit,
  type GenreDecision,
  type PreciseGenre,
} from "../../packages/core/src/index.ts";
import {
  branchGenres,
  fitOf,
  genreJudge,
  genreTotals,
  isSpecific,
  splitByArtist,
  supportedSongs,
  todaysGenres,
  type GivenGenre,
  type Reference,
} from "./genre-accuracy.ts";
import type { SampleSong } from "./genre-replay.ts";

const song = (over: Partial<SampleSong> = {}): SampleSong => ({
  library: 0,
  videoId: null,
  title: "Harbor Lights",
  credit: "Paper Lanterns",
  album: null,
  durationMs: 200_000,
  year: 2015,
  genre: null,
  artistId: "5",
  ...over,
});

const reference = (over: Partial<Reference[string]> = {}): Reference => ({
  5: { name: "Paper Lanterns", genres: [], songs: [], ...over },
});

/** A Last.fm index block with [genres] on the band's songs, in order. */
const index = (...genres: readonly string[]): string[] => [
  genres.map((genre, at) => `paper lanterns\tsong ${at}\t${genre}`).join("\n"),
];

/** [genre] as the source of [origin] gave it: by default, the song's own tag. */
const given = (genre: string, origin = "listener"): GivenGenre[] => [{ genre, origins: [origin] }];

const judging = (...input: Parameters<typeof genreJudge>) => genreJudge(...input).judge;

const stating = (...genres: readonly string[]) => [{ titles: ["Harbor Lights"], genres }];

test("a wide genre isn't specific, whatever the store calls it", () => {
  for (const wide of ["Pop", "Rap/Hip Hop", "Alternative Rock", "R&B", "MÚSICA LATINA"])
    assert.equal(isSpecific(wide), false, wide);
  for (const style of ["Nu Metal", "Grunge", "MPB", "Melodic Death Metal", "Samba/Pagode"])
    assert.equal(isSpecific(style), true, style);
});

test("a genre is exact, related by family or kind, or contradicts the stated ones", () => {
  assert.equal(fitOf("Folk", ["folk music"]), "exact");
  assert.equal(fitOf("R&B", ["contemporary R&B", "rhythm and blues"]), "exact");
  assert.equal(fitOf("Grunge", ["alternative rock"]), "related");
  assert.equal(fitOf("Melodic Death Metal", ["dance-pop", "tropical house"]), "contradicts");
});

test("Wikidata's artist genres, or two other songs and a fifth of them on Last.fm, support a genre", () => {
  const none = judging(reference(), []);
  assert.equal(none(song(), given("Nu Metal")).backing, null);
  const artist = judging(reference({ genres: ["nu metal"] }), []);
  assert.equal(artist(song(), given("Nu Metal")).backing, "independent");

  const two = judging(reference(), index("Nu Metal", "Nu Metal", "Pop"));
  assert.equal(two(song(), given("Nu Metal")).backing, "independent");
  // The song's own row never counts.
  assert.equal(two(song({ title: "Song 1" }), given("Nu Metal")).backing, null);
  const rare = judging(reference(), index("Nu Metal", "Nu Metal", ...Array(9).fill("Pop")));
  assert.equal(rare(song(), given("Nu Metal")).backing, null);
});

test("a broad genre is never counted as a supported specific one", () => {
  const judge = judging(reference({ genres: ["rock"] }), index("Rock", "Rock"));
  const { any, specific, backing } = judge(song(), given("Rock"));
  assert.deepEqual([any, specific, backing], [true, false, null]);
});

test("a style taken from Wikidata's artist needs another source", () => {
  const alone = judging(reference({ genres: ["nu metal"] }), []);
  assert.equal(alone(song(), given("Nu Metal", "wikidata-artist")).backing, null);
  // The song's own tag is one when it is of the same family.
  assert.equal(
    alone(song({ genre: "Metal" }), given("Nu Metal", "wikidata-artist")).backing,
    "independent",
  );
  assert.equal(
    alone(song({ genre: "Sertanejo" }), given("Nu Metal", "wikidata-artist")).backing,
    null,
  );
  const rows = judging(reference({ genres: ["nu metal"] }), index("Nu Metal", "Nu Metal"));
  assert.equal(rows(song(), given("Nu Metal", "wikidata-artist")).backing, "independent");
});

test("the genre Wikidata states on the song can't be its own second source", () => {
  const stated = reference({ songs: stating("nu metal") });
  const gave = given("Nu Metal", "wikidata-song");
  assert.equal(judging(stated, [])(song(), gave).backing, "ownStatement");
  // It is one for a genre another source gave.
  assert.equal(judging(stated, [])(song(), given("Nu Metal", "apple")).backing, "independent");
  // The artist's genres are Wikidata's too, and the other way round.
  const artist = reference({ genres: ["nu metal"], songs: stating("nu metal") });
  assert.equal(judging(artist, [])(song(), gave).backing, "wikidataAlone");
  const style = given("Nu Metal", "wikidata-artist");
  assert.equal(judging(artist, [])(song(), style).backing, "wikidataAlone");
  // The artist's songs on Last.fm, or a tag of its family, are another source.
  const rows = index("Nu Metal", "Nu Metal");
  assert.equal(judging(stated, rows)(song(), gave).backing, "independent");
  assert.equal(judging(stated, [])(song({ genre: "Metal" }), gave).backing, "independent");
});

test("a Last.fm label backed only by the artist's other Last.fm labels has no second source", () => {
  const rows = index("Nu Metal", "Nu Metal");
  const gave = given("Nu Metal", "last.fm");
  assert.equal(judging(reference(), rows)(song(), gave).backing, "lastFmAlone");
  const artist = reference({ genres: ["nu metal"] });
  assert.equal(judging(artist, rows)(song(), gave).backing, "independent");
  // So has the artist's style read from those labels.
  const style = given("Nu Metal", "last.fm-artist");
  assert.equal(judging(reference(), rows)(song(), style).backing, "lastFmAlone");
  assert.equal(judging(artist, rows)(song(), style).backing, "independent");
  const stated = reference({ songs: stating("nu metal") });
  assert.equal(judging(stated, rows)(song(), gave).backing, "independent");
});

test("a genre two sources decided is backed only by a third", () => {
  const both = [{ genre: "Nu Metal", origins: ["last.fm", "wikidata-song"] }];
  const artist = reference({ genres: ["nu metal"], songs: stating("nu metal") });
  assert.equal(judging(artist, index("Nu Metal", "Nu Metal"))(song(), both).backing, "lastFmAlone");
});

test("a song's best backed genre counts", () => {
  const judge = judging(reference({ genres: ["grunge"], songs: stating("nu metal") }), []);
  const genres = [...given("Nu Metal", "wikidata-song"), ...given("Grunge", "apple")];
  assert.equal(judge(song(), genres).backing, "independent");
});

test("the fit with the song's own statement hidden is counted beside the plain one", () => {
  const { judge, isCompared } = genreJudge(reference({ songs: stating("folk music") }), []);
  assert.equal(isCompared(song()), true);
  assert.equal(isCompared(song({ title: "North Pier" })), false);
  const judged = (id: string, hidden?: GivenGenre[]) => ({
    song: song({ videoId: id }),
    judgement: judge(song(), given("Folk", "wikidata-song")),
    hidden: hidden && judge(song(), hidden),
  });
  const totals = genreTotals([
    judged("aaaaaaaaaaa"),
    judged("bbbbbbbbbbb", given("Melodic Death Metal", "last.fm")),
    judged("ccccccccccc", given("Rock", "apple")),
    judged("ddddddddddd", []),
  ]);
  assert.deepEqual(totals.fit, { exact: 4, related: 0, contradicts: 0 });
  assert.deepEqual(totals.hiddenFit, { exact: 1, related: 0, contradicts: 2 });
  assert.deepEqual(totals.specificFit, { exact: 4, related: 0, contradicts: 0 });
  assert.deepEqual(totals.hiddenSpecificFit, { exact: 1, related: 0, contradicts: 1 });
});

test("the stated genre is read by title across scripts, and not for another version", () => {
  const judge = judging(
    reference({ songs: [{ titles: ["야생화 (song)", "Wild Flower"], genres: ["folk music"] }] }),
    [],
  );
  assert.equal(judge(song({ title: "Wild Flower (야생화)" }), given("Folk")).fit, "exact");
  assert.equal(judge(song({ title: "Wild Flower (feat. Mira)" }), given("Folk")).fit, "exact");
  assert.equal(judge(song({ title: "Wild Flower (Live)" }), given("Folk")).fit, null);
  assert.equal(judge(song({ title: "Wild Horses" }), given("Folk")).fit, null);
  assert.equal(judge(song({ title: "Wild Flower", artistId: null }), given("Folk")).fit, null);
});

test("a wrong style beside a right broad genre contradicts", () => {
  const judge = judging(
    reference({ songs: [{ titles: ["Harbor Lights"], genres: ["dance-pop"] }] }),
    [],
  );
  const { fit } = judge(song(), [...given("Pop"), ...given("Melodic Death Metal")]);
  assert.equal(fit, "contradicts");
});

const decision = (over: Partial<GenreDecision>): GenreDecision => ({
  outcome: "confirmed",
  genres: ["Rock"],
  evidence: [],
  reason: "fileTag",
  local: false,
  ...over,
});

test("the branch's genres are the song's own and the one beside them, and a kept tag as it was", () => {
  const replayed = (of: SampleSong, it: GenreDecision, beside: PreciseGenre | null = null) =>
    branchGenres(of, { decision: it, beside, incomplete: false }).map(({ genre }) => genre);
  const rock = { genre: "Rock", confirmed: false, origin: "wikidata-artist" };
  const tagged = song({ genre: "Rock; Folk" });
  assert.deepEqual(replayed(tagged, decision({ genres: ["Rock", "Folk"] })), ["Rock; Folk"]);
  assert.deepEqual(todaysGenres(tagged), given("Rock; Folk"));
  const probable = decision({ outcome: "provisional", reason: "artistOnly" });
  assert.deepEqual(replayed(song(), probable, rock), ["Rock"]);
  assert.deepEqual(replayed(song({ genre: "Pop" }), decision({ genres: ["Pop"] }), rock), [
    "Pop",
    "Rock",
  ]);
  assert.deepEqual(
    branchGenres(song(), { decision: probable, beside: rock, incomplete: false }),
    given("Rock", "wikidata-artist"),
  );
  assert.deepEqual(replayed(song(), { ...probable, outcome: "conflicting" }), []);
});

test("no artist is in both halves, through a guest or another spelling either", () => {
  const credits = [
    "Paper Lanterns",
    "Paper Lanterns, Mira",
    "Mira",
    "Mira feat. Quiet Keys",
    "Quiet Keys",
    ...Array.from({ length: 30 }, (_, at) => `Band ${at % 10}`),
  ];
  const sample = [
    ...credits.map((credit) => song({ credit, artistId: null })),
    song({ credit: "Fjord", artistId: "8" }),
    song({ credit: "피오르드", artistId: "8" }),
  ];
  const halves = splitByArtist(sample);
  const inHalf = (half: string) =>
    new Set(
      sample.flatMap((it, at) =>
        halves[at] === half ? [...splitCredit(it.credit), `id ${it.artistId ?? it.credit}`] : [],
      ),
    );
  const tuning = inHalf("tuning");
  assert.equal(
    [...inHalf("heldOut")].some((artist) => tuning.has(artist)),
    false,
  );
  assert.equal(halves.length, sample.length);
  const heldOut = halves.filter((half) => half === "heldOut").length;
  assert.ok(Math.abs(sample.length - 2 * heldOut) <= 3, `${heldOut} of ${sample.length}`);
  assert.deepEqual(splitByArtist(sample), halves);
});

test("a song in two Libraries counts twice for reach and once for its fit", () => {
  const judge = judging(
    reference({ songs: [{ titles: ["Harbor Lights"], genres: ["folk music"] }] }),
    [],
  );
  const copies = [0, 1].map((library) => song({ library, videoId: "aaaaaaaaaaa", genre: "Folk" }));
  const totals = genreTotals(
    copies.map((it) => ({ song: it, judgement: judge(it, todaysGenres(it)) })),
  );
  assert.equal(totals.any, 2);
  assert.equal(supportedSongs(totals), 2);
  assert.deepEqual(totals.fit, { exact: 1, related: 0, contradicts: 0 });
  assert.deepEqual(totals.specificFit, { exact: 1, related: 0, contradicts: 0 });
});
