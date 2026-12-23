import assert from "node:assert/strict";
import { test } from "node:test";
import {
  artistPhotoName,
  compareStrings,
  foldAccentsAndCase,
  normalizeSearchText,
  sortKey,
  sortPlaylistSongs,
} from "./index.ts";

/*
 * The rules as they were before the table (#2694). Their results are stored in SQLite and synced
 * as keys, so these stay as the reference: a difference is a data bug, never a test to update.
 */
const SPECIAL: Readonly<Record<string, string>> = {
  ß: "ss",
  æ: "ae",
  œ: "oe",
  ø: "o",
  đ: "d",
  ð: "d",
  ł: "l",
  þ: "th",
  ı: "i",
};
const oldFold = (value: string): string =>
  // oxlint-disable-next-line no-control-regex -- the rule as it was
  (/[^\u0000-\u007f]/.test(value) ? value.normalize("NFKD").replace(/\p{M}/gu, "") : value)
    .toLowerCase()
    .replace(/[ßæœøđðłþı]/g, (letter) => SPECIAL[letter] ?? letter)
    .replace(/\s+/g, " ")
    .trim();
const oldSortKey = (name: string): string => {
  let key = oldFold(name);
  const withoutLeadingSymbols = key.replace(/^[^\p{L}\p{N}]+/u, "");
  if (withoutLeadingSymbols.length > 0) key = withoutLeadingSymbols;
  key = key.replace(/^(?:the|a|an) (?=\S)/, "");
  return /^\p{L}/u.test(key) ? key : `~${key}`;
};
const oldPhotoName = (name: string): string =>
  oldFold(name)
    .replace(/&/g, " and ")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .replace(/^the (?=\S)/, "");
const oldSearchText = (text: string): string =>
  /^[A-Za-z0-9]+(?: [A-Za-z0-9]+)*$/.test(text)
    ? text.toLowerCase()
    : oldFold(text.replace(/['’ʼ`´]/g, ""))
        .replace(/[^\p{L}\p{N}]+/gu, " ")
        .trim();

const RULES = [
  ["foldAccentsAndCase", foldAccentsAndCase, oldFold],
  ["sortKey", sortKey, oldSortKey],
  ["artistPhotoName", artistPhotoName, oldPhotoName],
  ["normalizeSearchText", normalizeSearchText, oldSearchText],
] as const;

const assertUnchanged = (text: string): void => {
  for (const [name, now, before] of RULES) {
    const expected = before(text);
    if (now(text) !== expected) assert.equal(now(text), expected, `${name} of ${escape(text)}`);
  }
};
const escape = (text: string): string =>
  JSON.stringify(text).replace(
    /[^ -~]/g,
    (unit) => `\\u${unit.charCodeAt(0).toString(16).padStart(4, "0")}`,
  );

/** What a unit's folding could depend on: marks, sigmas, dotted I, spaces, articles, symbols. */
const NEIGHBOURS = [
  ..."xX19 &'´`’ʼ·-(İıßŀŉ½ΣσςΩ字\u00a0\u00ad\u0085\u0000\t\n",
  ..."\u0300\u0301\u0307\u0308\u0323\u0327\u0338\u0345\u034f\u20dd\ufe0f",
  ..."\u1680\u2003\u200b\u200d\u2028\u202f\u3000\ufeff＆ﬁ가\ud83d",
  "😀",
  "the ",
  "The ",
  "a ",
  "an ",
  " the",
  "ΑΣ",
];

test("every unit of the table folds as before: alone, repeated and beside each neighbour", () => {
  // Past the table's end too, so a moved limit stays covered.
  for (let unit = 0; unit < 0x260; unit++) {
    const char = String.fromCharCode(unit);
    for (const text of [char, char + char, `the ${char}`, `${char}the x`, `a${char}b`])
      assertUnchanged(text);
    for (const next of NEIGHBOURS) {
      assertUnchanged(char + next);
      assertUnchanged(next + char);
      assertUnchanged(`a${char}${next}b`);
      assertUnchanged(`${next} ${char} ${next}`);
    }
  }
});

/** Repeatable pseudo-random integers below [limit]. */
const seededRandom = (seed: number) => {
  let state = seed;
  return (limit: number): number => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return Math.floor((state / 2 ** 32) * limit);
  };
};

const randomName = (random: (limit: number) => number): string => {
  let name = "";
  for (let length = random(10); length > 0; length--) {
    const kind = random(8);
    name +=
      kind < 4
        ? String.fromCharCode(32 + random(95))
        : kind < 6
          ? String.fromCharCode(random(0x250))
          : kind < 7
            ? NEIGHBOURS[random(NEIGHBOURS.length)]!
            : String.fromCharCode(random(0x10000));
  }
  return name;
};

test("random names fold as before", () => {
  const random = seededRandom(2694);
  for (let i = 0; i < 40_000; i++) assertUnchanged(randomName(random));
});

test("names fold as people read them", () => {
  assert.equal(foldAccentsAndCase("  Paraŀlel \u00a0 Straße "), "paral·lel strasse");
  assert.equal(artistPhotoName("Paraŀ"), "paral");
  assert.equal(artistPhotoName("The Simon&Garfunkel"), "simon and garfunkel");
  assert.equal(artistPhotoName("&"), "and");
  assert.equal(artistPhotoName("The"), "the");
  assert.equal(normalizeSearchText("Don´t Stop½"), "dont stop1 2");
  assert.equal(sortKey("(The) Émilie"), "the) emilie");
  assert.equal(sortKey("The 1975"), "~1975");
});

test("a playlist sorts by each name in the order it had, both ways", () => {
  const random = seededRandom(7);
  // Few distinct names, so equal keys (which keep Custom order) are common.
  const names = Array.from({ length: 150 }, () => randomName(random));
  const entries = Array.from({ length: 1000 }, (_, id) => ({
    id,
    title: names[random(150)]!,
    artist: names[random(150)]!,
    album: names[random(150)]!,
    addedAt: random(100),
  }));
  for (const descending of [false, true]) {
    const direction = descending ? -1 : 1;
    for (const key of ["title", "artist", "album"] as const)
      assert.deepEqual(
        sortPlaylistSongs(entries, { key, descending }),
        [...entries].sort(
          (a, b) => direction * compareStrings(oldSortKey(a[key]), oldSortKey(b[key])),
        ),
      );
    assert.deepEqual(
      sortPlaylistSongs(entries, { key: "added", descending }),
      [...entries].sort((a, b) => direction * (a.addedAt - b.addedAt)),
    );
  }
});

test("sorting a playlist reads each name once", () => {
  let reads = 0;
  const entries = Array.from({ length: 50 }, (_, i) => ({
    get title() {
      reads++;
      return `Song ${(i * 17) % 50}`;
    },
    artist: "Artist",
    album: "Album",
    addedAt: i,
  }));
  sortPlaylistSongs(entries, { key: "title", descending: false });
  assert.equal(reads, 50);
});
