import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  createThemeColourBook,
  DEFAULT_THEME,
  RECAP_COLOURS,
  THEME_COLOUR_NAMES,
} from "./index.ts";

describe("THEME_COLOUR_NAMES", () => {
  it("names every scheme token, every Recap colour and the Recap ink, once each", () => {
    const expected = [
      ...Object.keys(DEFAULT_THEME.light),
      ...Object.keys(RECAP_COLOURS).map((name) => `recap-${name}`),
      "on-recap",
    ];
    assert.deepEqual([...THEME_COLOUR_NAMES].sort(), [...expected].sort());
    assert.equal(new Set(THEME_COLOUR_NAMES).size, THEME_COLOUR_NAMES.length);
    assert.deepEqual(
      Object.keys(DEFAULT_THEME.dark).sort(),
      Object.keys(DEFAULT_THEME.light).sort(),
    );
  });
});

describe("createThemeColourBook", () => {
  it("releases old colour tuples after 64 other combinations", () => {
    const book = createThemeColourBook(["accent", "fill"]);
    const oldest = book.colours(["fill"]);
    for (let i = 1; i <= 64; i++) book.colours(Array<string>(i).fill("accent"));
    assert.notEqual(book.colours(["fill"]), oldest);
  });

  it("reads the CSS variables of its names, in their order", () => {
    const book = createThemeColourBook(["accent", "fill"]);
    assert.deepEqual(book.variables, ["--color-accent", "--color-fill"]);
  });

  it("answers transparent for every name until a source publishes", () => {
    const book = createThemeColourBook(["accent", "fill"]);
    assert.deepEqual(book.colours(["accent", "fill"]), ["transparent", "transparent"]);
    assert.equal(book.revision, 0);
  });

  it("answers the published colours in the asked order, repeats included", () => {
    const book = createThemeColourBook(["accent", "fill", "tertiary"]);
    assert.equal(book.publish(["#14b7a6", "#222222", "#555555"]), true);
    assert.deepEqual(book.colours(["tertiary", "accent", "accent"]), [
      "#555555",
      "#14b7a6",
      "#14b7a6",
    ]);
    assert.deepEqual(book.colours([]), []);
  });

  it("answers transparent for a value that isn't a colour string, and for a name it doesn't keep", () => {
    const book = createThemeColourBook(["accent", "fill"]);
    book.publish([undefined, 42]);
    assert.deepEqual(book.colours(["accent", "fill", "highlight"]), [
      "transparent",
      "transparent",
      "transparent",
    ]);
  });

  it("moves its revision only when a colour changes", () => {
    const book = createThemeColourBook(["accent", "fill"]);
    book.publish(["#14b7a6", "#222222"]);
    const first = book.revision;
    assert.equal(book.publish(["#14b7a6", "#222222"]), false);
    assert.equal(book.revision, first);
    assert.equal(book.publish(["#11695f", "#222222"]), true);
    assert.ok(book.revision > first);
    assert.deepEqual(book.colours(["accent"]), ["#11695f"]);
  });

  it("hands back the same answer for the same names while nothing changed", () => {
    const book = createThemeColourBook(["accent", "fill"]);
    book.publish(["#14b7a6", "#222222"]);
    const answer = book.colours(["fill", "accent"]);
    assert.equal(book.colours(["fill", "accent"]), answer);
    book.publish(["#14b7a6", "#222222"]);
    assert.equal(book.colours(["fill", "accent"]), answer);
    book.publish(["#14b7a6", "#333333"]);
    assert.notEqual(book.colours(["fill", "accent"]), answer);
    assert.deepEqual(book.colours(["fill", "accent"]), ["#333333", "#14b7a6"]);
  });
});
