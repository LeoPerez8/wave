import assert from "node:assert/strict";
import { test } from "node:test";
import { catalogueOf } from "@wave/core";
import { magicLines } from "./magicLines.ts";

test("the opening picks get playful, localized lines with a fresh draw before any repeats", () => {
  for (const language of ["en", "pt-BR"] as const) {
    const text = catalogueOf(language).playbackText;
    const draw = magicLines(text, "search", "Caramel", "Sleep Token", () => 0);
    const first = Array.from({ length: 5 }, draw);
    assert.equal(new Set(first).size, 5);
    assert.match(first.join(" "), /Caramel/);
    assert.match(first.join(" "), /Sleep Token/);
    assert.match(first.join(" "), language === "en" ? /five/ : /cinco/);
    assert.notEqual(draw(), first.at(-1));
  }
});

test("refinement with no usable names rotates generic lines, even across a deck boundary", () => {
  for (const language of ["en", "pt-BR"] as const) {
    const text = catalogueOf(language).playbackText;
    let next = 0;
    const draw = magicLines(text, "refining", "", "", () => next);
    const first = Array.from({ length: 8 }, draw);
    assert.equal(new Set(first).size, 8);
    assert.match(first.join(" "), language === "en" ? /lineup/ : /escalação/);
    next = 0.999;
    assert.notEqual(draw(), first.at(-1));
  }
});
