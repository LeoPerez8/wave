import assert from "node:assert/strict";
import { test } from "node:test";

import { compareNames } from "./index.ts";

test("names order as localeCompare orders them, plain or not (#2705)", () => {
  let seed = 11;
  const pick = (below: number) => (seed = (seed * 48271) % 2147483647) % below;
  const ascii = Array.from({ length: 95 }, (_, index) => String.fromCharCode(32 + index));
  // Few letters, so that many pairs share a start, differ only in case or are one another's prefix.
  const alphabets = [ascii, [..."aAbB -"], [..."aAáÁçe\u001f|"]];
  for (const alphabet of alphabets)
    for (let n = 0; n < 20_000; n++) {
      const name = () =>
        Array.from({ length: pick(6) }, () => alphabet[pick(alphabet.length)]).join("");
      const [a, b] = [name(), name()];
      assert.equal(compareNames(a, b), Math.sign(a.localeCompare(b)), JSON.stringify([a, b]));
    }
});

test("plain names are ordered without localeCompare", (t) => {
  t.mock.method(String.prototype, "localeCompare", () => {
    throw new Error("asked ICU");
  });
  assert.deepEqual(["bia", "Ana", "ana", "Caio 2"].sort(compareNames), [
    "ana",
    "Ana",
    "bia",
    "Caio 2",
  ]);
});
