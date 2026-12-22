/// <reference types="node" />
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { MONOGRAM_VARIANTS, monogramVariant } from "./monogramType.ts";

test("a menu's 40dp circle takes Body and a list row's 48dp one Title 3", () => {
  assert.equal(monogramVariant(40), "body");
  assert.equal(monogramVariant(48), "title3");
});

test("DJ's 52dp mark takes a step up, not Body", () => {
  assert.equal(monogramVariant(52), "title3");
});

test("a tile or a page head takes Title 1, never more", () => {
  assert.equal(monogramVariant(152), "title1");
  assert.equal(monogramVariant(216), "title1");
  assert.equal(monogramVariant(1000), "title1");
});

test("a circle smaller than a row's still takes Body", () => {
  assert.equal(monogramVariant(20), "body");
});

test("the table's sizes are global.css's tokens", () => {
  const css = readFileSync(new URL("../../global.css", import.meta.url), "utf8");
  for (const { variant, px } of MONOGRAM_VARIANTS) {
    const match = new RegExp(String.raw`--text-${variant}: (\d+)px;`).exec(css);
    assert.equal(Number(match?.[1]), px, variant);
  }
});
