import assert from "node:assert/strict";
import { test } from "node:test";

import { linesOf, textEm } from "./textFit.ts";

test("a word's width is Inter SemiBold's, never under it", () => {
  // Measured from the font: Favorite 3.96 em, Reproduzir 5.33 em, Playlist 3.5 em.
  for (const [word, em] of [
    ["Favorite", 3.96],
    ["Reproduzir", 5.33],
    ["Playlist", 3.5],
  ] as const) {
    assert.ok(textEm(word) >= em, word);
    assert.ok(textEm(word) < em * 1.03, word);
  }
  assert.equal(textEm("Álbum"), textEm("Album"));
  assert.equal(textEm("Un\u00adfavorite"), textEm("Unfavorite"));
});

test("text wraps at spaces, a non-breaking one excepted", () => {
  assert.equal(linesOf("Add to Queue", 100, 12), 1);
  assert.equal(linesOf("Add to Queue", 45, 12), 2);
  assert.equal(linesOf("Add to Queue", 41, 12), 2);
  assert.equal(linesOf("1\u00a0h", 12, 12), Number.POSITIVE_INFINITY);
});

test("a word breaks at a soft hyphen, whose hyphen takes room, and nowhere else", () => {
  assert.equal(linesOf("Remover", 40, 12), Number.POSITIVE_INFINITY);
  assert.equal(linesOf("Remo\u00adver", 40, 12), 2);
  assert.equal(linesOf("Remo\u00adver", textEm("Remo") * 12, 12), Number.POSITIVE_INFINITY);
});
