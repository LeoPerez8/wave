import assert from "node:assert/strict";
import { test } from "node:test";

import { en } from "./catalogueEn.ts";
import { ptBR } from "./cataloguePtBr.ts";
import {
  madeForYouPlaylists,
  parseSmartRules,
  smartRuleAdded,
  smartRuleChoiceList,
  smartRuleChoices,
  smartRuleFieldGroups,
  smartRulesDescription,
  smartRulesSaveable,
  smartRuleWith,
  smartRuleWithValues,
  smartRuleText,
  smartRulesPick,
  storedSmartRules,
  type SmartListRule,
  type SmartRule,
  type SmartRules,
  type SmartSong,
} from "./index.ts";

const NOW = new Date(2026, 11, 17, 15).getTime();

/** A Library song's light row: never played, no star, filed under no genre, by Night Ferry. */
const song = (id: number, over: Partial<SmartSong> = {}): SmartSong => ({
  id,
  addedAt: new Date(2025, 0, 1).getTime() - id,
  recordingKey: `key-${id}`,
  lastCountedAt: null,
  countedBeforeToday: false,
  starredAt: null,
  durationMs: 180_000,
  genreKey: null,
  albumKey: "night ferry 1\u001fnight ferry",
  artistKeys: ["night ferry"],
  ...over,
});

const only = (...rules: SmartRule[]): SmartRules => ({ match: "all", rules, limit: null });

const pick = (rules: SmartRules, songs: readonly SmartSong[]) =>
  smartRulesPick(rules, songs, NOW, () => false).map((one) => one.id);

test("Genre is: the songs the Library files under one of its genres, however they're cased", () => {
  const songs = [
    song(1, { genreKey: "christmas" }),
    song(2, { genreKey: "children's" }),
    song(3, { genreKey: "rock" }),
    song(4),
  ];
  const rule = (op: "is" | "isNot") =>
    only({ field: "genre", op, value: ["Christmas", "CHILDREN'S"] });
  assert.deepEqual(pick(rule("is"), songs), [1, 2]);
  // A song filed under no genre isn't any of them.
  assert.deepEqual(pick(rule("isNot"), songs), [3, 4]);
});

test("Artist is: a song credited to any of them, as a featured or album artist too", () => {
  const songs = [
    song(1, { artistKeys: ["ariana grande", "social house"] }),
    song(2, { artistKeys: ["various artists", "social house"] }),
    song(3, { artistKeys: ["ariana grande"] }),
    song(4, { artistKeys: ["os faróis"] }),
  ];
  assert.deepEqual(
    pick(only({ field: "artist", op: "is", value: ["Social House"] }), songs),
    [1, 2],
  );
  assert.deepEqual(
    pick(only({ field: "artist", op: "isNot", value: ["Social House", "Os  Faróis"] }), songs),
    [3],
  );
});

test("Album is: told apart by its title and album artist", () => {
  const songs = [
    song(1, { albumKey: "greatest hits\u001fqueen" }),
    song(2, { albumKey: "greatest hits\u001fabba" }),
    song(3, { albumKey: "a night at the opera\u001fqueen" }),
  ];
  const queen = { title: "Greatest Hits", artist: "Queen" };
  assert.deepEqual(pick(only({ field: "album", op: "is", value: [queen] }), songs), [1]);
  assert.deepEqual(pick(only({ field: "album", op: "isNot", value: [queen] }), songs), [2, 3]);
});

test("a value this Library lacks stays in the rule and matches nothing", () => {
  const songs = [song(1, { genreKey: "rock" }), song(2, { genreKey: "pop" })];
  const stored = JSON.stringify({
    version: 1,
    match: "all",
    rules: [{ field: "genre", op: "is", value: ["Rock", "Forró"] }],
    limit: null,
  });
  const read = parseSmartRules(stored);
  assert.equal(read?.kind, "rules");
  const rules = (read as { rules: SmartRules }).rules;
  assert.deepEqual(rules.rules[0]?.value, ["Rock", "Forró"]);
  assert.deepEqual(pick(rules, songs), [1]);
  // Written back unchanged, absent value and all.
  assert.equal(storedSmartRules("never-played", read), stored);
});

test("genre, artist and album rules round-trip, and a value this Wave can't read is a newer one's", () => {
  const rules: SmartRules = {
    match: "any",
    rules: [
      { field: "genre", op: "isNot", value: ["Christmas", "Children's"] },
      { field: "artist", op: "is", value: ["Os Faróis"] },
      { field: "album", op: "is", value: [{ title: "Greatest Hits", artist: "Queen" }] },
    ],
    limit: { count: 50, keep: "random" },
  };
  const stored = storedSmartRules("never-played", { kind: "rules", rules });
  assert.deepEqual(parseSmartRules(stored), { kind: "rules", rules });
  const rule = (value: unknown, field = "genre") =>
    JSON.stringify({ version: 1, match: "all", rules: [{ field, op: "is", value }], limit: null });
  for (const odd of [
    rule([]),
    rule(["Rock", 3]),
    rule([""]),
    rule("Rock"),
    rule([{ title: "Greatest Hits" }], "album"),
    rule([{ title: "Greatest Hits", artist: "Queen", year: 1981 }], "album"),
    rule(["Greatest Hits"], "album"),
  ]) {
    assert.deepEqual(parseSmartRules(odd), { kind: "newer", stored: odd }, odd);
  }
});

test("a list rule's row and the ✦ line name its values, in both languages", () => {
  const rule: SmartRule = { field: "genre", op: "isNot", value: ["Christmas", "Children's"] };
  assert.deepEqual(smartRuleText(rule, en), {
    field: "Genre",
    value: "is not Christmas, Children's",
  });
  assert.deepEqual(smartRuleText(rule, ptBR), {
    field: "Gênero",
    value: "não é Christmas, Children's",
  });
  const album: SmartRule = {
    field: "album",
    op: "is",
    value: [{ title: "Greatest Hits", artist: "Queen" }],
  };
  assert.deepEqual(smartRuleText(album, en), { field: "Album", value: "is Greatest Hits" });
  assert.deepEqual(smartRuleText(album, ptBR), { field: "Álbum", value: "é Greatest Hits" });
  const stored = {
    kind: "rules" as const,
    rules: {
      match: "all" as const,
      rules: [rule, { field: "lastPlayed" as const, op: "never" as const, value: null }],
      limit: { count: 50, keep: "random" as const },
    },
  };
  assert.equal(
    smartRulesDescription("never-played", stored, en),
    "Genre is not Christmas, Children's · never played",
  );
  assert.equal(
    smartRulesDescription("never-played", stored, ptBR),
    "Gênero não é Christmas, Children's · nunca tocada",
  );
  const artists: SmartRules = {
    match: "any",
    rules: [{ field: "artist", op: "is", value: ["Os Faróis"] }, album],
    limit: null,
  };
  assert.equal(
    smartRulesDescription("just-arrived", { kind: "rules", rules: artists }, ptBR),
    "Artista é Os Faróis ou álbum é Greatest Hits",
  );
});

test("a long list of values is shortened to its first ones and how many more, never cut", () => {
  const names = [
    "Night Ferry",
    "Os Faróis",
    "The Neighbourly",
    "Polar Monkeys",
    "Luz de Março",
    "The Brass Keys",
  ];
  const rule: SmartRule = { field: "artist", op: "is", value: names };
  assert.equal(smartRuleText(rule, en).value, "is Night Ferry, Os Faróis and 4 more");
  assert.equal(smartRuleText(rule, ptBR).value, "é Night Ferry, Os Faróis e mais 4");
  // One long name stays whole.
  const long = "The Extraordinarily Long-Named Orchestra of Somewhere Far Away";
  assert.equal(
    smartRuleText({ field: "artist", op: "isNot", value: [long, "Os Faróis"] }, en).value,
    `is not ${long} and 1 more`,
  );
});

test("Add Rule adds a list rule with no value yet, which Save refuses until one is chosen", () => {
  const added = smartRuleAdded("genre");
  assert.deepEqual(added, { field: "genre", op: "is", value: [] });
  assert.equal(smartRulesSaveable(only(added)), false);
  const isNot = smartRuleWith(smartRuleAdded("genre"), "isNot");
  const chosen = smartRuleWithValues(isNot, ["Christmas"]);
  assert.deepEqual(chosen, { field: "genre", op: "isNot", value: ["Christmas"] });
  assert.equal(smartRulesSaveable(only(chosen)), true);
  // Switching between is and is not keeps the values chosen.
  assert.deepEqual(smartRuleWith(chosen, "is"), { field: "genre", op: "is", value: ["Christmas"] });
  assert.deepEqual(
    smartRuleFieldGroups()[0]!
      .fields.filter((field) => field.built)
      .map((field) => field.name),
    ["genre", "artist", "album", "released", "duration", "quality"],
  );
});

test("Save keeps only rules this Wave reads back as rules, never as a newer Wave's", () => {
  const saved = (rule: SmartRule) => {
    const rules = only(rule);
    // Whatever Save allows, the stored text reads back as these very rules.
    if (smartRulesSaveable(rules)) {
      const back = parseSmartRules(storedSmartRules("never-played", { kind: "rules", rules }));
      assert.deepEqual(back, { kind: "rules", rules });
    }
    return smartRulesSaveable(rules);
  };
  assert.equal(saved({ field: "album", op: "is", value: [{ title: "Live", artist: "" }] }), false);
  assert.equal(saved({ field: "album", op: "is", value: [{ title: " ", artist: "X" }] }), false);
  assert.equal(saved({ field: "artist", op: "is", value: ["x".repeat(1_001)] }), false);
  assert.equal(saved({ field: "genre", op: "isNot", value: [""] }), false);
  assert.equal(saved({ field: "artist", op: "is", value: ["x".repeat(1_000)] }), true);
  assert.equal(saved({ field: "album", op: "is", value: [{ title: "Live", artist: "X" }] }), true);
});

test("the value card offers only values a rule can keep", () => {
  const songs = [song(1, { albumKey: "live\u001f", artistKeys: ["x".repeat(1_001)] })];
  const albums = [{ key: "live\u001f", name: "Live", sort: "live" }];
  assert.deepEqual(smartRuleChoices(smartRuleAdded("album"), albums, songs), []);
  const artists = [{ key: "x".repeat(1_001), name: "x".repeat(1_001), sort: "x" }];
  assert.deepEqual(smartRuleChoices(smartRuleAdded("artist"), artists, songs), []);
});

test("the value card lists the chosen values first, then the Library's, each with its songs", () => {
  const songs = [
    song(1, { genreKey: "rock", artistKeys: ["os faróis", "night ferry"] }),
    song(2, { genreKey: "rock" }),
    song(3, { genreKey: "pop" }),
    song(4, { genreKey: "christmas" }),
  ];
  const genres = [
    { key: "christmas", name: "Christmas", sort: "christmas" },
    { key: "pop", name: "Pop", sort: "pop" },
    { key: "rock", name: "Rock", sort: "rock" },
    // Filed under no song now: not listed.
    { key: "jazz", name: "Jazz", sort: "jazz" },
  ];
  const rule: SmartListRule = { field: "genre", op: "isNot", value: ["ROCK", "Forró"] };
  assert.deepEqual(
    smartRuleChoices(rule, genres, songs).map(({ name, count, chosen }) => [name, count, chosen]),
    [
      ["ROCK", 2, true],
      ["Forró", 0, true],
      ["Christmas", 1, false],
      ["Pop", 1, false],
    ],
  );
  const artists = [
    { key: "night ferry", name: "Night Ferry", sort: "night ferry" },
    { key: "os faróis", name: "Os Faróis", sort: "os farois" },
  ];
  assert.deepEqual(
    smartRuleChoices(smartRuleAdded("artist"), artists, songs).map(({ name, count }) => [
      name,
      count,
    ]),
    [
      ["Night Ferry", 4],
      ["Os Faróis", 1],
    ],
  );
  const albums = [
    {
      key: "greatest hits\u001fqueen",
      name: "Greatest Hits",
      sort: "greatest hits",
      artist: "Queen",
    },
    {
      key: "night ferry 1\u001fnight ferry",
      name: "Night Ferry 1",
      sort: "night ferry 1",
      artist: "Night Ferry",
    },
  ];
  const listed = smartRuleChoices(smartRuleAdded("album"), albums, songs);
  assert.deepEqual(
    listed.map(({ name, line, count, value }) => ({ name, line, count, value })),
    [
      {
        name: "Night Ferry 1",
        line: "Night Ferry",
        count: 4,
        value: { title: "Night Ferry 1", artist: "Night Ferry" },
      },
    ],
  );
});

test("the value card's search finds values as the Library's Find does", () => {
  const genres = ["Forró", "Rock", "Pop Rock", "Christmas"].map((name) => ({
    key: name.toLowerCase(),
    name,
    sort: name.toLowerCase(),
  }));
  const songs = genres.map((genre, index) => song(index + 1, { genreKey: genre.key }));
  const list = smartRuleChoiceList(smartRuleChoices(smartRuleAdded("genre"), genres, songs));
  const names = (query: string) => list.show(query).songs.map((choice) => choice.name);
  assert.deepEqual(names(""), ["Christmas", "Forró", "Pop Rock", "Rock"]);
  assert.deepEqual(names("forro"), ["Forró"]);
  assert.deepEqual(names("rock"), ["Pop Rock", "Rock"]);
  assert.deepEqual(names("zz"), []);
});

test("Never played without Christmas songs: Made for you's list leaves them out", () => {
  const songs = [
    song(1, { genreKey: "christmas" }),
    song(2, { genreKey: "rock" }),
    song(3, {
      genreKey: "children's",
      lastCountedAt: NOW - 86_400_000 * 40,
      countedBeforeToday: true,
    }),
    song(4, { genreKey: "children's" }),
  ];
  const rules: SmartRules = {
    match: "all",
    rules: [
      { field: "lastPlayed", op: "never", value: null },
      { field: "genre", op: "isNot", value: ["Christmas", "Children's"] },
    ],
    limit: { count: 50, keep: "random" },
  };
  const lists = madeForYouPlaylists<SmartSong, never>({
    now: NOW,
    arrived: [],
    listening: [],
    rows: new Map(songs.map((one) => [one.id, one])),
    disliked: () => false,
    dislikedStream: () => false,
    ytMusic: false,
    releases: null,
    chart: null,
    chartCopies: { byVideo: new Map(), byRecording: new Map() },
    smartRules: { "never-played": { kind: "rules", rules } },
    smartSongs: songs,
  });
  const neverPlayed = lists.find((list) => list.id === "never-played")!;
  assert.deepEqual(
    neverPlayed.songs.map((entry) => (entry.source === "library" ? entry.track.id : null)),
    [2],
  );
});
