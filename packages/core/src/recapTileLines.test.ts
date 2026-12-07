import assert from "node:assert/strict";
import { test } from "node:test";

import { en } from "./catalogueEn.ts";
import { ptBR as ptBr } from "./cataloguePtBr.ts";

// Prototype for #1692: a monthly Recap tile reads its month over its year in both languages.
test("a monthly Recap tile puts the month over the year, in English and pt-BR", () => {
  const september = { kind: "month", year: 2026, month: 9 } as const;
  assert.deepEqual(en.recap.tileLines(september), ["September", "2026"]);
  assert.deepEqual(ptBr.recap.tileLines(september), ["Setembro", "2026"]);
  assert.deepEqual(ptBr.recap.tileLines({ kind: "year", year: 2026 }), ["2026"]);
});
