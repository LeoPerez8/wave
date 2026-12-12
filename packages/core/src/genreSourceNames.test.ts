import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  GENRE_FAMILIES,
  GENRE_NAMES_WITHOUT_CLAIM,
  catalogueOf,
  decideGenre,
  genreFamily,
  genreFamilyName,
  genreStyle,
  sourceGenreLabels,
  type BrazilianFunkSignals,
  type GenreClaim,
} from "./index.ts";

const familyOf = (name: string) => genreFamily(name)?.name;

/** A strict Apple match's claim of [names], as Wave reads them. */
const apple = (names: readonly string[]): GenreClaim => ({
  source: "apple",
  origin: "apple",
  version: "1",
  rights: "terms",
  scope: "recording",
  reliable: true,
  genres: sourceGenreLabels(names).genres,
});

/** [names] with [signals], as the families of their labels and hints. */
const funk = (names: readonly string[], signals?: BrazilianFunkSignals) => {
  const { genres, hints } = sourceGenreLabels(names, signals);
  return { genres: genres.map(familyOf), hints: hints.map(familyOf) };
};

describe("source genre names", () => {
  test("the stores' Portuguese and English names land in Wave's families", () => {
    const groups: Record<string, readonly string[]> = {
      Electronic: ["Ambiente", "Eletrônica", "Eletronica", "Break", "Techno/House", "Dance"],
      Rock: ["Alternativo", "New wave", "Hard rock", "Indie Rock", "Soft Rock", "Grunge"],
      Soundtrack: [
        "Trilha sonora",
        "Trilha sonora de TV",
        "Trilhas de filmes",
        "Filmes",
        "Games",
        "Filmes/Games",
      ],
      Latin: [
        "Música Latina",
        "Música latina urbana",
        "Pop em espanhol",
        "Rap latino",
        "Pop Latino",
      ],
      Pop: ["Pop internacional", "K-pop", "J-pop", "Indie pop"],
      "R&B": ["R&B contemporâneo", "R&B/soul", "Soul & Funk"],
      Country: ["Country tradicional"],
      Folk: ["Cantores/Compositores", "Singer/Songwriter", "Singer & Songwriter"],
      "Hip-Hop": ["Hip-Hop/Rap", "Rap/Hip Hop", "Rap", "Hip-hop"],
      Reggae: ["Dub"],
    };
    for (const [family, names] of Object.entries(groups))
      for (const name of names) {
        const { genres } = sourceGenreLabels([name]);
        assert.ok(genres.length > 0, name);
        for (const genre of genres) assert.equal(familyOf(genre), family, name);
      }
  });

  test("specific names keep their style; a family name implies none", () => {
    assert.equal(
      genreStyle(sourceGenreLabels(["Hard rock"]).genres[0]!)?.name,
      "Hard rock / grunge",
    );
    assert.equal(
      genreStyle(sourceGenreLabels(["Cantores/Compositores"]).genres[0]!)?.name,
      "Soft / acoustic",
    );
    for (const name of ["Alternativo", "New wave", "Rock", "Metal", "Cantores e Compositores"])
      for (const genre of sourceGenreLabels([name]).genres)
        assert.equal(genreStyle(genre), null, name);
  });

  test("names that claim nothing are dropped, whatever their case or accents", () => {
    assert.deepEqual(
      [...GENRE_NAMES_WITHOUT_CLAIM],
      [
        "Brasileira",
        "Música do mundo",
        "Música asiática",
        "Ligeira",
        "Natal",
        "New Age",
        "Relaxamento",
        "Infantil",
      ],
    );
    for (const name of [...GENRE_NAMES_WITHOUT_CLAIM, "MUSICA DO MUNDO", "musica asiatica"])
      assert.deepEqual(sourceGenreLabels([name]), { genres: [], hints: [] }, name);
    assert.deepEqual(sourceGenreLabels(["Brasileira", "Rock"]).genres, ["Rock"]);
  });

  test("a dropped name confirms nothing, and the other evidence decides", () => {
    const artist: GenreClaim = {
      source: "deezer",
      origin: "deezer",
      version: "1",
      rights: "terms",
      scope: "artist",
      genres: ["Rock"],
    };
    const ligeira = decideGenre({ claims: [apple(["Ligeira"]), artist] });
    assert.equal(ligeira.outcome, "provisional");
    assert.deepEqual(ligeira.genres, ["Rock"]);
    const eletronica = decideGenre({ claims: [apple(["Ambiente", "Eletrônica"])] });
    assert.equal(eletronica.outcome, "confirmed");
    assert.equal(familyOf(eletronica.genres[0]!), "Electronic");
  });

  test("Brazilian genres are families of their own, named in both languages", () => {
    const groups: Record<string, readonly string[]> = {
      MPB: ["MPB", "Música Popular Brasileira"],
      "Samba & Pagode": ["Samba", "Pagode", "Samba/Pagode", "samba de raiz"],
      Sertanejo: ["Sertanejo", "Sertanejo Universitário", "sertanejo universitario"],
      "Forró & Axé": ["Forró", "Forro", "Axé", "Axé/Forró", "Piseiro"],
    };
    const keys = new Set<string>();
    for (const [family, names] of Object.entries(groups)) {
      for (const name of names) {
        const { genres } = sourceGenreLabels([name]);
        assert.deepEqual(genres.map(familyOf), [family], name);
      }
      keys.add(genreFamily(family)!.key);
    }
    assert.equal(keys.size, 4);
    for (const key of keys)
      assert.ok(
        GENRE_FAMILIES.some((family) => family.key === key),
        key,
      );
    for (const other of ["Pop", "Folk", "Country", "Brazilian Funk", "Jazz"])
      assert.ok(!keys.has(genreFamily(other)!.key), other);
    const en = catalogueOf("en");
    const pt = catalogueOf("pt-BR");
    assert.deepEqual(
      Object.keys(groups).map((family) => genreFamilyName(family, en)),
      ["MPB", "Samba & Pagode", "Sertanejo", "Forró & Axé"],
    );
    assert.deepEqual(
      Object.keys(groups).map((family) => genreFamilyName(family, pt)),
      ["MPB", "Samba e Pagode", "Sertanejo", "Forró e Axé"],
    );
    assert.equal(genreFamilyName("Brazilian Funk", pt), "Funk Brasileiro");
    assert.equal(genreFamilyName("Rock", pt), "Rock");
  });
});

describe("Brazilian funk from source names", () => {
  test("a funk name with an MC credit and a second signal is Brazilian funk", () => {
    for (const name of ["Soul & Funk", "Funk", "Brasileira"]) {
      assert.deepEqual(
        funk([name], { artists: ["MC Teste"], artistLean: true }),
        { genres: ["Brazilian Funk"], hints: [] },
        name,
      );
      assert.deepEqual(
        funk([name], { artists: ["Mc Teste", "DJ Outro"], otherSource: true }),
        { genres: ["Brazilian Funk"], hints: [] },
        name,
      );
    }
    assert.deepEqual(
      funk(["Soul & Funk"], { artists: ["Teste"], artistLean: true, otherSource: true }),
      {
        genres: ["Brazilian Funk"],
        hints: [],
      },
    );
    assert.deepEqual(funk(["Baile Funk"], { artists: ["DJ Teste"] }), {
      genres: ["Brazilian Funk"],
      hints: [],
    });
  });

  test("with one signal it stays a hint, and never becomes R&B", () => {
    assert.deepEqual(funk(["Soul & Funk"], { artists: ["MC Teste"] }), {
      genres: [],
      hints: ["Brazilian Funk"],
    });
    assert.deepEqual(funk(["Funk"], { artists: ["Teste"], artistLean: true }), {
      genres: [],
      hints: ["Brazilian Funk"],
    });
    assert.deepEqual(funk(["Brasileira"], { artists: ["Mc Teste"] }), {
      genres: [],
      hints: ["Brazilian Funk"],
    });
    assert.deepEqual(funk(["Baile Funk"]), { genres: [], hints: ["Brazilian Funk"] });
  });

  test("a hint gives way to another name's genre", () => {
    assert.deepEqual(funk(["Brasileira", "Sertanejo"], { artists: ["MC Teste"] }), {
      genres: ["Sertanejo"],
      hints: [],
    });
  });

  test("without a signal Soul & Funk and Funk stay R&B, and Brasileira claims nothing", () => {
    assert.deepEqual(funk(["Soul & Funk"], { artists: ["Teste"] }), { genres: ["R&B"], hints: [] });
    assert.deepEqual(funk(["Funk"]), { genres: ["R&B"], hints: [] });
    assert.deepEqual(funk(["Brasileira"], { artists: ["Teste"] }), { genres: [], hints: [] });
  });

  test("an MC credit alone doesn't touch other names", () => {
    assert.deepEqual(funk(["Rock"], { artists: ["MC Teste"], artistLean: true }), {
      genres: ["Rock"],
      hints: [],
    });
  });
});
