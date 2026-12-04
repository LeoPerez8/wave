import assert from "node:assert/strict";
import test from "node:test";
import { catalogueOf, homeMenu } from "./index.ts";

const en = catalogueOf("en");
const ptBr = catalogueOf("pt-BR");

test("Home's menu offers Edit Home, Adjust recommendations and Settings, in that order", () => {
  assert.deepEqual(
    homeMenu({ ytMusic: true }, en).map((entry) => [entry.id, entry.label]),
    [
      ["edit", "Edit Home"],
      ["adjustRecommendations", "Adjust recommendations"],
      ["settings", "Settings"],
    ],
  );
});

test("Home's menu reads in Brazilian Portuguese", () => {
  assert.deepEqual(
    homeMenu({ ytMusic: true }, ptBr).map((entry) => entry.label),
    ["Editar Início", "Ajustar recomendações", "Ajustes"],
  );
});

test("with YT Music off, Home's menu leaves out Adjust recommendations", () => {
  assert.deepEqual(
    homeMenu({ ytMusic: false }, en).map((entry) => entry.id),
    ["edit", "settings"],
  );
});
