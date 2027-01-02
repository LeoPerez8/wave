import { startOpening, updateOpening } from "../playback/magicOpeningStatus.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { catalogueOf, GENRE_FAMILIES } from "@wave/core";
import { needsMagicDots, magicLines, createMagicLines } from "./magicLines.ts";

test("the opening picks get playful, localized lines with a fresh draw before any repeats", () => {
  for (const language of ["en", "pt-BR"] as const) {
    const text = catalogueOf(language).playbackText;
    const draw = magicLines(text, "search", "Caramel", "Sleep Token", () => 0);
    const first = Array.from({ length: 5 }, draw);
    assert.equal(new Set(first).size, 5);
    assert.match(first.join(" "), /Caramel/);
    assert.match(first.join(" "), /Sleep Token/);
    assert.ok(
      first.includes(
        language === "en" ? "Getting the opening act together" : "Montando o show de abertura",
      ),
    );
    assert.notEqual(draw(), first.at(-1));
  }
});

test("refinement with no usable names rotates generic lines, even across a deck boundary", () => {
  for (const language of ["en", "pt-BR"] as const) {
    const text = catalogueOf(language).playbackText;
    let next = 0;
    const draw = magicLines(text, "refining", "", "", () => next);
    const first = Array.from({ length: 7 }, draw);
    assert.equal(new Set(first).size, 7);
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

test("every family has matching joke slots and lengths across languages", () => {
  const en = catalogueOf("en").playbackText.magicBanter;
  const pt = catalogueOf("pt-BR").playbackText.magicBanter;
  assert.equal(en.gatecrashers.length, pt.gatecrashers.length);
  for (const { key } of GENRE_FAMILIES) {
    assert.deepEqual(
      en.families[key]!.jokes.map((joke) => joke.length),
      pt.families[key]!.jokes.map((joke) => joke.length),
      key,
    );
  }
});

test("switching language translates the current joke and keeps its history across openings", () => {
  const en = catalogueOf("en").playbackText;
  const pt = catalogueOf("pt-BR").playbackText;
  const token = {};
  const book = createMagicLines(() => 0);
  const draw = book.forOpening(token, en, "", "");
  draw.next("search");
  assert.equal(draw.next("search", "metal"), "Trying to read the band name");
  const translated = book.forOpening(token, pt, "", "");
  assert.equal(translated.current("refining"), "Tentando entender o nome da banda");
  assert.equal(translated.next("refining"), "Ampliando o logotipo");
  assert.equal(translated.next("refining"), "Desisto.");
  assert.equal(translated.next("refining", "rock"), pt.magicBanter.families.rock!.lines[0]);
  const fresh = book.forOpening({}, pt, "", "");
  fresh.next("search");
  assert.equal(fresh.next("search", "metal"), "Barrando uns penetras");
  const next = book.forOpening({}, en, "", "");
  next.next("search");
  assert.equal(next.next("search"), en.magicSearchLines.act(""));
});

test("translating the opener leaves the sequence roll for the next tick", () => {
  const book = createMagicLines(() => 0);
  const token = {};
  book.forOpening(token, catalogueOf("en").playbackText, "", "").current("search", "rock");
  const pt = catalogueOf("pt-BR").playbackText;
  const draw = book.forOpening(token, pt, "", "");
  assert.equal(draw.current("search", "rock"), pt.magicBanter.families.rock!.lines[0]);
  assert.equal(draw.next("refining", "rock"), "Procurando o baixista");
});

test("both phases rotate title lines and keep complete fallbacks for blank titles and artists", () => {
  for (const language of ["en", "pt-BR"] as const) {
    const text = catalogueOf(language).playbackText;
    for (const phase of ["search", "refining"] as const) {
      const draw = magicLines(text, phase, "Caramel", "", () => 0);
      const lines = Array.from({ length: 10 }, draw);
      assert.equal(new Set(lines.filter((line) => line.includes("Caramel"))).size, 3);
    }
    const en = language === "en";
    const search = magicLines(text, "search", " ", "  ", () => 0);
    assert.equal(search(), en ? "Catching the mood" : "Pegando o clima da fila");
    assert.equal(search(), en ? "Seeing who belongs on the bill" : "Vendo quem combina com a fila");
    const refining = magicLines(text, "refining", " ", "  ", () => 0);
    assert.equal(refining(), en ? "Finding a good mix" : "Procurando uma boa mistura");
    assert.equal(refining(), en ? "Putting the lineup together" : "Montando a escalação do show");
  }
});

test("the universal pool only asks who an artist follows when a name is present", () => {
  for (const language of ["en", "pt-BR"] as const) {
    const text = catalogueOf(language).playbackText;
    const pool = (artist: string, size: number) => {
      const draw = createMagicLines(() => 0.9).forOpening({}, text, "", artist);
      return new Set(Array.from({ length: size }, () => draw.next("search")));
    };
    const universal = text.magicBanter.universal;
    assert.deepEqual(pool("  ", universal.length), new Set(universal));
    const follows =
      language === "en"
        ? "Trying to find out who Sleep Token follows"
        : "Tentando descobrir quem o Sleep Token segue";
    assert.ok(pool(" Sleep Token ", universal.length + 1).has(follows), follows);
    if (language === "pt-BR") {
      const named = [
        ["Os Paralamas do Sucesso", "Tentando descobrir quem Os Paralamas do Sucesso segue"],
        ["The Weeknd", "Tentando descobrir quem The Weeknd segue"],
      ] as const;
      for (const [artist, line] of named)
        assert.ok(pool(artist, universal.length + 1).has(line), line);
    }
  }
});

test("backstage favorites stay in rotation without literal progress notices", () => {
  for (const language of ["en", "pt-BR"] as const) {
    const text = catalogueOf(language).playbackText;
    const { families, universal } = text.magicBanter;
    const en = language === "en";
    assert.ok(
      families.metal!.lines.includes(
        en ? "Counting the drummer’s pedals" : "Contando quantos pedais o baterista tem",
      ),
    );
    assert.ok(
      universal.includes(
        en ? "Sound engineers have feelings too." : "O técnico de som também tem sentimentos.",
      ),
    );
    const lines = [...universal, ...Object.values(families).flatMap((family) => family.lines)];
    const rejectedLines = en
      ? [
          "The drummer’s out of feet. Two pedals left.",
          "The queue just cut in line.",
          "The wind machine blew the lyrics away.",
        ]
      : [
          "Faltou pé pro baterista. Sobraram dois pedais.",
          "A fila furou a fila.",
          "O ventilador levou a letra junto.",
        ];
    for (const line of rejectedLines) assert.ok(!lines.includes(line), line);
    const generic = [...text.magicSearchLines.generic, ...text.magicRefineLines.generic];
    const rejectedGeneric = en
      ? [
          "Picking the first five songs",
          "Looking for a good follow-up",
          "Fine-tuning the running order",
        ]
      : [
          "Escolhendo as cinco primeiras músicas",
          "Procurando uma boa sequência",
          "Ajustando a ordem das músicas",
        ];
    for (const line of rejectedGeneric) assert.ok(!generic.includes(line), line);
  }
});

test("ordinary draws give family lines 60% and rare singles 5% with or without a family", () => {
  for (const language of ["en", "pt-BR"] as const) {
    const text = catalogueOf(language).playbackText;
    const family = text.magicBanter.families.rock!.lines;
    for (const key of ["rock", undefined]) {
      const lines = Array.from({ length: 100 }, (_, i) =>
        createMagicLines(() => i / 100)
          .forOpening({}, text, "", "")
          .next("search", key),
      );
      assert.equal(lines.filter((line) => family.includes(line)).length, key ? 60 : 0);
      assert.equal(lines.filter((line) => line.includes("…")).length, 5);
    }
  }
});

test("all nine rare singles carry their own ellipsis, including the laughing guest", () => {
  for (const language of ["en", "pt-BR"] as const) {
    const text = catalogueOf(language).playbackText;
    const draw = createMagicLines(() => 0.99).forOpening({}, text, "", "");
    const rare = Array.from({ length: 9 }, () => draw.next("refining", "rock"));
    assert.equal(new Set(rare).size, 9);
    assert.match(rare.join(" "), /Justin Bieber[^…]*… 😂/);
    for (const line of rare) {
      assert.match(line, /^[^…]+…(?: 😂)?$/);
      assert.equal(needsMagicDots(line), false);
    }
  }
  assert.ok(needsMagicDots("Picking songs"));
});

test("a rare draw waits for the punch line", () => {
  const text = catalogueOf("en").playbackText;
  let roll = 0;
  const draw = createMagicLines(() => roll).forOpening({}, text, "", "");
  draw.next("search");
  assert.equal(draw.next("search", "metal"), "Trying to read the band name");
  roll = 0.99;
  assert.equal(draw.next("refining"), "Zooming in on the logo");
  assert.equal(draw.next("refining"), "I give up.");
  assert.match(draw.next("refining"), /…/);
});
