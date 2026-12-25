import assert from "node:assert/strict";
import { test } from "node:test";

import { NOISE_FAMILY, catalogueOf, genreSearchNames, shownGenre, sortKey } from "./index.ts";

const genre = (name: string) => ({ id: 1, name, sort: sortKey(name) });

test("sleep noise reads and sorts as Noise in the listener's language", () => {
  const noise = genre(NOISE_FAMILY.name);
  assert.deepEqual(shownGenre(noise, catalogueOf("en")), genre("Noise"));
  assert.deepEqual(shownGenre(noise, catalogueOf("pt-BR")), genre("Ruído"));
  assert.deepEqual(genreSearchNames(NOISE_FAMILY.name), ["Noise", "Ruído"]);
});

test("Brazilian funk reads and sorts as Funk Brasileiro in Portuguese, and is found by either name", () => {
  const funk = genre("Brazilian Funk");
  assert.deepEqual(shownGenre(funk, catalogueOf("en")), funk);
  assert.deepEqual(shownGenre(funk, catalogueOf("pt-BR")), genre("Funk Brasileiro"));
  assert.deepEqual(genreSearchNames("Brazilian Funk"), ["Funk Brasileiro"]);
});

test("every other genre stays as written, a listener's Noise tag too", () => {
  for (const name of ["Noise", "Rock", "Funk", "Funk Brasileiro", "Soul & Funk"]) {
    assert.deepEqual(shownGenre(genre(name), catalogueOf("pt-BR")), genre(name));
    assert.deepEqual(genreSearchNames(name), []);
  }
});
