import { startOpening, updateOpening } from "../playback/magicOpeningStatus.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { catalogueOf, GENRE_FAMILIES } from "@wave/core";
import { magicLines, createMagicLines } from "./magicLines.ts";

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

test("each curated family has localized backstage material and gets first choice", () => {
  for (const language of ["en", "pt-BR"] as const) {
    const text = catalogueOf(language).playbackText;
    for (const { key } of GENRE_FAMILIES) {
      const lines = createMagicLines(() => 0.5);
      const draw = lines.forOpening({}, text, "Caramel", "Sleep Token");
      const family = text.magicBanter.families[key]!;
      assert.ok(family.lines.length >= 5);
      assert.ok(family.lines.includes(draw.next("search", key)));
      assert.ok(family.lines.includes(draw.next("refining", key)));
    }
  }
});

test("a rare joke keeps its place across phase changes and remounts, once per opening", () => {
  for (const language of ["en", "pt-BR"] as const) {
    const text = catalogueOf(language).playbackText;
    const book = createMagicLines(() => 0);
    const token = {};
    const draw = book.forOpening(token, text, "Caramel", "Sleep Token");
    draw.next("search");
    const joke = text.magicBanter.families.metal!.jokes[0]!;
    assert.equal(draw.next("search", "metal"), joke[0]);
    const reopened = book.forOpening(token, text, "Caramel", "Sleep Token");
    assert.equal(reopened.current("refining", "metal"), joke[0]);
    assert.equal(reopened.next("refining", "rock"), joke[1]);
    assert.equal(reopened.next("refining"), joke[2]);
    for (let i = 0; i < 20; i++) assert.ok(!joke.includes(reopened.next("refining", "metal")));
    const fresh = book.forOpening({}, text, "Caramel", "Sleep Token");
    fresh.next("search", "metal");
    assert.notEqual(fresh.next("search", "metal"), joke[0]);
  }
});

test("cancelling never drains a pending joke into the replacement", () => {
  const text = catalogueOf("pt-BR").playbackText;
  const book = createMagicLines(() => 0);
  const first = book.forOpening({}, text, "", "");
  first.next("search");
  assert.equal(first.next("refining", "classical"), "Aguardando a participação do triângulo");
  const replacement = book.forOpening({}, text, "", "");
  assert.equal(replacement.next("search", "rock"), text.magicBanter.families.rock!.lines[0]);
  assert.equal(replacement.next("refining", "rock"), "Procurando o baixista");
});

test("opening copy follows the strongest known seed family and late stream evidence without replacing the generation", () => {
  const status = startOpening("queue", { rock: 0.35, metal: 0.65 });
  assert.equal(status.family, "metal");
  const none = startOpening("stream", null);
  assert.equal(none.family, undefined);
  const refining = updateOpening(
    none,
    "refining",
    new Map([
      ["made-up", 1],
      ["jazz", 0.6],
      ["rock", 0.4],
    ]),
  );
  assert.equal(refining.family, "jazz");
  assert.equal(refining.generation, none.generation);
  assert.notEqual(refining.generation, status.generation);
  assert.equal(updateOpening(refining, "refining", new Map([["jazz", 1]])), refining);
});
