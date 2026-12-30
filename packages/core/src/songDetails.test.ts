/// <reference types="node" />
import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  GENRE_FAMILIES,
  catalogueOf,
  filedAsFunk,
  genreFamilyName,
  genreProfile,
  songDetailLines,
  strongestFamily,
  type AppLanguage,
  type SongDetailFacts,
  type SongDetailGenre,
} from "./index.ts";

const NOW = new Date(2026, 11, 25, 9).getTime();
const at = (year: number, month: number, day: number, hour = 12) =>
  new Date(year, month - 1, day, hour).getTime();

const sure = (name: string, genreId: number | null = null): SongDetailGenre => ({
  name,
  probable: false,
  genreId,
});
const probable = (name: string, genreId: number | null = null) => ({
  ...sure(name, genreId),
  probable: true,
});

const UNKNOWN: SongDetailFacts = { genres: [], plays: 0, lastPlayedAt: null, releaseDate: null };

/** The card's lines as read: each name with its values, a "›" after what opens something. */
const said = (facts: Partial<SongDetailFacts>, language: AppLanguage = "en") =>
  songDetailLines({ ...UNKNOWN, ...facts }, NOW, language).map(({ label, values }) => [
    label,
    ...values.map(({ text, note, opens }) =>
      [text, note, opens && "›"].filter((part) => part !== null).join(" "),
    ),
  ]);
const lineOf = (facts: Partial<SongDetailFacts>, label: string, language?: AppLanguage) =>
  said(facts, language)
    .find(([name]) => name === label)
    ?.slice(1);

describe("Song Details", () => {
  test("says a song's genres, family, plays, last play and release date, in that order", () => {
    const facts = {
      genres: [sure("Rock", 3), probable("Nu Metal", 8)],
      plays: 1042,
      lastPlayedAt: at(2026, 12, 12),
      releaseDate: "2001-03-12",
    };
    assert.deepEqual(said(facts, "pt-BR"), [
      ["Gênero", "Rock ›", "Nu Metal (provável) ›"],
      ["Família", "Metal (provável)"],
      ["Reproduções", "1.042"],
      ["Última reprodução", "12 de dezembro"],
      ["Lançamento", "12 de março de 2001 ›"],
    ]);
    assert.deepEqual(said(facts), [
      ["Genre", "Rock ›", "Nu Metal (probable) ›"],
      ["Family", "Metal (probable)"],
      ["Plays", "1,042"],
      ["Last played", "December 12"],
      ["Released", "March 12, 2001 ›"],
    ]);
  });

  test("a song Wave knows nothing of says None and Add, with no genre, family or last play", () => {
    assert.deepEqual(said({}), [
      ["Plays", "None"],
      ["Released", "Add ›"],
    ]);
    assert.deepEqual(said({}, "pt-BR"), [
      ["Reproduções", "Nenhuma"],
      ["Lançamento", "Adicionar ›"],
    ]);
  });

  test("each value opens its own page, and a genre without one opens nothing", () => {
    const lines = songDetailLines(
      { ...UNKNOWN, genres: [sure("Rock", 3), probable("Shoegaze")] },
      NOW,
      "en",
    );
    assert.deepEqual(
      lines.flatMap(({ values }) => values.map(({ opens }) => opens)),
      [{ kind: "genre", genreId: 3 }, null, null, { kind: "releaseDate" }],
    );
  });

  test("plays Wave couldn't read are left out, with the last of them", () => {
    assert.deepEqual(said({ plays: null }), [["Released", "Add ›"]]);
    assert.deepEqual(said({ plays: null, lastPlayedAt: at(2026, 12, 12) }), [
      ["Released", "Add ›"],
    ]);
  });

  test("a screen reader hears each value with its line's name, probable included", () => {
    const lines = songDetailLines({ ...UNKNOWN, genres: [probable("Trap")] }, NOW, "pt-BR");
    assert.deepEqual(
      lines.flatMap(({ values }) => values.map(({ spoken }) => spoken)),
      [
        "Gênero, Trap (provável)",
        "Família, Hip-Hop (provável)",
        "Reproduções, Nenhuma",
        "Lançamento, Adicionar",
      ],
    );
  });

  test("a family named as one of the genres is left out", () => {
    assert.equal(lineOf({ genres: [sure("Rock")] }, "Family"), undefined);
    assert.equal(lineOf({ genres: [sure("hip hop")] }, "Family"), undefined);
    // An unknown tag is its own family.
    assert.equal(lineOf({ genres: [sure("Chiptune")] }, "Family"), undefined);
  });

  test("Alternative is a family of its own, and Alternative Rock is Rock", () => {
    assert.equal(lineOf({ genres: [sure("Alternative")] }, "Family"), undefined);
    assert.equal(lineOf({ genres: [sure("Alternativo")] }, "Family"), undefined);
    assert.deepEqual(lineOf({ genres: [sure("Alternative Rock")] }, "Family"), ["Rock"]);
  });

  test("a song in two families says both, and one is probable only when no sure genre is in it", () => {
    assert.deepEqual(lineOf({ genres: [sure("Rock/Pop")] }, "Family"), ["Rock", "Pop"]);
    const metal = [sure("Metalcore"), probable("Nu Metal"), probable("Trap")];
    assert.deepEqual(lineOf({ genres: metal }, "Family"), ["Metal", "Hip-Hop (probable)"]);
    assert.deepEqual(lineOf({ genres: metal.toReversed() }, "Family"), [
      "Hip-Hop (probable)",
      "Metal",
    ]);
  });

  test("genres and families Wave translates are in the listener's language", () => {
    assert.deepEqual(lineOf({ genres: [sure("Brazilian Funk")] }, "Gênero", "pt-BR"), [
      "Funk Brasileiro",
    ]);
    assert.equal(lineOf({ genres: [sure("Brazilian Funk")] }, "Família", "pt-BR"), undefined);
    assert.deepEqual(lineOf({ genres: [sure("Funk Carioca")] }, "Família", "pt-BR"), [
      "Funk Brasileiro",
    ]);
    assert.deepEqual(lineOf({ genres: [sure("Funk Carioca")] }, "Family"), ["Brazilian Funk"]);
  });

  test("a family is told apart by its key, whatever language names it", () => {
    const LABELS = { en: ["Genre", "Family"], "pt-BR": ["Gênero", "Família"] } as const;
    for (const language of ["en", "pt-BR"] as const)
      for (const family of GENRE_FAMILIES) {
        const [genre, familyLabel] = LABELS[language];
        const shown = genreFamilyName(family.name, catalogueOf(language));
        // An artist's strongest family stands in for the genre.
        const standIn = [{ ...probable(family.name), standIn: true as const }];
        assert.deepEqual(lineOf({ genres: standIn }, genre, language), [
          `${shown} (${language === "en" ? "probable" : "provável"})`,
        ]);
        assert.equal(lineOf({ genres: standIn }, familyLabel, language), undefined, shown);
        // A file can be tagged with its name in either language.
        for (const tagged of ["en", "pt-BR"] as const) {
          const tag = genreFamilyName(family.name, catalogueOf(tagged));
          assert.equal(lineOf({ genres: [sure(tag)] }, familyLabel, language), undefined, tag);
          assert.equal(
            lineOf({ genres: [sure(tag), probable(family.name)] }, genre, language)?.length,
            1,
            tag,
          );
        }
      }
  });

  test("a file's own tag stays as the Library lists it", () => {
    assert.deepEqual(lineOf({ genres: [sure("Samba & Pagode")] }, "Gênero", "pt-BR"), [
      "Samba & Pagode",
    ]);
  });

  test("the same genre twice is said once, as its first says it", () => {
    assert.deepEqual(lineOf({ genres: [sure("Hip-Hop", 4), probable("Hip Hop")] }, "Genre"), [
      "Hip-Hop ›",
    ]);
  });

  test("a last play is Today, Yesterday, the day and month, then the full date of another year", () => {
    const last = (lastPlayedAt: number, language: AppLanguage = "en") =>
      lineOf(
        { plays: 1, lastPlayedAt },
        language === "en" ? "Last played" : "Última reprodução",
        language,
      )?.[0];
    assert.equal(last(at(2026, 12, 25, 0)), "Today");
    assert.equal(last(at(2026, 12, 24, 23), "pt-BR"), "Ontem");
    assert.equal(last(at(2026, 12, 23)), "December 23");
    assert.equal(last(at(2025, 12, 31)), "December 31, 2025");
    assert.equal(last(at(2025, 12, 31), "pt-BR"), "31 de dezembro de 2025");
  });

  test("an artist's profile gives its strongest family, and nothing when Wave can't name it", () => {
    const profile = (...genres: string[]) =>
      strongestFamily(genreProfile(genres.map((genre) => ({ genre })))!);
    assert.equal(profile("Pop", "Trap", "Rap"), "Hip-Hop");
    assert.equal(profile("Chiptune", "Chiptune", "Pop"), null);
  });
});

describe("a streamed song's genres, filed as the Library files a song's", () => {
  const filed = (known: boolean, ...genres: SongDetailGenre[]) =>
    filedAsFunk(genres, () => known).map(
      ({ name, probable: maybe }) => `${name}${maybe ? "?" : ""}`,
    );

  test("a store's name for either funk gives way to an outright one beside it", () => {
    assert.deepEqual(filed(false, sure("Soul & Funk"), probable("Funk Carioca")), [
      "Funk Carioca?",
    ]);
  });

  test("a known Brazilian funk artist makes it probably Brazilian funk", () => {
    assert.deepEqual(filed(true, sure("Funk"), sure("Pop")), ["Brazilian Funk?", "Pop"]);
    assert.deepEqual(filed(false, sure("Funk"), sure("Pop")), ["Funk", "Pop"]);
  });

  test("any other name stays, and its artist isn't asked about", () => {
    const genres = [sure("Rock")];
    assert.equal(
      filedAsFunk(genres, () => assert.fail("asked")),
      genres,
    );
  });
});
