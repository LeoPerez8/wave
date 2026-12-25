import assert from "node:assert/strict";
import { test } from "node:test";
import { funkGenre } from "./index.ts";

test("a genre's name says Brazilian funk, one of the names stores give it among other music, or neither", () => {
  for (const name of ["Funk Carioca", "baile funk", "Funk Brasileiro", "Brazilian Funk"])
    assert.deepEqual(funkGenre(name), { brazilian: true, ambiguous: false }, name);
  for (const name of ["Soul & Funk", "soul&funk", "Funk", "Soul & Funk; Funk"])
    assert.deepEqual(funkGenre(name), { brazilian: false, ambiguous: true }, name);
  // Deezer's shared album genre leans to neither funk nor rap by itself.
  for (const name of ["Soul", "R&B", "Funk Metal", "Rock", "Rap/Funk Brasileiro"])
    assert.equal(funkGenre(name), null, name);
});

test("soul and funk under one name are ambiguous in any order, however they are joined", () => {
  for (const name of ["Funk / Soul", "Soul/Funk", "Funk & Soul", "Funk and Soul", "Soul e Funk"])
    assert.deepEqual(funkGenre(name), { brazilian: false, ambiguous: true }, name);
  assert.deepEqual(funkGenre("Funk / Soul; Baile Funk"), { brazilian: true, ambiguous: true });
  // A third word, or two genres, is another tag.
  for (const name of ["Funk / Soul / Rap", "Neo Soul & Funk", "Soul; Funk"])
    assert.equal(funkGenre(name), null, name);
});

test("a tag with several genres is ambiguous only when nothing else is in it", () => {
  assert.deepEqual(funkGenre("Funk; Baile Funk"), { brazilian: true, ambiguous: true });
  assert.deepEqual(funkGenre("Rap; Baile Funk"), { brazilian: true, ambiguous: false });
  assert.equal(funkGenre("Funk; Soul"), null);
});
