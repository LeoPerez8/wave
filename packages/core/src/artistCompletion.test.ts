import assert from "node:assert/strict";
import { test } from "node:test";

import { likeliestArtist, restOfName } from "./index.ts";

const artist = (name: string, trackCount = 1) => ({ name, trackCount });

test("the rest of a name follows what is typed, case and accents aside", () => {
  assert.equal(restOfName("lin", "Linkin Park"), "kin Park");
  assert.equal(restOfName("LINKIN ", "Linkin Park"), "Park");
  assert.equal(restOfName("beyonce", "Beyoncé Live"), " Live");
  assert.equal(restOfName("Émi", "Emilie"), "lie");
  // A name stored with its accents apart still splits between letters.
  assert.equal(restOfName("beyonce", "Beyonce\u0301 Live"), " Live");
});

test("nothing is offered for another name, a whole one, no text, or a right-to-left name", () => {
  assert.equal(restOfName("park", "Linkin Park"), null);
  assert.equal(restOfName(" lin", "Linkin Park"), null);
  assert.equal(restOfName("linkin park", "Linkin Park"), null);
  assert.equal(restOfName("  ", "Linkin Park"), null);
  assert.equal(restOfName("פ", "פיירוז"), null);
});

test("the likeliest artist is the one with the most songs", () => {
  const found = [artist("Lily", 2), artist("Linkin Park", 40), artist("Kali Uchis", 90)];
  assert.equal(likeliestArtist("li", found), "Linkin Park");
  assert.equal(likeliestArtist("lil", found), "Lily");
  assert.equal(likeliestArtist("x", found), null);
});

test("a whole name typed isn't pushed on to a longer one, and a missing tag is no artist", () => {
  assert.equal(likeliestArtist("air", [artist("Air Supply", 9), artist("Air")]), null);
  assert.equal(likeliestArtist("unk", [artist("Unknown Artist", 9)]), null);
});
