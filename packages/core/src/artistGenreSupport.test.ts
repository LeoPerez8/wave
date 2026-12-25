import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { artistSupportsGenre } from "./index.ts";

const times = (count: number, label: string) => Array.from({ length: count }, () => label);

describe("A genre label the artist supports", () => {
  test("a specific label none of the artist's other songs carry is refused", () => {
    const pop = ["Synthpop", "Pop", "R&B", "R&B", "Synthpop", "R&B", "Pop", "Pop"];
    assert.equal(artistSupportsGenre("Melodic Death Metal", pop), false);
    assert.equal(artistSupportsGenre("Nu Metal", []), false);
  });

  test("two other songs with the label or one of its family support it, one doesn't", () => {
    assert.equal(artistSupportsGenre("Nu Metal", ["Nu Metal", "Nu Metal"]), true);
    assert.equal(artistSupportsGenre("Nu Metal", ["Metal", "Heavy Metal"]), true);
    assert.equal(artistSupportsGenre("Nu Metal", ["Nu Metal"]), false);
    assert.equal(artistSupportsGenre("Nu Metal", ["Nu Metal", "Pop"]), false);
  });

  test("the supporting songs are at least 20% of the artist's other songs", () => {
    assert.equal(
      artistSupportsGenre("Nu Metal", [...times(2, "Nu Metal"), ...times(8, "Pop")]),
      true,
    );
    assert.equal(
      artistSupportsGenre("Nu Metal", [...times(2, "Nu Metal"), ...times(9, "Pop")]),
      false,
    );
  });

  test("the artist's known genres support a label or its family without other songs", () => {
    assert.equal(artistSupportsGenre("Nu Metal", [], ["nu metal"]), true);
    assert.equal(artistSupportsGenre("Nu Metal", times(9, "Pop"), ["pop", "heavy metal"]), true);
    assert.equal(artistSupportsGenre("Melodic Death Metal", [], ["pop", "R&B"]), false);
    assert.equal(artistSupportsGenre("House", [], ["Pop/Techno"]), true);
  });

  test("a broad label needs no support", () => {
    for (const label of ["Rock", "Metal", "Hip-Hop", "Pop", "Alternative", "Indie", "Dance"])
      assert.equal(artistSupportsGenre(label, times(9, "Jazz")), true, label);
  });

  test("a family's name that says a style needs support like any other", () => {
    for (const label of ["Reggae", "Jazz", "Blues", "Country"]) {
      assert.equal(artistSupportsGenre(label, times(9, "Pop")), false, label);
      assert.equal(artistSupportsGenre(label, times(2, label)), true, label);
    }
  });

  test("a specific label outside the family table is supported only by itself", () => {
    assert.equal(artistSupportsGenre("Dark Ambient", times(9, "Pop")), false);
    assert.equal(artistSupportsGenre("Dark Ambient", times(2, "Dark Ambient")), true);
  });
});
