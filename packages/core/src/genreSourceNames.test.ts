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
  test("a name that is Brazilian funk outright confirms it, whatever the credit", () => {
    for (const name of ["Baile Funk", "Funk Carioca", "Funk Brasileiro", "Funk Mandelão"]) {
      assert.deepEqual(funk([name]), { genres: ["Brazilian Funk"], hints: [] }, name);
      assert.deepEqual(
        funk([name], { artists: ["Teste"] }),
        { genres: ["Brazilian Funk"], hints: [] },
        name,
      );
    }
  });

  test("an ambiguous funk name is Brazilian funk with a second signal, with or without an MC credit", () => {
    for (const name of ["Soul & Funk", "Funk"]) {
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
      assert.deepEqual(
        funk([name], { artists: ["Teste"], artistLean: true }),
        { genres: ["Brazilian Funk"], hints: [] },
        name,
      );
    }
  });

  test("an ambiguous funk name and an MC credit without a second signal stay a hint, never R&B", () => {
    for (const name of ["Soul & Funk", "Funk"])
      assert.deepEqual(
        funk([name], { artists: ["MC Teste", "DJ Outro"] }),
        { genres: [], hints: ["Brazilian Funk"] },
        name,
      );
  });

  test("an ambiguous funk name beside an outright one is Brazilian funk", () => {
    assert.deepEqual(funk(["Soul & Funk", "Funk Carioca"]), {
      genres: ["Brazilian Funk", "Brazilian Funk"],
      hints: [],
    });
  });

  test("Brasileira claims nothing, whatever the signals", () => {
    assert.deepEqual(funk(["Brasileira"], { artists: ["MC Teste"], artistLean: true }), {
      genres: [],
      hints: [],
    });
  });

  test("a hint gives way to another name's genre", () => {
    assert.deepEqual(funk(["Funk", "Sertanejo"], { artists: ["MC Teste"] }), {
      genres: ["Sertanejo"],
      hints: [],
    });
  });

  test("without a signal Soul & Funk and Funk stay R&B", () => {
    assert.deepEqual(funk(["Soul & Funk"], { artists: ["Teste"] }), { genres: ["R&B"], hints: [] });
    assert.deepEqual(funk(["Funk"]), { genres: ["R&B"], hints: [] });
  });

  test("an MC credit alone doesn't touch other names", () => {
    assert.deepEqual(funk(["Rock"], { artists: ["MC Teste"], artistLean: true }), {
      genres: ["Rock"],
      hints: [],
    });
  });
});
