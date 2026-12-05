import assert from "node:assert/strict";
import { test } from "node:test";

import { catalogueOf } from "./index.ts";

test("a Look card's hint says a tap previews and a long press shows more options, not only Delete", () => {
  assert.equal(catalogueOf("en").looks.lookHint, "Previews it. Long-press for more options.");
  assert.equal(
    catalogueOf("pt-BR").looks.lookHint,
    "Mostra uma prévia. Toque e segure para mais opções.",
  );
});
