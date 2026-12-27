import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { catalogueOf } from "./index.ts";

describe("Home's DJ selection count", () => {
  test("uses singular names when the row has no visible names", () => {
    assert.equal(catalogueOf("en").home.djCard.selection([], 1), "1 selection");
    assert.equal(catalogueOf("pt-BR").home.djCard.selection([], 1), "1 seleção");
  });

  test("uses plural names for multiple selections", () => {
    assert.equal(catalogueOf("en").home.djCard.selection([], 2), "2 selections");
    assert.equal(catalogueOf("pt-BR").home.djCard.selection([], 2), "2 seleções");
  });
});

test("the two release mixes have distinct labels and only visible mix rows have refresh labels", () => {
  for (const [language, followed, releases, refresh] of [
    ["en", "Followed artists mix", "New releases mix", "Get new artist mixes"],
    ["pt-BR", "Mix de artistas seguidos", "Mix de novidades", "Gerar novos mixes de artistas"],
  ] as const) {
    const { home, discover } = catalogueOf(language);
    assert.equal(home.followedArtistsMix, followed);
    assert.equal(home.newReleasesMix, releases);
    assert.deepEqual(discover.refresh, { "artist-mixes": refresh });
    assert.ok(discover.refreshPage);
  }
});
