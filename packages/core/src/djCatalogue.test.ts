import assert from "node:assert/strict";
import { test } from "node:test";
import { catalogueOf } from "./index.ts";

test("DJ search copy names artists only in both languages", () => {
  assert.deepEqual(
    [
      catalogueOf("en").dj.search,
      catalogueOf("en").dj.searchPlaceholder,
      catalogueOf("en").dj.searchNoMatches,
    ],
    ["Search artists", "Artists", "No artists match."],
  );
  assert.deepEqual(
    [
      catalogueOf("pt-BR").dj.search,
      catalogueOf("pt-BR").dj.searchPlaceholder,
      catalogueOf("pt-BR").dj.searchNoMatches,
    ],
    ["Buscar artistas", "Artistas", "Nenhum artista encontrado."],
  );
});
