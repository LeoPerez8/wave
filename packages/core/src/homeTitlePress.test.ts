import assert from "node:assert/strict";
import test from "node:test";
import { catalogueOf, homeTitlePresses } from "./index.ts";

const en = catalogueOf("en");
const ptBr = catalogueOf("pt-BR");

test("a tap on Home's title opens Adjust recommendations and a long press opens Edit Home", () => {
  assert.deepEqual(homeTitlePresses({ ytMusic: true }, en), {
    tap: { id: "adjustRecommendations", label: "Adjust recommendations" },
    longPress: { id: "edit", label: "Edit Home" },
  });
});

test("Home's title presses read in Brazilian Portuguese", () => {
  const presses = homeTitlePresses({ ytMusic: true }, ptBr);
  assert.deepEqual(
    [presses.tap.label, presses.longPress.label],
    ["Ajustar recomendações", "Editar Início"],
  );
});

test("with YT Music off, there is nothing to adjust, so a tap opens Edit Home too", () => {
  const presses = homeTitlePresses({ ytMusic: false }, en);
  assert.deepEqual([presses.tap.id, presses.longPress.id], ["edit", "edit"]);
});
