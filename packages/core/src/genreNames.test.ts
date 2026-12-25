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

test("every other genre stays as written, a listener's Noise tag too", () => {
  for (const name of ["Noise", "Rock", "Brazilian Funk"]) {
    assert.deepEqual(shownGenre(genre(name), catalogueOf("pt-BR")), genre(name));
    assert.deepEqual(genreSearchNames(name), []);
  }
});
