import assert from "node:assert/strict";
import { test } from "node:test";

import { ticketPile } from "./index.ts";

const pile = (seen: readonly string[]) =>
  ticketPile([{ id: "a" }, { id: "b" }, { id: "c" }, { id: "d" }], new Set(seen))
    .map((show) => show.id)
    .join("");

test("unseen tickets go on top and each group keeps its date order", () => {
  assert.equal(pile(["a", "c"]), "bdac");
});

test("a pile all seen or all unseen stays in date order", () => {
  assert.equal(pile([]), "abcd");
  assert.equal(pile(["d", "c", "b", "a", "gone"]), "abcd");
});
