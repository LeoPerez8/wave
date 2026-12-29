import assert from "node:assert/strict";
import { threadMs } from "./threadTime.ts";
import { describe, test } from "node:test";

import {
  compareSongReadOrder,
  createSearchCatalog,
  createSearchIndex,
  searchIndexOverParts,
  prepareSearchEntry,
  normalizeSearchText,
  type SearchEntry,
  type SearchIndex,
  type SearchResults,
} from "./index.ts";

interface Row {
  readonly name: string;
  readonly by?: string;
}

const byTitle = (a: Row, b: Row) => a.name.localeCompare(b.name);

type Hit = SearchEntry & { readonly row: Row };

const artistOf = (row: Row): Hit => ({ kind: "artist", name: row.name, row });
const songOf = (row: Row): Hit => ({ kind: "song", name: row.name, also: [row.by ?? ""], row });
const playlistOf = (row: Row): Hit => ({ kind: "playlist", name: row.name, row });

const names = (results: SearchResults<SearchEntry>): string[] =>
  results.groups.flatMap((group) => group.items.map((item) => item.name));

/** Works until nothing is left; returns how many calls it took. */
const finish = (catalog: { readonly work: (budget: number) => boolean }, budget = 1000): number => {
  let calls = 1;
  while (catalog.work(budget)) calls++;
  return calls;
};

const SOURCES = ["artists", "songs", "playlists"] as const;

const ARTISTS: Row[] = [{ name: "Beyoncé" }, { name: "Björk" }];
const SONGS: Row[] = [
  { name: "Halo", by: "Beyoncé" },
  { name: "Hyperballad", by: "Björk" },
  { name: "Love on Top", by: "Beyoncé" },
];
const PLAYLISTS: Row[] = [{ name: "Love songs" }];

const filled = () => {
  const catalog = createSearchCatalog<(typeof SOURCES)[number], Hit>(SOURCES);
  catalog.update("artists", ARTISTS, artistOf);
  catalog.update("songs", SONGS, songOf);
  catalog.update("playlists", PLAYLISTS, playlistOf);
  return catalog;
};

describe("search catalog", () => {
  test("until every source is prepared, the index finds what the prepared ones hold", () => {
    const catalog = createSearchCatalog<(typeof SOURCES)[number], Hit>(SOURCES);
    assert.equal(catalog.index(), null);
    catalog.update("artists", ARTISTS, artistOf);
    catalog.update("songs", SONGS, songOf);
    finish(catalog);
    assert.equal(catalog.complete(), false);
    assert.deepEqual(names(catalog.index()!.search("love")), ["Love on Top"]);
    catalog.update("playlists", PLAYLISTS, playlistOf);
    finish(catalog);
    assert.equal(catalog.complete(), true);
    assert.deepEqual(names(catalog.index()!.search("love")), ["Love on Top", "Love songs"]);
  });

  test("finds what one index over all the sources finds, in the same order", () => {
    const catalog = filled();
    finish(catalog);
    const whole = createSearchIndex([
      ...ARTISTS.map(artistOf),
      ...SONGS.map(songOf),
      ...PLAYLISTS.map(playlistOf),
    ]);
    for (const query of ["b", "beyo", "love", "h", "bjork hyper", "zz"])
      assert.deepEqual(names(catalog.index()!.search(query)), names(whole.search(query)), query);
  });

  test("finds a title with one wrong letter in a three-word query", () => {
    const rows: Row[] = [{ name: "Stranger Than Heaven", by: "Sleep Token" }];
    const catalog = createSearchCatalog<"songs", Hit>(["songs"]);
    catalog.update("songs", rows, songOf);
    finish(catalog);
    const whole = createSearchIndex(rows.map(songOf));
    for (const query of ["stranger then heaven", "xtranger than heaven", "stranger than heavan"]) {
      assert.deepEqual(names(catalog.index()!.search(query)), names(whole.search(query)), query);
      assert.deepEqual(names(catalog.index()!.search(query)), ["Stranger Than Heaven"], query);
    }
  });

  test("searches prepared source arrays together without changing cross-source ranking", () => {
    const normalize = normalizeSearchText;
    const artists = ARTISTS.map((row, order) =>
      prepareSearchEntry(artistOf(row), 0, order, normalize),
    );
    const songs = SONGS.map((row, order) => prepareSearchEntry(songOf(row), 1, order, normalize));
    const playlists = PLAYLISTS.map((row, order) =>
      prepareSearchEntry(playlistOf(row), 2, order, normalize),
    );
    const sharded = searchIndexOverParts([artists, songs, playlists]);
    const whole = createSearchIndex([
      ...ARTISTS.map(artistOf),
      ...SONGS.map(songOf),
      ...PLAYLISTS.map(playlistOf),
    ]);

    for (const query of ["love", "beyo", "bjork hyper", "halo", "zz"])
      assert.deepEqual(names(sharded.search(query)), names(whole.search(query)), query);
  });

  test("preparing takes bounded steps: each prepares at most the budget given", () => {
    const catalog = filled();
    // 6 entries, 2 at a time: three steps, the last saying nothing is left.
    assert.equal(catalog.work(2), true);
    assert.equal(catalog.complete(), false);
    assert.equal(catalog.work(2), true);
    assert.equal(catalog.work(2), false);
    assert.deepEqual(names(catalog.index()!.search("halo")), ["Halo"]);
  });

  test("the same rows again keep what was prepared and the same index", () => {
    const catalog = filled();
    finish(catalog);
    const index = catalog.index();
    const prepared = catalog.stats().prepared;
    catalog.update("songs", SONGS, songOf);
    catalog.update("artists", ARTISTS, artistOf);
    assert.equal(catalog.work(1000), false);
    assert.equal(catalog.index(), index);
    assert.equal(catalog.stats().prepared, prepared);
  });

  test("a changed source is prepared again on its own: the others are reused", () => {
    const catalog = filled();
    finish(catalog);
    const prepared = catalog.stats().prepared;
    catalog.update("playlists", [...PLAYLISTS, { name: "Halo remixes" }], playlistOf);
    finish(catalog);
    assert.equal(catalog.stats().prepared - prepared, 2);
    assert.deepEqual(names(catalog.index()!.search("halo")), ["Halo", "Halo remixes"]);
  });

  test("while a source is prepared again, searches use the last complete index", () => {
    const catalog = filled();
    finish(catalog);
    const before: SearchIndex<Hit> | null = catalog.index();
    catalog.update("songs", [...SONGS.slice(1), { name: "Crazy in Love", by: "Beyoncé" }], songOf);
    assert.equal(catalog.work(1), true);
    assert.equal(catalog.index(), before);
    assert.deepEqual(names(catalog.index()!.search("halo")), ["Halo"]);
    finish(catalog);
    assert.notEqual(catalog.index(), before);
    assert.deepEqual(names(catalog.index()!.search("halo")), []);
    assert.deepEqual(names(catalog.index()!.search("crazy")), ["Crazy in Love"]);
  });

  test("rows that change while they are prepared: the newest win, the half-prepared ones are dropped", () => {
    const catalog = filled();
    finish(catalog);
    catalog.update("songs", [{ name: "Army of Me", by: "Björk" }, ...SONGS], songOf);
    catalog.work(1);
    catalog.update("songs", [{ name: "Joga", by: "Björk" }], songOf);
    finish(catalog);
    assert.deepEqual(names(catalog.index()!.search("army")), []);
    assert.deepEqual(names(catalog.index()!.search("joga")), ["Joga"]);
  });

  test("once its sources go unfollowed, no index until every source is given again and prepared", () => {
    const catalog = filled();
    finish(catalog);
    catalog.unfollowed();
    assert.equal(catalog.index(), null);

    // The Library lost a song while nothing followed it: the old index must not find it.
    const songs = SONGS.slice(1);
    catalog.update("artists", ARTISTS, artistOf);
    catalog.update("songs", songs, songOf);
    catalog.update("playlists", PLAYLISTS, playlistOf);
    assert.equal(catalog.work(1), true);
    assert.equal(catalog.index(), null);
    finish(catalog);
    assert.deepEqual(names(catalog.index()!.search("halo")), []);
    assert.deepEqual(names(catalog.index()!.search("hyper")), ["Hyperballad"]);
  });

  test("once unfollowed, sources given again unchanged bring the same index back without preparing", () => {
    const catalog = filled();
    finish(catalog);
    const index = catalog.index();
    const prepared = catalog.stats().prepared;
    catalog.unfollowed();
    catalog.update("artists", ARTISTS, artistOf);
    catalog.update("songs", SONGS, songOf);
    assert.equal(catalog.index(), null);
    catalog.update("playlists", PLAYLISTS, playlistOf);
    assert.equal(catalog.work(1000), false);
    assert.equal(catalog.index(), index);
    assert.equal(catalog.stats().prepared, prepared);
  });

  test("once unfollowed, rows still being prepared from before don't count as given again", () => {
    const catalog = filled();
    finish(catalog);
    catalog.update("songs", [{ name: "Joga", by: "Björk" }], songOf);
    catalog.unfollowed();
    finish(catalog);
    assert.equal(catalog.index(), null);
    catalog.update("artists", ARTISTS, artistOf);
    catalog.update("songs", SONGS, songOf);
    catalog.update("playlists", PLAYLISTS, playlistOf);
    finish(catalog);
    assert.deepEqual(names(catalog.index()!.search("halo")), ["Halo"]);
  });

  test("rows read again with keys: only rows whose search text changed are prepared, hits carry the new rows", () => {
    const keyOf = (row: Row): string => row.name;
    const catalog = createSearchCatalog<(typeof SOURCES)[number], Hit>(SOURCES);
    catalog.update("artists", ARTISTS, artistOf);
    catalog.update("songs", SONGS, songOf, keyOf);
    catalog.update("playlists", PLAYLISTS, playlistOf);
    finish(catalog);
    const prepared = catalog.stats().prepared;

    // The same songs read again as new rows, one retagged and one added.
    const reread: Row[] = [
      { name: "Halo", by: "Beyoncé" },
      { name: "Hyperballad", by: "Björk Guðmundsdóttir" },
      { name: "Joga", by: "Björk" },
      { name: "Love on Top", by: "Beyoncé" },
    ];
    catalog.update("songs", reread, songOf, keyOf);
    finish(catalog);
    assert.equal(catalog.stats().prepared - prepared, 2);

    const whole = createSearchIndex([
      ...ARTISTS.map(artistOf),
      ...reread.map(songOf),
      ...PLAYLISTS.map(playlistOf),
    ]);
    for (const query of ["b", "bjork", "gudmundsdottir", "love", "joga", "halo"])
      assert.deepEqual(names(catalog.index()!.search(query)), names(whole.search(query)), query);
    const halo = catalog.index()!.search("halo").top as Hit;
    assert.equal(halo.row, reread[0]);
  });

  test("rows patched in by key take their place in the source's order, as a whole read gives them", () => {
    interface Song extends Row {
      readonly id: number;
    }
    const byName = (a: Song, b: Song): number =>
      a.name < b.name ? -1 : a.name > b.name ? 1 : a.id - b.id;
    const keyOf = (row: Song): number => row.id;
    const songs: Song[] = [
      { id: 1, name: "Halo", by: "Beyoncé" },
      { id: 4, name: "Intro", by: "Beyoncé" },
      { id: 2, name: "Love on Top", by: "Beyoncé" },
    ];
    const catalog = createSearchCatalog<(typeof SOURCES)[number], Hit>(SOURCES);
    catalog.update("artists", ARTISTS, artistOf);
    catalog.update("songs", songs, songOf, keyOf);
    catalog.update("playlists", PLAYLISTS, playlistOf);
    finish(catalog);
    const prepared = catalog.stats().prepared;

    // A scan batch: song 4 retagged, songs 3 and 5 new, one of them named like another.
    const batch: Song[] = [
      { id: 5, name: "Intro", by: "Björk" },
      { id: 4, name: "Intro", by: "Beyoncé, Jay-Z" },
      { id: 3, name: "Crazy in Love", by: "Beyoncé" },
    ];
    assert.equal(catalog.patch("songs", batch, byName), true);
    finish(catalog);
    assert.equal(catalog.stats().prepared - prepared, 3);

    const read: Song[] = [
      { id: 3, name: "Crazy in Love", by: "Beyoncé" },
      { id: 1, name: "Halo", by: "Beyoncé" },
      { id: 4, name: "Intro", by: "Beyoncé, Jay-Z" },
      { id: 5, name: "Intro", by: "Björk" },
      { id: 2, name: "Love on Top", by: "Beyoncé" },
    ];
    assert.deepEqual(catalog.rows("songs"), read);
    const whole = createSearchIndex([
      ...ARTISTS.map(artistOf),
      ...read.map(songOf),
      ...PLAYLISTS.map(playlistOf),
    ]);
    const ids = (results: SearchResults<Hit>): number[] =>
      results.groups.flatMap((group) => group.items.map((item) => (item.row as Song).id ?? -1));
    for (const query of ["intro", "b", "crazy", "jay"])
      assert.deepEqual(ids(catalog.index()!.search(query)), ids(whole.search(query)), query);
  });

  test("a patch before the source's first rows changes nothing: the first read holds it", () => {
    const catalog = createSearchCatalog<(typeof SOURCES)[number], Hit>(SOURCES);
    assert.equal(
      catalog.patch("songs", [{ name: "Joga" }], () => 0),
      false,
    );
    assert.equal(catalog.rows("songs"), null);
  });

  test("an empty source is ready at once", () => {
    const catalog = createSearchCatalog<(typeof SOURCES)[number], Hit>(SOURCES);
    catalog.update("artists", [], artistOf);
    catalog.update("songs", [], songOf);
    catalog.update("playlists", [], playlistOf);
    assert.equal(catalog.work(10), false);
    assert.deepEqual(catalog.index()!.search("a").groups, []);
  });

  test("prepares a library of 50,000 songs in steps of a few milliseconds", () => {
    const rows: Row[] = Array.from({ length: 50_000 }, (_, i) => ({
      name: `Song ${i} of the long album`,
      by: `Artist ${i % 900}`,
    }));
    const catalog = createSearchCatalog<"songs", Hit>(["songs"]);
    catalog.update("songs", rows, songOf);
    const steps: number[] = [];
    let more = true;
    while (more) {
      const started = threadMs();
      more = catalog.work(500);
      steps.push(threadMs() - started);
    }
    steps.sort((a, b) => a - b);
    const p95 = steps[Math.floor(steps.length * 0.95)]!;
    const longest = steps.at(-1)!;
    // Desktop bound, generous for CI: a step of 500 entries stays well under a frame. The 95th
    // percentile, not the longest step, so a garbage-collection pause doesn't count.
    assert.ok(p95 < 50, `95th-percentile step ${p95} ms (longest ${longest} ms)`);
    assert.equal(catalog.index()!.search("song 4999").groups[0]?.total, 11);
  });
});

test("an in-place credit edit visits one key and preserves earlier search snapshots", () => {
  const catalog = createSearchCatalog<"songs", Hit>(["songs"]);
  let reads = 0;
  const rows = Array.from({ length: 1000 }, (_, id) => ({
    name: String(id).padStart(4, "0"),
    by: "old",
  }));
  catalog.update("songs", rows, songOf, (row) => {
    reads++;
    return row.name;
  });
  finish(catalog);
  const old = catalog.index()!;
  reads = 0;
  catalog.patch("songs", [{ name: "0250", by: "newcredit" }], byTitle);
  assert.equal(catalog.index(), old);
  assert.equal(catalog.work(1), false);
  assert.ok(reads <= 3);
  assert.deepEqual(names(old.search("newcredit")), []);
  assert.deepEqual(names(catalog.index()!.search("newcredit")), ["0250"]);
});

test("moving a song across the source takes one step and keeps ties in source order", () => {
  const catalog = createSearchCatalog<"songs", Hit>(["songs"]);
  const rows = Array.from({ length: 1000 }, (_, id) => ({
    id,
    name: String(id).padStart(4, "0"),
    by: "old",
  }));
  const order = (a: (typeof rows)[number], b: (typeof rows)[number]) =>
    a.name.localeCompare(b.name) || a.id - b.id;
  catalog.update("songs", rows, songOf, (row) => row.id);
  finish(catalog);
  for (const [id, name] of [
    [999, "0001"],
    [0, "0500"],
    [900, "0500"],
    [999, "0999"],
  ] as const) {
    const edit = { id, name, by: "old" };
    catalog.patch("songs", [edit], order);
    assert.equal(catalog.work(1), false);
    rows[rows.findIndex((row) => row.id === id)] = edit;
    rows.sort(order);
    assert.deepEqual(catalog.rows("songs"), rows);
    assert.deepEqual(
      catalog.index()!.search(name),
      createSearchIndex(rows.map(songOf)).search(name),
    );
  }
});

for (const size of [10_000, 50_000]) {
  test("a moved song and a deletion match a fresh index of " + size + " songs", () => {
    const rows = Array.from({ length: size }, (_, id) => ({
      id,
      name: "Noite " + String(Math.floor(id / 10)).padStart(4, "0"),
      titleSort: String(Math.floor(id / 10)).padStart(4, "0"),
      artistSort: "artista " + (Math.floor(id / 10) % 900),
      path: null,
      by: "Artista " + (Math.floor(id / 10) % 900),
      album: "Ver\u00e3o " + Math.floor(id / 12),
    }));
    type Song = (typeof rows)[number];
    const hit = (row: Song): Hit => ({
      kind: "song",
      name: row.name,
      also: [row.by, row.album],
      row,
    });
    const catalog = createSearchCatalog<"songs", Hit>(["songs"]);
    let visits = 0;
    catalog.update("songs", rows, hit, (row) => {
      visits++;
      return row.id;
    });
    finish(catalog, 250);
    const original = catalog.index()!;
    const typing = original.searchSteps("noite", { limit: 10 });
    assert.equal(typing.next().done, false);
    const edit = {
      ...rows.at(-1)!,
      name: "Noite 0000",
      titleSort: "0000",
      artistSort: "bjork",
      by: "Bj\u00f6rk",
    };
    visits = 0;
    catalog.patch("songs", [edit], compareSongReadOrder, [edit.id]);
    assert.equal(catalog.work(1), false);
    const edited = catalog.index()!;
    typing.return(original.search(""));
    // Bj?rk follows the ten Artista 0 songs with the same title.
    const moved = [...rows.slice(0, 10), edit, ...rows.slice(10, -1)];
    const check = (index: SearchIndex<Hit>, expected: Song[]) => {
      const whole = createSearchIndex(expected.map(hit));
      for (const q of ["noite 0000", "bjork", "verao 0", rows.at(-1)!.name])
        assert.deepEqual(index.search(q, { limit: 12 }), whole.search(q, { limit: 12 }), q);
    };
    check(edited, moved);
    catalog.patch("songs", [], compareSongReadOrder, [edit.id]);
    assert.equal(catalog.work(1), false);
    assert.ok(visits < 10, "only changed keys should be visited");
    assert.equal(catalog.stats().prepared, size + 1);
    check(catalog.index()!, rows.slice(0, -1));
    assert.equal(edited.search("bjork").top?.row, edit);
    assert.equal(original.search("bjork").top, null);
  });
}

test("a scan batch and a deletion during preparation leave only the latest rows", () => {
  const catalog = createSearchCatalog<"songs", Hit>(["songs"]);
  catalog.update("songs", SONGS, songOf, (row) => row.name);
  assert.equal(catalog.work(1), true);
  const changed = { name: "Halo", by: "New credit" };
  const added = { name: "Joga" };
  catalog.patch("songs", [changed, added], byTitle, ["Halo", "Hyperballad", "Joga"]);
  assert.equal(catalog.work(1), true);
  catalog.patch("songs", [], byTitle, ["Love on Top"]);
  finish(catalog, 1);
  assert.deepEqual(catalog.rows("songs"), [changed, added]);
  const reference = createSearchIndex([changed, added].map(songOf));
  for (const query of ["new", "hyper", "love", "joga"])
    assert.deepEqual(catalog.index()!.search(query), reference.search(query));
});

test("a metadata edit keeps the first missing song ahead of an equal match", () => {
  const catalog = createSearchCatalog<"songs", Hit>(["songs"]);
  const first = { id: 1, name: "Intro", by: "A", path: null, album: "Old" };
  const second = { ...first, id: 2 };
  catalog.update("songs", [first, second], songOf, (row) => row.id);
  finish(catalog);
  const edited = { ...first, album: "New" };
  catalog.patch("songs", [edited], byTitle);
  assert.equal(catalog.work(1), false);
  assert.equal(catalog.index()!.search("intro").top?.row, edited);
});

const missing = (id: number, name = "Intro") => ({
  id,
  name,
  titleSort: name,
  artistSort: "A",
  path: null,
});

test("moves and batches into a tie between missing songs follow the full read's ID order", () => {
  const catalog = createSearchCatalog<"songs", Hit>(["songs"]);
  const first = missing(1);
  const second = missing(2);
  const third = missing(3);
  catalog.update("songs", [third, missing(1, "Outro")], songOf, (row) => row.id);
  finish(catalog);
  const check = (expected: (typeof first)[]) => {
    finish(catalog);
    assert.deepEqual(catalog.rows("songs"), expected);
    assert.deepEqual(
      catalog.index()!.search("intro"),
      createSearchIndex(expected.map(songOf)).search("intro"),
    );
  };
  catalog.patch("songs", [first], compareSongReadOrder);
  check([first, third]);
  catalog.patch("songs", [second, first], compareSongReadOrder);
  check([first, second, third]);
  catalog.patch("songs", [], compareSongReadOrder, [1]);
  check([second, third]);
});

test("a download landing alone is prepared alone and earlier indexes keep their results", () => {
  const catalog = createSearchCatalog<"songs", Hit>(["songs"]);
  const rows = Array.from({ length: 1000 }, (_, id) =>
    missing(id, `Song ${String(id).padStart(4, "0")}`),
  );
  catalog.update("songs", rows, songOf, (row) => row.id);
  finish(catalog);
  const before = catalog.index()!;
  const prepared = catalog.stats().prepared;
  const landed = missing(5000, "Song 0500 live");
  catalog.patch("songs", [landed], compareSongReadOrder, [landed.id]);
  assert.equal(catalog.work(1), false);
  assert.equal(catalog.stats().prepared, prepared + 1);
  const expected = [...rows.slice(0, 501), landed, ...rows.slice(501)];
  assert.deepEqual(catalog.rows("songs"), expected);
  const whole = createSearchIndex(expected.map(songOf));
  for (const query of ["song 0500", "live", "s", "song 05"])
    assert.deepEqual(
      catalog.index()!.search(query, { limit: 5 }),
      whole.search(query, { limit: 5 }),
      query,
    );
  assert.equal(before.search("live").top, null);
});

test("after many edits in place, a patch prepares the source afresh and still finds the same", () => {
  const catalog = createSearchCatalog<"songs", Hit>(["songs"]);
  let rows = Array.from({ length: 1000 }, (_, id) =>
    missing(id, `Song ${String(id).padStart(4, "0")}`),
  );
  catalog.update("songs", rows, songOf, (row) => row.id);
  finish(catalog);
  let afresh = 0;
  for (let edit = 0; edit < 400; edit++) {
    const id = (edit * 37) % 1000;
    const row = missing(id, `Track ${edit}`);
    catalog.patch("songs", [row], compareSongReadOrder, [id]);
    if (catalog.work(1)) afresh++;
    finish(catalog, 250);
    rows = rows.map((song) => (song.id === id ? row : song)).sort(compareSongReadOrder);
  }
  // Edits in place pile up in the lookup until one patch starts it again.
  assert.ok(afresh >= 1 && afresh <= 3, `${afresh} patches prepared the source afresh`);
  assert.deepEqual(catalog.rows("songs"), rows);
  const whole = createSearchIndex(rows.map(songOf));
  for (const query of ["track", "track 39", "song 0", "t", "s"])
    assert.deepEqual(
      catalog.index()!.search(query, { limit: 8 }),
      whole.search(query, { limit: 8 }),
      query,
    );
});

// #2248's write tax: a scan batch of retitled, new and deleted songs goes in place, as a single
// edit does, instead of filing every entry of the source again.
test("a scan batch goes in place: only its rows are prepared and filed, earlier indexes keep theirs", () => {
  const catalog = createSearchCatalog<"songs", Hit>(["songs"]);
  const rows = Array.from({ length: 1000 }, (_, id) =>
    missing(id, `Song ${String(id).padStart(4, "0")}`),
  );
  catalog.update("songs", rows, songOf, (row) => row.id);
  finish(catalog);
  const before = catalog.index()!;
  const { prepared, filed } = catalog.stats();
  const retitled = [missing(10, "Zebra"), missing(500, "Aardvark"), missing(501, "Song 0001b")];
  const landed = [missing(5000, "Song 0700 live"), missing(5001, "Song 0700 live")];
  catalog.patch(
    "songs",
    [...retitled, ...landed],
    compareSongReadOrder,
    [10, 500, 501, 900, 5000, 5001],
  );
  assert.equal(catalog.work(250), false);
  assert.equal(catalog.stats().prepared - prepared, 5);
  assert.equal(catalog.stats().filed - filed, 5);
  const changed = new Set([10, 500, 501, 900]);
  const expected = [...rows.filter((row) => !changed.has(row.id)), ...retitled, ...landed].sort(
    compareSongReadOrder,
  );
  assert.deepEqual(catalog.rows("songs"), expected);
  const whole = createSearchIndex(expected.map(songOf));
  for (const query of ["zebra", "aardvark", "song 0001", "song 07", "live", "s", "song 09"])
    for (const limit of [3, undefined])
      assert.deepEqual(
        catalog.index()!.search(query, { limit }),
        whole.search(query, { limit }),
        query,
      );
  assert.equal(before.search("zebra").top, null);
  assert.equal(before.search("song 0900").top?.name, "Song 0900");
});

test("batches packed into one gap until its ranks run out still find what a full read finds", () => {
  const catalog = createSearchCatalog<"songs", Hit>(["songs"]);
  let rows = [missing(0, "A"), missing(1, "C")];
  catalog.update("songs", rows, songOf, (row) => row.id);
  finish(catalog);
  let id = 2;
  for (let batch = 0; batch < 80; batch++) {
    const added = Array.from({ length: 3 }, () =>
      missing(id, `B ${String(id++).padStart(4, "0")}`),
    );
    catalog.patch("songs", added, compareSongReadOrder);
    finish(catalog, 250);
    rows = [...rows, ...added].sort(compareSongReadOrder);
  }
  assert.deepEqual(catalog.rows("songs"), rows);
  const whole = createSearchIndex(rows.map(songOf));
  for (const query of ["b", "b 01", "a", "c"])
    assert.deepEqual(catalog.index()!.search(query), whole.search(query), query);
});
