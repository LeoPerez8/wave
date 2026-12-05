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
