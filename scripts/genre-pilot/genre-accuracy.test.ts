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
  todaysGenres,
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

const given = (genre: string, fromArtist = false) => ({ genres: [genre], fromArtist });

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
  const none = genreJudge(reference(), []);
  assert.equal(none(song(), given("Nu Metal")).supported, false);
  const artist = genreJudge(reference({ genres: ["nu metal"] }), []);
  assert.equal(artist(song(), given("Nu Metal")).supported, true);

  const two = genreJudge(reference(), index("Nu Metal", "Nu Metal", "Pop"));
  assert.equal(two(song(), given("Nu Metal")).supported, true);
  // The song's own row never counts.
  assert.equal(two(song({ title: "Song 1" }), given("Nu Metal")).supported, false);
  const rare = genreJudge(reference(), index("Nu Metal", "Nu Metal", ...Array(9).fill("Pop")));
  assert.equal(rare(song(), given("Nu Metal")).supported, false);
});

test("a broad genre is never counted as a supported specific one", () => {
  const judge = genreJudge(reference({ genres: ["rock"] }), index("Rock", "Rock"));
  const { any, specific, supported } = judge(song(), given("Rock"));
  assert.deepEqual([any, specific, supported], [true, false, false]);
});

test("a style taken from Wikidata's artist needs another source", () => {
  const alone = genreJudge(reference({ genres: ["nu metal"] }), []);
  assert.equal(alone(song(), given("Nu Metal", true)).supported, false);
  // The song's own tag is one when it is of the same family.
  assert.equal(alone(song({ genre: "Metal" }), given("Nu Metal", true)).supported, true);
  assert.equal(alone(song({ genre: "Sertanejo" }), given("Nu Metal", true)).supported, false);
  const rows = genreJudge(reference({ genres: ["nu metal"] }), index("Nu Metal", "Nu Metal"));
  assert.equal(rows(song(), given("Nu Metal", true)).supported, true);
});

test("the stated genre is read by title across scripts, and not for another version", () => {
  const judge = genreJudge(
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
  const judge = genreJudge(
    reference({ songs: [{ titles: ["Harbor Lights"], genres: ["dance-pop"] }] }),
    [],
  );
  const { fit } = judge(song(), { genres: ["Pop", "Melodic Death Metal"], fromArtist: false });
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
    branchGenres({ song: of, decision: it, beside, incomplete: false }).genres;
  const rock = { genre: "Rock", confirmed: false, origin: "wikidata-artist" };
  const tagged = song({ genre: "Rock; Folk" });
  assert.deepEqual(replayed(tagged, decision({ genres: ["Rock", "Folk"] })), ["Rock; Folk"]);
  assert.deepEqual(todaysGenres(tagged).genres, ["Rock; Folk"]);
  const probable = decision({ outcome: "provisional", reason: "artistOnly" });
  assert.deepEqual(replayed(song(), probable, rock), ["Rock"]);
  assert.deepEqual(replayed(song({ genre: "Pop" }), decision({ genres: ["Pop"] }), rock), [
    "Pop",
    "Rock",
  ]);
  const given = { song: song(), decision: probable, beside: rock, incomplete: false };
  assert.equal(branchGenres(given).fromArtist, true);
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
  const judge = genreJudge(
    reference({ songs: [{ titles: ["Harbor Lights"], genres: ["folk music"] }] }),
    [],
  );
  const copies = [0, 1].map((library) => song({ library, videoId: "aaaaaaaaaaa", genre: "Folk" }));
  const totals = genreTotals(
    copies.map((it) => ({ song: it, judgement: judge(it, todaysGenres(it)) })),
  );
  assert.equal(totals.any, 2);
  assert.equal(totals.supported, 2);
  assert.deepEqual(totals.fit, { exact: 1, related: 0, contradicts: 0 });
  assert.deepEqual(totals.specificFit, { exact: 1, related: 0, contradicts: 0 });
});
