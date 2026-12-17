import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  extendSelection,
  selectionOf,
  selectionRange,
  selectionRangeLine,
  type SelectionRange,
} from "./index.ts";

const same = (key: string) => key;
const list = ["a", "b", "c", "d", "e", "f"];
const keysOf = (range: SelectionRange<string>) => (range.ok ? range.keys : null);

describe("Select to Here", () => {
  test("covers the rows from the last checked one to the target, both included", () => {
    const range = selectionRange(selectionOf(["b"]), list, same, "e");
    assert.deepEqual(keysOf(range), ["b", "c", "d", "e"]);
    assert.equal(range.ok && range.adds, 3);
  });

  test("works upwards, from the anchor to the target", () => {
    assert.deepEqual(keysOf(selectionRange(selectionOf(["e"]), list, same, "b")), [
      "e",
      "d",
      "c",
      "b",
    ]);
  });

  test("starts from the most recently checked key", () => {
    assert.deepEqual(keysOf(selectionRange(selectionOf(["a", "e"]), list, same, "c")), [
      "e",
      "d",
      "c",
    ]);
  });

  test("a search hiding the last checked starts from the one before it the list shows", () => {
    const shown = ["a", "c", "e"];
    assert.deepEqual(keysOf(selectionRange(selectionOf(["a", "d"]), shown, same, "e")), [
      "a",
      "c",
      "e",
    ]);
  });

  test("with no checked row shown there is nowhere to start", () => {
    const range = selectionRange(selectionOf(["b"]), ["a", "c"], same, "c");
    assert.deepEqual(range, { ok: false, blocked: "noAnchor" });
  });

  test("rows that can't be checked stay out and are counted", () => {
    const range = selectionRange(selectionOf(["a"]), list, same, "e", (key) => key !== "c");
    assert.deepEqual(keysOf(range), ["a", "b", "d", "e"]);
    assert.equal(range.ok && range.skipped, 1);
  });

  test("nothing new between them blocks it; the anchor itself does nothing", () => {
    assert.deepEqual(selectionRange(selectionOf(["a", "b", "c"]), list, same, "a"), {
      ok: false,
      blocked: "nothingNew",
      anchor: "c",
    });
    assert.deepEqual(selectionRange(selectionOf(["c"]), list, same, "c"), {
      ok: false,
      blocked: "same",
      anchor: "c",
    });
  });

  test("only adds, and the target becomes the newest checked", () => {
    const selection = extendSelection(selectionOf(["f", "a", "c"]), ["c", "d", "e"]);
    assert.deepEqual([...selection.keys], ["f", "a", "c", "d", "e"]);
    const back = extendSelection(selectionOf(["a", "e"]), ["e", "d", "c", "b", "a"]);
    assert.deepEqual([...back.keys], ["e", "d", "c", "b", "a"]);
  });

  test("its line names both ends and the count, or the search, or why it can't", () => {
    const range = selectionRange(selectionOf(["a"]), list, same, "e", (key) => key !== "c");
    const names = { from: "Sina", to: "Meu Bem Querer" };
    assert.deepEqual(selectionRangeLine(range, names, "track", false, "pt-BR"), {
      line: "De Sina até Meu Bem Querer · 4 músicas · 1 indisponível fica de fora",
      enabled: true,
    });
    assert.equal(
      selectionRangeLine(range, names, "track", true, "en")?.line,
      "4 songs in this search · 1 unavailable left out",
    );
    assert.equal(
      selectionRangeLine(range, names, "album", false, "en")?.line,
      "From Sina to Meu Bem Querer · 4 albums · 1 unavailable left out",
    );
    assert.deepEqual(
      selectionRangeLine({ ok: false, blocked: "nothingNew" }, names, "track", false, "pt-BR"),
      { line: "Todas entre elas já estão selecionadas", enabled: false },
    );
    assert.equal(
      selectionRangeLine({ ok: false, blocked: "same" }, names, "track", false, "en"),
      null,
    );
  });
});
